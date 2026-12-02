export interface ManifestMetadata {
  isBinary: boolean;
  packageName?: string;
  versionCode?: number;
  versionName?: string;
  minSdkVersion?: number;
  targetSdkVersion?: number;
  label?: string;
  permissions: string[];
  activities: string[];
}

export interface AxmlBuildOptions {
  packageName: string;
  versionCode: number;
  versionName: string;
  minSdkVersion: number;
  targetSdkVersion: number;
  appNameResId: number; // e.g. 0x7f020000
  iconResId: number; // e.g. 0x7f010000
  cleartextTraffic?: boolean;
}

const RES_STRING_POOL_TYPE = 0x0001;
const RES_XML_TYPE = 0x0003;
const RES_XML_START_NAMESPACE_TYPE = 0x0100;
const RES_XML_END_NAMESPACE_TYPE = 0x0101;
const RES_XML_START_ELEMENT_TYPE = 0x0102;
const RES_XML_END_ELEMENT_TYPE = 0x0103;
const RES_XML_RESOURCE_MAP_TYPE = 0x0180;

const TYPE_REFERENCE = 0x01;
const TYPE_STRING = 0x03;
const TYPE_INT_DEC = 0x10;
const TYPE_INT_HEX = 0x11;
const TYPE_INT_BOOLEAN = 0x12;

function decodeStringPool(buf: Buffer, offset: number): { strings: string[]; nextOffset: number } {
  const chunkSize = buf.readUInt32LE(offset + 4);
  const stringCount = buf.readUInt32LE(offset + 8);
  const flags = buf.readUInt32LE(offset + 16);
  const stringsStart = buf.readUInt32LE(offset + 20);
  const isUtf8 = (flags & (1 << 8)) !== 0;

  const offsetsStart = offset + 28;
  const dataStart = offset + stringsStart;
  const strings: string[] = [];

  for (let i = 0; i < stringCount; i++) {
    const strOff = buf.readUInt32LE(offsetsStart + i * 4);
    let pos = dataStart + strOff;

    if (isUtf8) {
      // UTF-8 string pool encodes u16 length then u8 byte length
      let u16len = buf[pos++];
      if (u16len & 0x80) {
        u16len = ((u16len & 0x7f) << 8) | buf[pos++];
      }
      let u8len = buf[pos++];
      if (u8len & 0x80) {
        u8len = ((u8len & 0x7f) << 8) | buf[pos++];
      }
      strings.push(buf.subarray(pos, pos + u8len).toString('utf8'));
    } else {
      let charLen = buf.readUInt16LE(pos);
      pos += 2;
      if (charLen & 0x8000) {
        charLen = ((charLen & 0x7fff) << 16) | buf.readUInt16LE(pos);
        pos += 2;
      }
      strings.push(buf.subarray(pos, pos + charLen * 2).toString('utf16le'));
    }
  }

  return { strings, nextOffset: offset + chunkSize };
}

/**
 * Parses either a binary AXML AndroidManifest.xml or a plain-text XML manifest.
 */
