export type ActiveView = 'converter' | 'inspector' | 'guide' | 'history';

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

export interface ArchiveEntryInfo {
  name: string;
  uncompressedSize: number;
  compressedSize: number;
  method: 'STORE' | 'DEFLATE';
  dataOffset: number | null;
  aligned4: boolean | null;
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
  entries: ArchiveEntryInfo[];
}

export interface InspectResponse {
  filename: string;
  fileSize: number;
  report: ApkInspectionReport;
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

export interface ConvertResponse {
  buildId: string;
  downloadUrl: string;
  outputFilename: string;
  mode: 'android-repackage' | 'split-apk-extract' | 'web-bundle-compile';
  resolvedPackageName: string;
  resolvedAppName: string;
  resolvedVersionName: string;
  resolvedVersionCode: number;
  verification: BuildVerificationReport;
  outputInspection: ApkInspectionReport;
  warnings: string[];
}

export interface BuildConfigState {
  appName: string;
  packageName: string;
  versionName: string;
  versionCode: number;
  minSdkVersion: number;
  targetSdkVersion: number;
  zipAlign: boolean;
  signV1: boolean;
  signV2: boolean;
  flattenRootFolder: boolean;
  stripMetaInf: boolean;
  signingMode: 'auto' | 'custom';
  certCommonName: string;
  certOrganization: string;
  customCertPem: string;
  customKeyPem: string;
}

export interface BuildHistoryItem {
  id: string;
  sourceFilename: string;
  outputFilename: string;
  downloadUrl: string;
  mode: ConvertResponse['mode'];
  packageName: string;
  versionName: string;
  versionCode: number;
  outputSize: number;
  apkSha256: string;
  createdAt: string;
  result: ConvertResponse;
}
