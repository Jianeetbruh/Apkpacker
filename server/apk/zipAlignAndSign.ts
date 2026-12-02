import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import JSZip from 'jszip';
import { parseAndroidManifest, type ManifestMetadata } from './axml.ts';

export interface ZipEntryInput {
  name: string;
  data: Buffer;
  compress: boolean;
}

export interface SigningCredentials {
  certPem: string;
  keyPem: string;
  certDer: Buffer;
  publicKeyDer: Buffer;
  subjectSummary: string;
  sha256Fingerprint: string;
}

export interface BuildVerificationReport {
  outputSize: number;
  entryCount: number;
  alignedStoreEntries: number;
  allStoreEntriesAligned: boolean;
  v1Signed: boolean;
  v2Signed: boolean;
  certSubject: string;
  certSha256Fingerprint: string;
  apkSha256: string;
}

export interface ApkInspectionReport {
  archiveKind: 'apk' | 'android-zip' | 'web-bundle' | 'split-apk' | 'source-or-unknown';
  detectedRootPrefix: string;
  totalEntries: number;
  totalUncompressedBytes: number;
  manifest: ManifestMetadata | null;
  hasDex: boolean;
  hasResourcesArsc: boolean;
  hasV1Signature: boolean;
  hasV2Signature: boolean;
  alignedStoreEntries: number;
  unalignedStoreEntries: number;
  webRootPrefix: string | null;
  splitApkFiles: string[];
  entries: Array<{
    name: string;
    uncompressedSize: number;
    compressedSize: number;
    method: 'STORE' | 'DEFLATE';
    dataOffset: number | null;
    aligned4: boolean | null;
  }>;
}

const STORE_EXTENSIONS = new Set([
  '.arsc',
  '.so',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.mp3',
  '.ogg',
  '.wav',
  '.mp4',
  '.woff',
  '.woff2',
  '.ttf',
]);

export function shouldStoreUncompressed(filename: string): boolean {
  if (filename === 'resources.arsc') return true;
  const dot = filename.lastIndexOf('.');
  if (dot === -1) return false;
  return STORE_EXTENSIONS.has(filename.slice(dot).toLowerCase());
}

/**
 * Generates a self-signed RSA-2048 X.509 certificate + private key using OpenSSL.
 */
