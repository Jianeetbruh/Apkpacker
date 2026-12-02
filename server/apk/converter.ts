import JSZip from 'jszip';
import { buildResourcesArsc } from './arsc.ts';
import { buildBinaryAndroidManifest } from './axml.ts';
import { buildWebViewClassesDex } from './dex.ts';
import { generateDefaultLauncherIcon, isPngBuffer } from './png.ts';
import {
  buildAlignedSignedApk,
  generateSigningCredentials,
  inspectArchiveBuffer,
  parseSigningCredentials,
  shouldStoreUncompressed,
  type ApkInspectionReport,
  type BuildVerificationReport,
  type SigningCredentials,
  type ZipEntryInput,
} from './zipAlignAndSign.ts';

export interface ConvertZipRequest {
  zipBuffer: Buffer;
  originalFilename: string;
  appName: string;
  packageName: string;
  versionCode: number;
  versionName: string;
  minSdkVersion: number;
  targetSdkVersion: number;
  zipAlign: boolean;
  signV1: boolean;
  signV2: boolean;
  flattenRootFolder: boolean;
  stripMetaInf: boolean;
  certCommonName: string;
  certOrganization: string;
  customCertPem?: string;
  customKeyPem?: string;
  customIconPng?: Buffer;
}

export interface ConvertZipResult {
  apkBuffer: Buffer;
  outputFilename: string;
  mode: 'android-repackage' | 'split-apk-extract' | 'web-bundle-compile';
  inspection: ApkInspectionReport;
  verification: BuildVerificationReport;
  resolvedPackageName: string;
  resolvedAppName: string;
  resolvedVersionName: string;
  resolvedVersionCode: number;
  warnings: string[];
}

export function isValidAndroidPackageName(pkg: string): boolean {
  return /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(pkg);
}

