import type { ApkInspectionReport, ConvertResponse } from '../types';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(idx === 1 ? 1 : 2)} ${units[idx]}`;
}

export function isValidPackageName(pkg: string): boolean {
  return /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(pkg.trim());
}

export function derivePackageFromFilename(filename: string): string {
  const stem = filename
    .replace(/\.(zip|xapk|apks|apk)$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
  const clean = stem && /^[a-z]/.test(stem) ? stem.slice(0, 20) : `app${stem.slice(0, 16)}`;
  return `com.apkpacker.${clean || 'webapp'}`;
}

export function deriveAppNameFromFilename(filename: string): string {
  const stem = filename
    .replace(/\.(zip|xapk|apks|apk)$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  if (!stem) return 'My Android App';
  return stem.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 32);
}

export function describeArchiveKind(kind: ApkInspectionReport['archiveKind']): {
  title: string;
  summary: string;
  convertible: boolean;
} {
  switch (kind) {
    case 'web-bundle':
      return {
        title: 'Web App Bundle',
        summary: 'Detected index.html web assets. Will compile a fullscreen Android WebView APK.',
        convertible: true,
      };
    case 'android-zip':
      return {
        title: 'Unpacked Android Archive',
        summary: 'Detected compiled AndroidManifest.xml and resources. Will zipalign and sign as APK.',
        convertible: true,
      };
    case 'apk':
      return {
        title: 'Signed / Packaged APK Archive',
        summary: 'Detected existing APK structure. Will re-align and re-sign with your keystore.',
        convertible: true,
      };
    case 'split-apk':
      return {
        title: 'Split APK Bundle',
        summary: 'Detected inner .apk archive(s). Will extract primary base package, align, and sign.',
        convertible: true,
      };
    default:
      return {
        title: 'Unrecognized Archive Structure',
        summary:
          'No compiled Android binaries (binary AndroidManifest.xml + classes.dex) or index.html entry point found.',
        convertible: false,
      };
  }
}

export function describeBuildMode(mode: ConvertResponse['mode']): string {
  switch (mode) {
    case 'web-bundle-compile':
      return 'Compiled WebView APK';
    case 'android-repackage':
      return 'Repackaged Android Archive';
    case 'split-apk-extract':
      return 'Extracted & Signed Base APK';
  }
}
