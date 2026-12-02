import { Loader2, PackageCheck, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ApkInspectionReport, BuildConfigState } from '../types';
import { isValidPackageName } from '../utils/format';

interface BuildConfigPanelProps {
  config: BuildConfigState;
  onChange: (next: BuildConfigState) => void;
  inspection: ApkInspectionReport | null;
  customIconFile: File | null;
  onCustomIconChange: (file: File | null) => void;
  onConvert: () => void;
  isConverting: boolean;
  canConvert: boolean;
}

export function BuildConfigPanel({
  config,
  onChange,
  inspection,
  customIconFile,
  onCustomIconChange,
  onConvert,
  isConverting,
  canConvert,
}: BuildConfigPanelProps) {
  const iconInputRef = useRef<HTMLInputElement>(null);
  const [iconPreviewUrl, setIconPreviewUrl] = useState<string>('');

  const isWebBundle = !inspection || inspection.archiveKind === 'web-bundle';
  const isAndroidRepackage =
    inspection?.archiveKind === 'android-zip' ||
    inspection?.archiveKind === 'apk' ||
    inspection?.archiveKind === 'split-apk';

  useEffect(() => {
    if (customIconFile) {
      const objectUrl = URL.createObjectURL(customIconFile);
      setIconPreviewUrl(objectUrl);
      return () => URL.revokeObjectURL(objectUrl);
    }
    const encoded = encodeURIComponent(config.appName || 'My Android App');
    setIconPreviewUrl(`/api/icon-preview?appName=${encoded}`);
  }, [customIconFile, config.appName]);

  const packageValid = isValidPackageName(config.packageName);

  const update = <K extends keyof BuildConfigState>(key: K, value: BuildConfigState[K]) => {
    onChange({ ...config, [key]: value });
  };

  return (
    <aside className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-200">
      {/* Section 1: Package Identity */}
      <div className="p-6">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-display text-base font-semibold text-slate-900">
            01. Package Identity
          </h2>
          {isAndroidRepackage && inspection?.manifest?.isBinary && (
            <span className="text-xs text-slate-500">Read from binary manifest</span>
          )}
        </div>
        <p className="mt-1 text-xs text-slate-500">
          {isWebBundle
            ? 'Compiled into binary AndroidManifest.xml and resources.arsc.'
            : 'Existing compiled manifest attributes are preserved during repackaging.'}
        </p>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="appName" className="block text-xs font-medium text-slate-700">
              Application Name
            </label>
            <input
              id="appName"
              type="text"
              value={config.appName}
              disabled={isAndroidRepackage}
              onChange={(e) => update('appName', e.target.value)}
              placeholder="My Android App"
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="packageName" className="block text-xs font-medium text-slate-700">
              Package ID (Reverse Domain)
            </label>
            <input
              id="packageName"
              type="text"
              value={config.packageName}
              disabled={isAndroidRepackage}
              onChange={(e) => update('packageName', e.target.value)}
              placeholder="com.company.myapp"
              className={`mt-1.5 w-full rounded-lg border bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500 ${
                !packageValid && isWebBundle
                  ? 'border-red-400 focus:border-red-600'
                  : 'border-slate-200 focus:border-emerald-700'
              }`}
            />
            {!packageValid && isWebBundle && (
              <p className="mt-1 text-xs text-red-600">
                Use at least two dot-separated identifiers (e.g. com.example.app).
              </p>
            )}
          </div>

          <div>
            <label htmlFor="versionName" className="block text-xs font-medium text-slate-700">
              Version Name
            </label>
            <input
              id="versionName"
              type="text"
              value={config.versionName}
              disabled={isAndroidRepackage}
              onChange={(e) => update('versionName', e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-emerald-700 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
            />
          </div>

          <div>
            <label htmlFor="versionCode" className="block text-xs font-medium text-slate-700">
              Version Code
            </label>
            <input
              id="versionCode"
              type="number"
              min={1}
              value={config.versionCode}
              disabled={isAndroidRepackage}
              onChange={(e) => update('versionCode', Math.max(1, Number(e.target.value) || 1))}
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-emerald-700 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
            />
          </div>

          <div>
            <label htmlFor="minSdk" className="block text-xs font-medium text-slate-700">
              Min SDK Level
            </label>
            <input
              id="minSdk"
              type="number"
              min={21}
              max={35}
              value={config.minSdkVersion}
              disabled={isAndroidRepackage}
              onChange={(e) =>
                update('minSdkVersion', Math.min(35, Math.max(21, Number(e.target.value) || 24)))
              }
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-emerald-700 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
            />
          </div>

          <div>
            <label htmlFor="targetSdk" className="block text-xs font-medium text-slate-700">
              Target SDK Level
            </label>
            <input
              id="targetSdk"
              type="number"
              min={24}
              max={35}
              value={config.targetSdkVersion}
              disabled={isAndroidRepackage}
              onChange={(e) =>
                update('targetSdkVersion', Math.min(35, Math.max(24, Number(e.target.value) || 34)))
              }
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-emerald-700 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
            />
          </div>
        </div>
      </div>

      {/* Section 2: Launcher Icon (for Web Bundles) */}
      {isWebBundle && (
        <div className="p-6">
          <h2 className="font-display text-base font-semibold text-slate-900">
            02. Launcher Icon
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Embedded at <span className="font-mono">res/mipmap-xxhdpi-v4/ic_launcher.png</span>.
          </p>

          <div className="mt-4 flex items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
              {iconPreviewUrl ? (
                <img
                  src={iconPreviewUrl}
                  alt="Launcher icon preview"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <PackageCheck className="h-6 w-6 text-slate-400" aria-hidden="true" />
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={iconInputRef}
                type="file"
                accept="image/png"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  onCustomIconChange(file);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => iconInputRef.current?.click()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{customIconFile ? 'Replace PNG' : 'Upload PNG'}</span>
              </button>
              {customIconFile && (
                <button
                  type="button"
                  onClick={() => onCustomIconChange(null)}
                  className="min-h-[38px] rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-slate-900 whitespace-nowrap shrink-0"
                >
                  Use Default
                </button>
              )}
            </div>
          </div>
          {customIconFile && (
            <p className="mt-2 truncate font-mono text-xs text-slate-500">{customIconFile.name}</p>
          )}
        </div>
      )}

      {/* Section 3: Alignment & Cryptographic Signing */}
      <div className="p-6">
        <h2 className="font-display text-base font-semibold text-slate-900">
          {isWebBundle ? '03. Alignment & Signing' : '02. Alignment & Signing'}
        </h2>

        <div className="mt-4 space-y-2.5">
          <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={config.zipAlign}
              onChange={(e) => update('zipAlign', e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
            />
            <span>
              4-byte <span className="font-mono text-xs">zipalign</span> boundary on uncompressed entries (4096-byte for <span className="font-mono text-xs">.so</span>)
            </span>
          </label>

          <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={config.signV1}
              onChange={(e) => update('signV1', e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
            />
            <span>Sign with JAR Signature Scheme v1 (META-INF/CERT.RSA)</span>
          </label>

          <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={config.signV2}
              onChange={(e) => update('signV2', e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
            />
            <span>Sign with APK Signature Scheme v2 (APK Sig Block 42)</span>
          </label>

          <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={config.flattenRootFolder}
              onChange={(e) => update('flattenRootFolder', e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
            />
            <span>Flatten single top-level wrapper folder automatically</span>
          </label>
        </div>

        {(config.signV1 || config.signV2) && (
          <div className="mt-5 border-t border-slate-100 pt-4">
            <div
              role="group"
              aria-label="Signing certificate mode"
              className="inline-flex w-full items-center gap-1 rounded-lg bg-slate-100 p-1"
            >
              <button
                type="button"
                onClick={() => update('signingMode', 'auto')}
                className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  config.signingMode === 'auto'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Auto RSA-2048 Cert
              </button>
              <button
                type="button"
                onClick={() => update('signingMode', 'custom')}
                className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  config.signingMode === 'custom'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Custom PEM Keystore
              </button>
            </div>

            {config.signingMode === 'auto' ? (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="certCn" className="block text-xs font-medium text-slate-700">
                    Certificate CN
                  </label>
                  <input
                    id="certCn"
                    type="text"
                    value={config.certCommonName}
                    onChange={(e) => update('certCommonName', e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="certOrg" className="block text-xs font-medium text-slate-700">
                    Organization
                  </label>
                  <input
                    id="certOrg"
                    type="text"
                    value={config.certOrganization}
                    onChange={(e) => update('certOrganization', e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </div>
              </div>
            ) : (
              <div className="mt-3 space-y-3">
                <div>
                  <label htmlFor="customCert" className="block text-xs font-medium text-slate-700">
                    X.509 Certificate (PEM)
                  </label>
                  <textarea
                    id="customCert"
                    rows={3}
                    value={config.customCertPem}
                    onChange={(e) => update('customCertPem', e.target.value)}
                    placeholder="-----BEGIN CERTIFICATE-----"
                    className="mt-1 w-full rounded-lg border border-slate-200 p-2 font-mono text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="customKey" className="block text-xs font-medium text-slate-700">
                    RSA Private Key (PEM)
                  </label>
                  <textarea
                    id="customKey"
                    rows={3}
                    value={config.customKeyPem}
                    onChange={(e) => update('customKeyPem', e.target.value)}
                    placeholder="-----BEGIN PRIVATE KEY-----"
                    className="mt-1 w-full rounded-lg border border-slate-200 p-2 font-mono text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Action Footer */}
      <div className="bg-slate-50/70 p-6">
        <button
          type="button"
          disabled={!canConvert || isConverting || (isWebBundle && !packageValid)}
          onClick={onConvert}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
        >
          {isConverting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Building & Signing APK…</span>
            </>
          ) : (
            <span>Build Signed APK</span>
          )}
        </button>
      </div>
    </aside>
  );
}