export async function convertZipToApk(req: ConvertZipRequest): Promise<ConvertZipResult> {
  const inspection = await inspectArchiveBuffer(req.zipBuffer);
  const warnings: string[] = [];

  if (inspection.archiveKind === 'source-or-unknown') {
    throw new Error(
      'Archive does not contain compiled Android binaries (binary AndroidManifest.xml + classes.dex) or a web bundle (index.html). Raw Gradle/Kotlin source projects must be compiled with Android SDK first.'
    );
  }

  let creds: SigningCredentials | undefined;
  if (req.signV1 || req.signV2) {
    if (req.customCertPem?.trim() && req.customKeyPem?.trim()) {
      creds = parseSigningCredentials(req.customCertPem.trim(), req.customKeyPem.trim());
    } else {
      creds = generateSigningCredentials(req.certCommonName, req.certOrganization);
    }
  }

  const rootPrefix = req.flattenRootFolder ? inspection.detectedRootPrefix : '';
  const srcZip = await JSZip.loadAsync(req.zipBuffer);

  // Case 1: Split APK archive (.apks / .xapk / zip containing base.apk or *.apk)
  if (inspection.archiveKind === 'split-apk') {
    const preferredName =
      inspection.splitApkFiles.find((f) => f.toLowerCase().endsWith('base.apk')) ??
      inspection.splitApkFiles[0];
    if (!preferredName) {
      throw new Error('No .apk files found inside split bundle.');
    }

    const innerEntry = srcZip.file(inspection.detectedRootPrefix + preferredName);
    if (!innerEntry) throw new Error(`Could not extract ${preferredName}`);

    const innerApkBuf = await innerEntry.async('nodebuffer');
    const innerInspection = await inspectArchiveBuffer(innerApkBuf);
    const innerZip = await JSZip.loadAsync(innerApkBuf);

    if (inspection.splitApkFiles.length > 1) {
      warnings.push(
        `Extracted primary package "${preferredName}" from multi-APK bundle (${inspection.splitApkFiles.length} split APKs detected).`
      );
    }

    const entries: ZipEntryInput[] = [];
    const filePromises: Array<Promise<void>> = [];
    innerZip.forEach((relPath, file) => {
      if (file.dir) return;
      if (req.stripMetaInf && relPath.startsWith('META-INF/')) return;
      filePromises.push(
        file.async('nodebuffer').then((data) => {
          entries.push({
            name: relPath,
            data,
            compress: !shouldStoreUncompressed(relPath),
          });
        })
      );
    });
    await Promise.all(filePromises);

    const { apkBuffer, report } = buildAlignedSignedApk(entries, {
      zipAlign: req.zipAlign,
      signV1: req.signV1,
      signV2: req.signV2,
      credentials: creds,
    });

    const baseName = req.originalFilename.replace(/\.(zip|xapk|apks)$/i, '');
    return {
      apkBuffer,
      outputFilename: `${baseName}-signed.apk`,
      mode: 'split-apk-extract',
      inspection: innerInspection,
      verification: report,
      resolvedPackageName: innerInspection.manifest?.packageName ?? req.packageName,
      resolvedAppName: req.appName,
      resolvedVersionName: innerInspection.manifest?.versionName ?? req.versionName,
      resolvedVersionCode: innerInspection.manifest?.versionCode ?? req.versionCode,
      warnings,
    };
  }

  // Case 2: Unpacked / Repackaged Android Archive (binary AndroidManifest.xml + dex/resources)
  if (inspection.archiveKind === 'apk' || inspection.archiveKind === 'android-zip') {
    if (inspection.manifest && !inspection.manifest.isBinary) {
      throw new Error(
        'AndroidManifest.xml in this archive is uncompiled plain-text XML. Provide compiled binary AndroidManifest.xml + classes.dex, or upload a web bundle (index.html).'
      );
    }

    const entries: ZipEntryInput[] = [];
    const filePromises: Array<Promise<void>> = [];

    srcZip.forEach((relPath, file) => {
      if (file.dir) return;
      const cleanName =
        rootPrefix && relPath.startsWith(rootPrefix) ? relPath.slice(rootPrefix.length) : relPath;
      if (!cleanName) return;
      if (req.stripMetaInf && cleanName.startsWith('META-INF/')) return;

      filePromises.push(
        file.async('nodebuffer').then((data) => {
          entries.push({
            name: cleanName,
            data,
            compress: !shouldStoreUncompressed(cleanName),
          });
        })
      );
    });
    await Promise.all(filePromises);

    if (!inspection.hasDex) {
      warnings.push('No classes.dex detected; repackaging resource/manifest archive.');
    }

    const { apkBuffer, report } = buildAlignedSignedApk(entries, {
      zipAlign: req.zipAlign,
      signV1: req.signV1,
      signV2: req.signV2,
      credentials: creds,
    });

    const baseName = req.originalFilename.replace(/\.(zip|apk)$/i, '');
    return {
      apkBuffer,
      outputFilename: `${baseName}-signed.apk`,
      mode: 'android-repackage',
      inspection,
      verification: report,
      resolvedPackageName: inspection.manifest?.packageName ?? req.packageName,
      resolvedAppName: inspection.manifest?.label ?? req.appName,
      resolvedVersionName: inspection.manifest?.versionName ?? req.versionName,
      resolvedVersionCode: inspection.manifest?.versionCode ?? req.versionCode,
      warnings,
    };
  }

  // Case 3: Web Bundle (.zip containing index.html) -> Compile WebView Android APK
  if (!isValidAndroidPackageName(req.packageName)) {
    throw new Error(
      `Invalid Android package name "${req.packageName}". Use reverse-domain notation such as "com.example.webapp".`
    );
  }

  const webSubPrefix = inspection.detectedRootPrefix + (inspection.webRootPrefix ?? '');
  if (inspection.webRootPrefix) {
    warnings.push(`Detected web build root inside "${inspection.webRootPrefix}".`);
  }

  const entries: ZipEntryInput[] = [];
  const webFilePromises: Array<Promise<void>> = [];

  srcZip.forEach((relPath, file) => {
    if (file.dir) return;
    if (!relPath.startsWith(webSubPrefix)) return;
    const innerPath = relPath.slice(webSubPrefix.length);
    if (!innerPath || innerPath.startsWith('__MACOSX/')) return;

    const apkAssetPath = `assets/www/${innerPath}`;
    webFilePromises.push(
      file.async('nodebuffer').then((data) => {
        entries.push({
          name: apkAssetPath,
          data,
          compress: !shouldStoreUncompressed(apkAssetPath),
        });
      })
    );
  });
  await Promise.all(webFilePromises);

  // Build resources.arsc, AndroidManifest.xml (AXML), classes.dex, and launcher icon
  const { buffer: arscBuf, iconResId, appNameResId } = buildResourcesArsc(
    req.packageName,
    req.appName
  );
  const manifestBuf = buildBinaryAndroidManifest({
    packageName: req.packageName,
    versionCode: req.versionCode,
    versionName: req.versionName,
    minSdkVersion: req.minSdkVersion,
    targetSdkVersion: req.targetSdkVersion,
    appNameResId,
    iconResId,
    cleartextTraffic: true,
  });
  const dexBuf = buildWebViewClassesDex(req.packageName);

  let iconBuf: Buffer;
  if (req.customIconPng && isPngBuffer(req.customIconPng)) {
    iconBuf = req.customIconPng;
  } else {
    if (req.customIconPng) {
      warnings.push('Uploaded icon was not a valid PNG file; generated default launcher icon instead.');
    }
    iconBuf = generateDefaultLauncherIcon(req.appName);
  }

  entries.push(
    { name: 'AndroidManifest.xml', data: manifestBuf, compress: true },
    { name: 'classes.dex', data: dexBuf, compress: true },
    { name: 'resources.arsc', data: arscBuf, compress: false },
    { name: 'res/mipmap-xxhdpi-v4/ic_launcher.png', data: iconBuf, compress: false }
  );

  const { apkBuffer, report } = buildAlignedSignedApk(entries, {
    zipAlign: req.zipAlign,
    signV1: req.signV1,
    signV2: req.signV2,
    credentials: creds,
  });

  const slug =
    req.appName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'app';

  return {
    apkBuffer,
    outputFilename: `${slug}-v${req.versionName}.apk`,
    mode: 'web-bundle-compile',
    inspection,
    verification: report,
    resolvedPackageName: req.packageName,
    resolvedAppName: req.appName,
    resolvedVersionName: req.versionName,
    resolvedVersionCode: req.versionCode,
    warnings,
  };
}