export function generateSigningCredentials(commonName = 'ApkPacker', organization = 'ApkPacker'): SigningCredentials {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apkpacker-cert-'));
  try {
    const keyPath = path.join(tmpDir, 'key.pem');
    const certPath = path.join(tmpDir, 'cert.pem');
    const safeCn = commonName.replace(/[/=\\,\n\r]/g, ' ').trim() || 'ApkPacker';
    const safeOrg = organization.replace(/[/=\\,\n\r]/g, ' ').trim() || 'ApkPacker';

    execFileSync('openssl', [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-keyout',
      keyPath,
      '-out',
      certPath,
      '-days',
      '3650',
      '-nodes',
      '-subj',
      `/CN=${safeCn}/O=${safeOrg}`,
    ]);

    const keyPem = fs.readFileSync(keyPath, 'utf8');
    const certPem = fs.readFileSync(certPath, 'utf8');
    return parseSigningCredentials(certPem, keyPem);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function parseSigningCredentials(certPem: string, keyPem: string): SigningCredentials {
  const x509 = new crypto.X509Certificate(certPem);
  const certDer = x509.raw;
  const publicKeyDer = x509.publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
  const sha256Fingerprint = crypto
    .createHash('sha256')
    .update(certDer)
    .digest('hex')
    .toUpperCase()
    .match(/.{2}/g)!
    .join(':');

  return {
    certPem,
    keyPem,
    certDer,
    publicKeyDer,
    subjectSummary: x509.subject.replace(/\n/g, ', '),
    sha256Fingerprint,
  };
}

function sha256Base64(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('base64');
}

function foldManifestHeader(line: string): string {
  // JAR manifest lines max 72 bytes per line; wrap with "\r\n "
  const buf = Buffer.from(line, 'utf8');
  if (buf.length <= 70) return line;
  const chunks: string[] = [];
  let pos = 0;
  let limit = 70;
  while (pos < line.length) {
    let slice = '';
    while (pos < line.length) {
      const nextChar = line[pos];
      if (Buffer.byteLength(slice + nextChar, 'utf8') > limit) break;
      slice += nextChar;
      pos++;
    }
    chunks.push(slice);
    limit = 69; // leading space takes 1 byte on continuation lines
  }
  return chunks.join('\r\n ');
}

function buildJarV1SignatureFiles(
  entries: ZipEntryInput[],
  creds: SigningCredentials,
  enableV2Marker: boolean
): ZipEntryInput[] {
  const manifestLines: string[] = [
    'Manifest-Version: 1.0',
    'Built-By: ApkPacker',
    'Created-By: ApkPacker Signer',
    '',
  ];

  const sfSectionEntries: string[] = [];

  const sorted = [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of sorted) {
    const digest = sha256Base64(entry.data);
    const section = [
      foldManifestHeader(`Name: ${entry.name}`),
      `SHA-256-Digest: ${digest}`,
      '',
    ].join('\r\n');
    manifestLines.push(section);

    const sfDigest = sha256Base64(Buffer.from(section + '\r\n', 'utf8'));
    sfSectionEntries.push(
      [foldManifestHeader(`Name: ${entry.name}`), `SHA-256-Digest: ${sfDigest}`, ''].join('\r\n')
    );
  }

  const manifestBuf = Buffer.from(manifestLines.join('\r\n'), 'utf8');
  const manifestDigest = sha256Base64(manifestBuf);

  const sfHeaderLines = [
    'Signature-Version: 1.0',
    'Created-By: ApkPacker Signer',
    `SHA-256-Digest-Manifest: ${manifestDigest}`,
  ];
  if (enableV2Marker) {
    sfHeaderLines.push('X-Android-APK-Signed: 2');
  }
  sfHeaderLines.push('');

  const sfBuf = Buffer.from([...sfHeaderLines, ...sfSectionEntries].join('\r\n'), 'utf8');

  // Generate DER PKCS#7 SignedData using OpenSSL CMS
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apkpacker-sign-'));
  let rsaBuf: Buffer;
  try {
    const sfPath = path.join(tmpDir, 'CERT.SF');
    const certPath = path.join(tmpDir, 'cert.pem');
    const keyPath = path.join(tmpDir, 'key.pem');
    const rsaPath = path.join(tmpDir, 'CERT.RSA');

    fs.writeFileSync(sfPath, sfBuf);
    fs.writeFileSync(certPath, creds.certPem);
    fs.writeFileSync(keyPath, creds.keyPem);

    execFileSync('openssl', [
      'cms',
      '-sign',
      '-binary',
      '-in',
      sfPath,
      '-signer',
      certPath,
      '-inkey',
      keyPath,
      '-outform',
      'DER',
      '-out',
      rsaPath,
      '-noattr',
      '-md',
      'sha256',
    ]);

    rsaBuf = fs.readFileSync(rsaPath);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  return [
    { name: 'META-INF/MANIFEST.MF', data: manifestBuf, compress: true },
    { name: 'META-INF/CERT.SF', data: sfBuf, compress: true },
    { name: 'META-INF/CERT.RSA', data: rsaBuf, compress: false },
  ];
}

function uint32LengthPrefixed(buf: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32LE(buf.length, 0);
  return Buffer.concat([len, buf]);
}

function computeApkV2ChunkedDigest(sections: Buffer[]): Buffer {
  const CHUNK_SIZE = 1024 * 1024;
  const chunkDigests: Buffer[] = [];

  for (const section of sections) {
    let offset = 0;
    while (offset < section.length) {
      const end = Math.min(offset + CHUNK_SIZE, section.length);
      const chunk = section.subarray(offset, end);
      const prefix = Buffer.alloc(5);
      prefix[0] = 0xa5;
      prefix.writeUInt32LE(chunk.length, 1);
      chunkDigests.push(crypto.createHash('sha256').update(prefix).update(chunk).digest());
      offset = end;
    }
  }

  const topPrefix = Buffer.alloc(5);
  topPrefix[0] = 0x5a;
  topPrefix.writeUInt32LE(chunkDigests.length, 1);
  return crypto
    .createHash('sha256')
    .update(topPrefix)
    .update(Buffer.concat(chunkDigests))
    .digest();
}

function buildApkV2SigningBlock(
  entriesSection: Buffer,
  centralDirSection: Buffer,
  eocdForDigest: Buffer,
  creds: SigningCredentials
): Buffer {
  const digest = computeApkV2ChunkedDigest([entriesSection, centralDirSection, eocdForDigest]);
  const SIG_ALG_RSA_PKCS1_SHA256 = 0x0103;

  // Digest entry: sigAlg (4) + length-prefixed digest
  const digestAlg = Buffer.alloc(4);
  digestAlg.writeUInt32LE(SIG_ALG_RSA_PKCS1_SHA256, 0);
  const digestEntry = uint32LengthPrefixed(Buffer.concat([digestAlg, uint32LengthPrefixed(digest)]));

  const signedData = Buffer.concat([
    uint32LengthPrefixed(digestEntry), // digests
    uint32LengthPrefixed(uint32LengthPrefixed(creds.certDer)), // certificates
    uint32LengthPrefixed(Buffer.alloc(0)), // additional attributes
  ]);

  const signatureBytes = crypto.sign('RSA-SHA256', signedData, creds.keyPem);
  const sigAlg = Buffer.alloc(4);
  sigAlg.writeUInt32LE(SIG_ALG_RSA_PKCS1_SHA256, 0);
  const sigEntry = uint32LengthPrefixed(Buffer.concat([sigAlg, uint32LengthPrefixed(signatureBytes)]));

  const signer = Buffer.concat([
    uint32LengthPrefixed(signedData),
    uint32LengthPrefixed(sigEntry),
    uint32LengthPrefixed(creds.publicKeyDer),
  ]);

  const v2SchemeValue = uint32LengthPrefixed(uint32LengthPrefixed(signer));

  // Pair: uint64 size (4 + value.length) + uint32 ID (0x7109871a) + value
  const pairLen = 4 + v2SchemeValue.length;
  const pairBuf = Buffer.alloc(8 + pairLen);
  pairBuf.writeBigUInt64LE(BigInt(pairLen), 0);
  pairBuf.writeUInt32LE(0x7109871a, 8);
  v2SchemeValue.copy(pairBuf, 12);

  // Total block size value (pairBuf + trailing uint64 size + 16-byte magic)
  const blockSizeValue = BigInt(pairBuf.length + 8 + 16);
  const sizeBuf = Buffer.alloc(8);
  sizeBuf.writeBigUInt64LE(blockSizeValue, 0);
  const magic = Buffer.from('APK Sig Block 42', 'ascii');

  return Buffer.concat([sizeBuf, pairBuf, sizeBuf, magic]);
}

function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.max(1980, date.getFullYear());
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((date.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { time: dosTime, date: dosDate };
}

export interface BuildApkOptions {
  zipAlign: boolean;
  signV1: boolean;
  signV2: boolean;
  credentials?: SigningCredentials;
}

/**
 * Packages entries into a 4-byte (and 4096-byte for .so) zipaligned,
 * JAR v1 + APK Signature Scheme v2 signed APK buffer.
 */
export function buildAlignedSignedApk(
  rawEntries: ZipEntryInput[],
  options: BuildApkOptions
): { apkBuffer: Buffer; report: BuildVerificationReport } {
  const creds =
    options.credentials ??
    (options.signV1 || options.signV2 ? generateSigningCredentials() : undefined);

  // Deduplicate entries (last wins) & strip any pre-existing META-INF signature files
  const entryMap = new Map<string, ZipEntryInput>();
  for (const e of rawEntries) {
    const norm = e.name.replace(/^\/+/, '');
    if (!norm || norm.endsWith('/')) continue;
    if (norm.startsWith('META-INF/')) continue;
    entryMap.set(norm, { ...e, name: norm });
  }

  let allEntries = Array.from(entryMap.values());

  if (options.signV1 && creds) {
    const sigFiles = buildJarV1SignatureFiles(allEntries, creds, options.signV2);
    allEntries = [...allEntries, ...sigFiles];
  }

  const now = dosDateTime(new Date());
  const localParts: Buffer[] = [];
  const cdRecords: Buffer[] = [];
  let offset = 0;
  let alignedStoreEntries = 0;
  let allStoreEntriesAligned = true;

  for (const entry of allEntries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const crc = zlib.crc32(entry.data) >>> 0;

    let method = 0; // STORE
    let payload = entry.data;
    if (entry.compress) {
      const deflated = zlib.deflateRawSync(entry.data, { level: 9 });
      if (deflated.length < entry.data.length) {
        method = 8; // DEFLATE
        payload = deflated;
      }
    }

    let extraLen = 0;
    if (options.zipAlign && method === 0) {
      const alignBoundary = entry.name.endsWith('.so') ? 4096 : 4;
      const dataStart = offset + 30 + nameBuf.length;
      extraLen = (alignBoundary - (dataStart % alignBoundary)) % alignBoundary;
    }

    const localHeader = Buffer.alloc(30 + nameBuf.length + extraLen);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(now.time, 10);
    localHeader.writeUInt16LE(now.date, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(entry.data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(extraLen, 28);
    nameBuf.copy(localHeader, 30);

    const dataOffset = offset + localHeader.length;
    if (method === 0) {
      if (dataOffset % 4 === 0) alignedStoreEntries++;
      else allStoreEntriesAligned = false;
    }

    const cd = Buffer.alloc(46 + nameBuf.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4); // version made by
    cd.writeUInt16LE(20, 6); // version needed
    cd.writeUInt16LE(0x0800, 8); // UTF-8 flag
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(now.time, 12);
    cd.writeUInt16LE(now.date, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(payload.length, 20);
    cd.writeUInt32LE(entry.data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30); // extra length in CD
    cd.writeUInt16LE(0, 32); // comment length
    cd.writeUInt16LE(0, 34); // disk start
    cd.writeUInt16LE(0, 36); // internal attrs
    cd.writeUInt32LE(0, 38); // external attrs
    cd.writeUInt32LE(offset, 42); // relative offset of local header
    nameBuf.copy(cd, 46);

    localParts.push(localHeader, payload);
    cdRecords.push(cd);
    offset += localHeader.length + payload.length;
  }

  const entriesSection = Buffer.concat(localParts);
  const cdSection = Buffer.concat(cdRecords);

  const makeEocd = (cdOffset: number): Buffer => {
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(allEntries.length, 8);
    eocd.writeUInt16LE(allEntries.length, 10);
    eocd.writeUInt32LE(cdSection.length, 12);
    eocd.writeUInt32LE(cdOffset, 16);
    eocd.writeUInt16LE(0, 20);
    return eocd;
  };

  let apkBuffer: Buffer;
  let v2Signed = false;

  if (options.signV2 && creds) {
    const eocdForDigest = makeEocd(entriesSection.length);
    const sigBlock = buildApkV2SigningBlock(entriesSection, cdSection, eocdForDigest, creds);
    const finalEocd = makeEocd(entriesSection.length + sigBlock.length);
    apkBuffer = Buffer.concat([entriesSection, sigBlock, cdSection, finalEocd]);
    v2Signed = true;
  } else {
    apkBuffer = Buffer.concat([entriesSection, cdSection, makeEocd(entriesSection.length)]);
  }

  const apkSha256 = crypto.createHash('sha256').update(apkBuffer).digest('hex');

  return {
    apkBuffer,
    report: {
      outputSize: apkBuffer.length,
      entryCount: allEntries.length,
      alignedStoreEntries,
      allStoreEntriesAligned,
      v1Signed: Boolean(options.signV1 && creds),
      v2Signed,
      certSubject: creds?.subjectSummary ?? 'Unsigned',
      certSha256Fingerprint: creds?.sha256Fingerprint ?? 'None',
      apkSha256,
    },
  };
}

/**
 * Inspects any .zip or .apk buffer, reading central directory offsets, alignment,
 * APK Signature Scheme v2 magic, manifest metadata, and classification.
 */
export async function inspectArchiveBuffer(buf: Buffer): Promise<ApkInspectionReport> {
  const zip = await JSZip.loadAsync(buf);

  // Locate EOCD & Central Directory offsets directly in buffer for exact alignment inspection
  const offsetMap = new Map<
    string,
    { dataOffset: number; method: number; compressedSize: number; uncompressedSize: number }
  >();

  let hasV2Signature = false;
  let eocdPos = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }

  if (eocdPos !== -1) {
    const cdSize = buf.readUInt32LE(eocdPos + 12);
    const cdOffset = buf.readUInt32LE(eocdPos + 16);

    // Check for APK Sig Block 42 immediately before Central Directory
    if (cdOffset >= 24 && cdOffset <= buf.length) {
      const magicSlice = buf.subarray(cdOffset - 16, cdOffset).toString('ascii');
      if (magicSlice === 'APK Sig Block 42') {
        hasV2Signature = true;
      }
    }

    let pos = cdOffset;
    const cdEnd = Math.min(buf.length, cdOffset + cdSize);
    while (pos + 46 <= cdEnd && buf.readUInt32LE(pos) === 0x02014b50) {
      const method = buf.readUInt16LE(pos + 10);
      const compressedSize = buf.readUInt32LE(pos + 20);
      const uncompressedSize = buf.readUInt32LE(pos + 24);
      const nameLen = buf.readUInt16LE(pos + 28);
      const extraLen = buf.readUInt16LE(pos + 30);
      const commentLen = buf.readUInt16LE(pos + 32);
      const localOff = buf.readUInt32LE(pos + 42);
      const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');

      let dataOffset = localOff;
      if (localOff + 30 <= buf.length && buf.readUInt32LE(localOff) === 0x04034b50) {
        const lNameLen = buf.readUInt16LE(localOff + 26);
        const lExtraLen = buf.readUInt16LE(localOff + 28);
        dataOffset = localOff + 30 + lNameLen + lExtraLen;
      }

      offsetMap.set(name, { dataOffset, method, compressedSize, uncompressedSize });
      pos += 46 + nameLen + extraLen + commentLen;
    }
  }

  const rawFiles: string[] = [];
  zip.forEach((relativePath, file) => {
    if (!file.dir) rawFiles.push(relativePath);
  });

  // Detect common top-level directory wrapper (e.g. "my-app/index.html")
  let detectedRootPrefix = '';
  if (rawFiles.length > 0) {
    const firstSegments = rawFiles.map((f) => (f.includes('/') ? f.split('/')[0] + '/' : ''));
    const candidate = firstSegments[0];
    if (candidate && firstSegments.every((s) => s === candidate)) {
      detectedRootPrefix = candidate;
    }
  }

  const normalizedNames = rawFiles.map((f) =>
    detectedRootPrefix ? f.slice(detectedRootPrefix.length) : f
  );

  const hasManifestRoot = normalizedNames.includes('AndroidManifest.xml');
  const hasDex = normalizedNames.some((n) => /^classes\d*\.dex$/.test(n));
  const hasResourcesArsc = normalizedNames.includes('resources.arsc');
  const hasV1Signature =
    normalizedNames.some((n) => n.startsWith('META-INF/') && n.endsWith('.SF')) &&
    normalizedNames.some((n) => n.startsWith('META-INF/') && /\.(RSA|DSA|EC)$/i.test(n));
  const splitApkFiles = normalizedNames.filter((n) => n.toLowerCase().endsWith('.apk'));

  let manifest: ManifestMetadata | null = null;
  if (hasManifestRoot) {
    const manifestEntry = zip.file(detectedRootPrefix + 'AndroidManifest.xml');
    if (manifestEntry) {
      const mBuf = await manifestEntry.async('nodebuffer');
      manifest = parseAndroidManifest(mBuf);
    }
  }

  // Locate web root (either root, dist/, build/, www/, public/)
  let webRootPrefix: string | null = null;
  const webCandidates = ['', 'dist/', 'build/', 'www/', 'public/', 'out/'];
  for (const prefix of webCandidates) {
    if (normalizedNames.includes(prefix + 'index.html')) {
      webRootPrefix = prefix;
      break;
    }
  }

  let archiveKind: ApkInspectionReport['archiveKind'] = 'source-or-unknown';
  if (hasManifestRoot && (hasDex || hasResourcesArsc || manifest?.isBinary)) {
    archiveKind = hasV1Signature || hasV2Signature ? 'apk' : 'android-zip';
  } else if (splitApkFiles.length > 0) {
    archiveKind = 'split-apk';
  } else if (webRootPrefix !== null) {
    archiveKind = 'web-bundle';
  }

  let totalUncompressedBytes = 0;
  let alignedStoreEntries = 0;
  let unalignedStoreEntries = 0;
  const entries: ApkInspectionReport['entries'] = [];

  for (const name of rawFiles) {
    const meta = offsetMap.get(name);
    const uncompressedSize = meta?.uncompressedSize ?? 0;
    const compressedSize = meta?.compressedSize ?? 0;
    const method: 'STORE' | 'DEFLATE' = meta?.method === 0 ? 'STORE' : 'DEFLATE';
    const dataOffset = meta?.dataOffset ?? null;
    const aligned4 = method === 'STORE' && dataOffset !== null ? dataOffset % 4 === 0 : null;

    if (aligned4 === true) alignedStoreEntries++;
    if (aligned4 === false) unalignedStoreEntries++;
    totalUncompressedBytes += uncompressedSize;

    entries.push({
      name,
      uncompressedSize,
      compressedSize,
      method,
      dataOffset,
      aligned4,
    });
  }

  return {
    archiveKind,
    detectedRootPrefix,
    totalEntries: rawFiles.length,
    totalUncompressedBytes,
    manifest,
    hasDex,
    hasResourcesArsc,
    hasV1Signature,
    hasV2Signature,
    alignedStoreEntries,
    unalignedStoreEntries,
    webRootPrefix,
    splitApkFiles,
    entries,
  };
}