export function parseAndroidManifest(buf: Buffer): ManifestMetadata {
  const result: ManifestMetadata = {
    isBinary: false,
    permissions: [],
    activities: [],
  };

  if (buf.length >= 8 && buf.readUInt16LE(0) === RES_XML_TYPE) {
    result.isBinary = true;
    const totalSize = Math.min(buf.length, buf.readUInt32LE(4));
    let offset = buf.readUInt16LE(2);
    let strings: string[] = [];

    while (offset + 8 <= totalSize) {
      const type = buf.readUInt16LE(offset);
      const headerSize = buf.readUInt16LE(offset + 2);
      const size = buf.readUInt32LE(offset + 4);
      if (size < 8 || offset + size > totalSize) break;

      if (type === RES_STRING_POOL_TYPE) {
        strings = decodeStringPool(buf, offset).strings;
      } else if (type === RES_XML_START_ELEMENT_TYPE && offset + 36 <= totalSize) {
        const nameIdx = buf.readUInt32LE(offset + 20);
        const attrStart = buf.readUInt16LE(offset + 24);
        const attrSize = buf.readUInt16LE(offset + 26);
        const attrCount = buf.readUInt16LE(offset + 28);
        const elemName = strings[nameIdx] ?? '';

        const attrsOffset = offset + 16 + attrStart;
        const attrs: Record<string, { type: number; data: number; str?: string }> = {};

        for (let i = 0; i < attrCount; i++) {
          const aOff = attrsOffset + i * attrSize;
          if (aOff + 20 > offset + size) break;
          const aNameIdx = buf.readUInt32LE(aOff + 4);
          const aRawValIdx = buf.readUInt32LE(aOff + 8);
          const aDataType = buf.readUInt8(aOff + 15);
          const aData = buf.readUInt32LE(aOff + 16);
          const aName = strings[aNameIdx] ?? '';
          const strVal =
            aRawValIdx !== 0xffffffff
              ? strings[aRawValIdx]
              : aDataType === TYPE_STRING
              ? strings[aData]
              : undefined;
          attrs[aName] = { type: aDataType, data: aData, str: strVal };
        }

        if (elemName === 'manifest') {
          result.packageName = attrs.package?.str;
          if (attrs.versionCode) result.versionCode = attrs.versionCode.data;
          if (attrs.versionName) result.versionName = attrs.versionName.str;
        } else if (elemName === 'uses-sdk') {
          if (attrs.minSdkVersion) result.minSdkVersion = attrs.minSdkVersion.data;
          if (attrs.targetSdkVersion) result.targetSdkVersion = attrs.targetSdkVersion.data;
        } else if (elemName === 'uses-permission') {
          if (attrs.name?.str) result.permissions.push(attrs.name.str);
        } else if (elemName === 'application') {
          if (attrs.label?.str) result.label = attrs.label.str;
        } else if (elemName === 'activity' || elemName === 'activity-alias') {
          if (attrs.name?.str) result.activities.push(attrs.name.str);
        }
      }

      if (headerSize === 0) break;
      offset += size;
    }

    return result;
  }

  // Fallback: plain-text XML inspection (raw source manifest)
  const text = buf.toString('utf8');
  const pkgMatch = text.match(/package\s*=\s*"([^"]+)"/);
  const vcMatch = text.match(/android:versionCode\s*=\s*"(\d+)"/);
  const vnMatch = text.match(/android:versionName\s*=\s*"([^"]+)"/);
  if (pkgMatch) result.packageName = pkgMatch[1];
  if (vcMatch) result.versionCode = Number(vcMatch[1]);
  if (vnMatch) result.versionName = vnMatch[1];

  const permMatches = text.matchAll(/<uses-permission[^>]*android:name\s*=\s*"([^"]+)"/g);
  for (const m of permMatches) result.permissions.push(m[1]);

  return result;
}

export function encodeStringPoolUtf16(strings: string[]): Buffer {
  const stringBuffers = strings.map((str) => {
    const utf16 = Buffer.from(str, 'utf16le');
    const lenBuf = Buffer.alloc(2);
    lenBuf.writeUInt16LE(str.length, 0);
    const term = Buffer.from([0x00, 0x00]);
    return Buffer.concat([lenBuf, utf16, term]);
  });

  const offsets: number[] = [];
  let cursor = 0;
  for (const b of stringBuffers) {
    offsets.push(cursor);
    cursor += b.length;
  }

  const rawData = Buffer.concat(stringBuffers);
  const padLen = (4 - (rawData.length % 4)) % 4;
  const paddedData = padLen > 0 ? Buffer.concat([rawData, Buffer.alloc(padLen)]) : rawData;

  const headerSize = 28;
  const offsetsSize = strings.length * 4;
  const stringsStart = headerSize + offsetsSize;
  const totalSize = stringsStart + paddedData.length;

  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(RES_STRING_POOL_TYPE, 0);
  header.writeUInt16LE(headerSize, 2);
  header.writeUInt32LE(totalSize, 4);
  header.writeUInt32LE(strings.length, 8);
  header.writeUInt32LE(0, 12); // styleCount
  header.writeUInt32LE(0, 16); // flags (UTF-16LE)
  header.writeUInt32LE(stringsStart, 20);
  header.writeUInt32LE(0, 24); // stylesStart

  const offsetsBuf = Buffer.alloc(offsetsSize);
  offsets.forEach((off, idx) => offsetsBuf.writeUInt32LE(off, idx * 4));

  return Buffer.concat([header, offsetsBuf, paddedData]);
}

interface AxmlAttr {
  nsIdx: number;
  nameIdx: number;
  rawValueIdx: number;
  dataType: number;
  data: number;
}

/**
 * Generates a valid binary AndroidManifest.xml (AXML) for a WebView APK.
 */
export function buildBinaryAndroidManifest(opts: AxmlBuildOptions): Buffer {
  // Resource-mapped attribute names MUST come first and match resourceIds index-for-index
  const resourceMappedAttrs: Array<[string, number]> = [
    ['label', 0x01010001],
    ['icon', 0x01010002],
    ['name', 0x01010003],
    ['exported', 0x01010010],
    ['configChanges', 0x0101001f],
    ['minSdkVersion', 0x0101020c],
    ['versionCode', 0x0101021b],
    ['versionName', 0x0101021c],
    ['targetSdkVersion', 0x01010270],
    ['usesCleartextTraffic', 0x010104ec],
  ];

  const mainActivityClass = `${opts.packageName}.MainActivity`;

  const otherStrings = [
    'android',
    'http://schemas.android.com/apk/res/android',
    'manifest',
    'package',
    opts.packageName,
    opts.versionName,
    'uses-sdk',
    'uses-permission',
    'android.permission.INTERNET',
    'application',
    'activity',
    mainActivityClass,
    'intent-filter',
    'action',
    'android.intent.action.MAIN',
    'category',
    'android.intent.category.LAUNCHER',
  ];

  const allStrings = [...resourceMappedAttrs.map(([name]) => name), ...otherStrings];
  const idx = (s: string): number => {
    const i = allStrings.indexOf(s);
    if (i === -1) throw new Error(`Missing AXML string: ${s}`);
    return i;
  };

  const stringPoolChunk = encodeStringPoolUtf16(allStrings);

  // Resource map chunk
  const resMapSize = 8 + resourceMappedAttrs.length * 4;
  const resMapChunk = Buffer.alloc(resMapSize);
  resMapChunk.writeUInt16LE(RES_XML_RESOURCE_MAP_TYPE, 0);
  resMapChunk.writeUInt16LE(8, 2);
  resMapChunk.writeUInt32LE(resMapSize, 4);
  resourceMappedAttrs.forEach(([, id], i) => {
    resMapChunk.writeUInt32LE(id, 8 + i * 4);
  });

  const nsPrefixIdx = idx('android');
  const nsUriIdx = idx('http://schemas.android.com/apk/res/android');
  let line = 1;

  const makeNamespace = (isStart: boolean): Buffer => {
    const buf = Buffer.alloc(24);
    buf.writeUInt16LE(isStart ? RES_XML_START_NAMESPACE_TYPE : RES_XML_END_NAMESPACE_TYPE, 0);
    buf.writeUInt16LE(16, 2);
    buf.writeUInt32LE(24, 4);
    buf.writeUInt32LE(line, 8);
    buf.writeUInt32LE(0xffffffff, 12);
    buf.writeUInt32LE(nsPrefixIdx, 16);
    buf.writeUInt32LE(nsUriIdx, 20);
    return buf;
  };

  const makeStartElement = (tagName: string, attrs: AxmlAttr[]): Buffer => {
    line++;
    const headerSize = 16;
    const extSize = 20;
    const attrSize = 20;
    const totalSize = headerSize + extSize + attrs.length * attrSize;
    const buf = Buffer.alloc(totalSize);

    buf.writeUInt16LE(RES_XML_START_ELEMENT_TYPE, 0);
    buf.writeUInt16LE(headerSize, 2);
    buf.writeUInt32LE(totalSize, 4);
    buf.writeUInt32LE(line, 8);
    buf.writeUInt32LE(0xffffffff, 12);

    buf.writeUInt32LE(0xffffffff, 16); // ns
    buf.writeUInt32LE(idx(tagName), 20);
    buf.writeUInt16LE(extSize, 24); // attributeStart (relative to start of ResXMLTree_attrExt at +16)
    buf.writeUInt16LE(attrSize, 26);
    buf.writeUInt16LE(attrs.length, 28);
    buf.writeUInt16LE(0, 30); // idIndex
    buf.writeUInt16LE(0, 32); // classIndex
    buf.writeUInt16LE(0, 34); // styleIndex

    attrs.forEach((a, i) => {
      const off = 36 + i * attrSize;
      buf.writeUInt32LE(a.nsIdx >>> 0, off);
      buf.writeUInt32LE(a.nameIdx >>> 0, off + 4);
      buf.writeUInt32LE(a.rawValueIdx >>> 0, off + 8);
      buf.writeUInt16LE(8, off + 12); // typedValue.size
      buf.writeUInt8(0, off + 14); // res0
      buf.writeUInt8(a.dataType, off + 15);
      buf.writeUInt32LE(a.data >>> 0, off + 16);
    });

    return buf;
  };

  const makeEndElement = (tagName: string): Buffer => {
    const buf = Buffer.alloc(24);
    buf.writeUInt16LE(RES_XML_END_ELEMENT_TYPE, 0);
    buf.writeUInt16LE(16, 2);
    buf.writeUInt32LE(24, 4);
    buf.writeUInt32LE(line, 8);
    buf.writeUInt32LE(0xffffffff, 12);
    buf.writeUInt32LE(0xffffffff, 16);
    buf.writeUInt32LE(idx(tagName), 20);
    return buf;
  };

  const chunks: Buffer[] = [
    stringPoolChunk,
    resMapChunk,
    makeNamespace(true),
    // <manifest android:versionCode="..." android:versionName="..." package="...">
    makeStartElement('manifest', [
      {
        nsIdx: nsUriIdx,
        nameIdx: idx('versionCode'),
        rawValueIdx: 0xffffffff,
        dataType: TYPE_INT_DEC,
        data: opts.versionCode,
      },
      {
        nsIdx: nsUriIdx,
        nameIdx: idx('versionName'),
        rawValueIdx: idx(opts.versionName),
        dataType: TYPE_STRING,
        data: idx(opts.versionName),
      },
      {
        nsIdx: 0xffffffff,
        nameIdx: idx('package'),
        rawValueIdx: idx(opts.packageName),
        dataType: TYPE_STRING,
        data: idx(opts.packageName),
      },
    ]),
    // <uses-sdk android:minSdkVersion="..." android:targetSdkVersion="..."/>
    makeStartElement('uses-sdk', [
      {
        nsIdx: nsUriIdx,
        nameIdx: idx('minSdkVersion'),
        rawValueIdx: 0xffffffff,
        dataType: TYPE_INT_DEC,
        data: opts.minSdkVersion,
      },
      {
        nsIdx: nsUriIdx,
        nameIdx: idx('targetSdkVersion'),
        rawValueIdx: 0xffffffff,
        dataType: TYPE_INT_DEC,
        data: opts.targetSdkVersion,
      },
    ]),
    makeEndElement('uses-sdk'),
    // <uses-permission android:name="android.permission.INTERNET"/>
    makeStartElement('uses-permission', [
      {
        nsIdx: nsUriIdx,
        nameIdx: idx('name'),
        rawValueIdx: idx('android.permission.INTERNET'),
        dataType: TYPE_STRING,
        data: idx('android.permission.INTERNET'),
      },
    ]),
    makeEndElement('uses-permission'),
    // <application android:label="@string/app_name" android:icon="@mipmap/ic_launcher" android:usesCleartextTraffic="true">
    makeStartElement('application', [
      {
        nsIdx: nsUriIdx,
        nameIdx: idx('label'),
        rawValueIdx: 0xffffffff,
        dataType: TYPE_REFERENCE,
        data: opts.appNameResId,
      },
      {
        nsIdx: nsUriIdx,
        nameIdx: idx('icon'),
        rawValueIdx: 0xffffffff,
        dataType: TYPE_REFERENCE,
        data: opts.iconResId,
      },
      {
        nsIdx: nsUriIdx,
        nameIdx: idx('usesCleartextTraffic'),
        rawValueIdx: 0xffffffff,
        dataType: TYPE_INT_BOOLEAN,
        data: opts.cleartextTraffic === false ? 0 : 0xffffffff,
      },
    ]),
    // <activity android:name="...MainActivity" android:exported="true" android:configChanges="0x4a0">
    makeStartElement('activity', [
      {
        nsIdx: nsUriIdx,
        nameIdx: idx('name'),
        rawValueIdx: idx(mainActivityClass),
        dataType: TYPE_STRING,
        data: idx(mainActivityClass),
      },
      {
        nsIdx: nsUriIdx,
        nameIdx: idx('exported'),
        rawValueIdx: 0xffffffff,
        dataType: TYPE_INT_BOOLEAN,
        data: 0xffffffff,
      },
      {
        nsIdx: nsUriIdx,
        nameIdx: idx('configChanges'),
        rawValueIdx: 0xffffffff,
        dataType: TYPE_INT_HEX,
        data: 0x04a0, // orientation | screenSize | keyboardHidden
      },
    ]),
    makeStartElement('intent-filter', []),
    makeStartElement('action', [
      {
        nsIdx: nsUriIdx,
        nameIdx: idx('name'),
        rawValueIdx: idx('android.intent.action.MAIN'),
        dataType: TYPE_STRING,
        data: idx('android.intent.action.MAIN'),
      },
    ]),
    makeEndElement('action'),
    makeStartElement('category', [
      {
        nsIdx: nsUriIdx,
        nameIdx: idx('name'),
        rawValueIdx: idx('android.intent.category.LAUNCHER'),
        dataType: TYPE_STRING,
        data: idx('android.intent.category.LAUNCHER'),
      },
    ]),
    makeEndElement('category'),
    makeEndElement('intent-filter'),
    makeEndElement('activity'),
    makeEndElement('application'),
    makeEndElement('manifest'),
    makeNamespace(false),
  ];

  const body = Buffer.concat(chunks);
  const rootHeader = Buffer.alloc(8);
  rootHeader.writeUInt16LE(RES_XML_TYPE, 0);
  rootHeader.writeUInt16LE(8, 2);
  rootHeader.writeUInt32LE(8 + body.length, 4);

  return Buffer.concat([rootHeader, body]);
}
