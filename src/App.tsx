import { AlertCircle, AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import { useRef, useState } from 'react';
import { ArchiveDropzone } from './components/ArchiveDropzone';
import { BuildConfigPanel } from './components/BuildConfigPanel';
import { BuildGuideView } from './components/BuildGuideView';
import { EntryTable } from './components/EntryTable';
import { HistoryView } from './components/HistoryView';
import { InspectorView } from './components/InspectorView';
import { ResultPanel } from './components/ResultPanel';
import { TopBar } from './components/TopBar';
import type {
  ActiveView,
  BuildConfigState,
  BuildHistoryItem,
  ConvertResponse,
  InspectResponse,
} from './types';
import {
  deriveAppNameFromFilename,
  derivePackageFromFilename,
  describeArchiveKind,
  formatBytes,
} from './utils/format';

const DEFAULT_CONFIG: BuildConfigState = {
  appName: 'My Android App',
  packageName: 'com.apkpacker.webapp',
  versionName: '1.0.0',
  versionCode: 1,
  minSdkVersion: 24,
  targetSdkVersion: 34,
  zipAlign: true,
  signV1: true,
  signV2: true,
  flattenRootFolder: true,
  stripMetaInf: true,
  signingMode: 'auto',
  certCommonName: 'ApkPacker Release',
  certOrganization: 'ApkPacker',
  customCertPem: '',
  customKeyPem: '',
};

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('converter');

  // Converter state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [archiveInfo, setArchiveInfo] = useState<InspectResponse | null>(null);
  const [isInspecting, setIsInspecting] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);

  const [config, setConfig] = useState<BuildConfigState>(DEFAULT_CONFIG);
  const [customIconFile, setCustomIconFile] = useState<File | null>(null);

  const [isConverting, setIsConverting] = useState(false);
  const [convertError, setConvertError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<ConvertResponse | null>(null);

  // Dedicated Inspector state
  const [inspectorData, setInspectorData] = useState<InspectResponse | null>(null);
  const [inspectorLoading, setInspectorLoading] = useState(false);
  const [inspectorError, setInspectorError] = useState<string | null>(null);

  // Session build history
  const [history, setHistory] = useState<BuildHistoryItem[]>([]);

  const hiddenPickerRef = useRef<HTMLInputElement>(null);

  const handleSelectConverterFile = async (file: File) => {
    setSelectedFile(file);
    setInspectError(null);
    setConvertError(null);
    setLastResult(null);
    setIsInspecting(true);

    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/inspect', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to inspect archive.');
      }
      const typed = data as InspectResponse;
      setArchiveInfo(typed);

      // Populate sensible defaults from manifest or filename
      const m = typed.report.manifest;
      setConfig((prev) => ({
        ...prev,
        appName: m?.label || deriveAppNameFromFilename(file.name),
        packageName: m?.packageName || derivePackageFromFilename(file.name),
        versionName: m?.versionName || '1.0.0',
        versionCode: m?.versionCode || 1,
        minSdkVersion: m?.minSdkVersion || 24,
        targetSdkVersion: m?.targetSdkVersion || 34,
      }));
    } catch (err) {
      setArchiveInfo(null);
      setInspectError(err instanceof Error ? err.message : 'Could not inspect archive.');
    } finally {
      setIsInspecting(false);
    }
  };

  const handleLoadSample = async (kind: 'web-bundle' | 'android-archive') => {
    setInspectError(null);
    setConvertError(null);
    setIsInspecting(true);
    try {
      const res = await fetch(`/api/samples/${kind}`);
      if (!res.ok) throw new Error('Failed to generate sample ZIP archive.');
      const blob = await res.blob();
      const filename =
        kind === 'web-bundle' ? 'fieldtimer-webapp.zip' : 'notes-android-archive.zip';
      const file = new File([blob], filename, { type: 'application/zip' });
      await handleSelectConverterFile(file);
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : 'Failed to load sample.');
      setIsInspecting(false);
    }
  };

  const handleConvert = async () => {
    if (!selectedFile) return;
    setIsConverting(true);
    setConvertError(null);

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      if (customIconFile) {
        formData.append('icon', customIconFile);
      }
      formData.append('appName', config.appName);
      formData.append('packageName', config.packageName);
      formData.append('versionName', config.versionName);
      formData.append('versionCode', String(config.versionCode));
      formData.append('minSdkVersion', String(config.minSdkVersion));
      formData.append('targetSdkVersion', String(config.targetSdkVersion));
      formData.append('zipAlign', String(config.zipAlign));
      formData.append('signV1', String(config.signV1));
      formData.append('signV2', String(config.signV2));
      formData.append('flattenRootFolder', String(config.flattenRootFolder));
      formData.append('stripMetaInf', String(config.stripMetaInf));
      formData.append('certCommonName', config.certCommonName);
      formData.append('certOrganization', config.certOrganization);

      if (config.signingMode === 'custom') {
        formData.append('customCertPem', config.customCertPem);
        formData.append('customKeyPem', config.customKeyPem);
      }

      const res = await fetch('/api/convert', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Conversion failed.');
      }

      const result = data as ConvertResponse;
      setLastResult(result);
      setHistory((prev) => [
        {
          id: result.buildId,
          sourceFilename: selectedFile.name,
          outputFilename: result.outputFilename,
          downloadUrl: result.downloadUrl,
          mode: result.mode,
          packageName: result.resolvedPackageName,
          versionName: result.resolvedVersionName,
          versionCode: result.resolvedVersionCode,
          outputSize: result.verification.outputSize,
          apkSha256: result.verification.apkSha256,
          createdAt: new Date().toISOString(),
          result,
        },
        ...prev,
      ]);
    } catch (err) {
      setConvertError(err instanceof Error ? err.message : 'APK conversion failed.');
    } finally {
      setIsConverting(false);
    }
  };

  const handleInspectStandalone = async (file: File) => {
    setInspectorLoading(true);
    setInspectorError(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/inspect', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to inspect archive.');
      setInspectorData(data as InspectResponse);
    } catch (err) {
      setInspectorError(err instanceof Error ? err.message : 'Inspection failed.');
      setInspectorData(null);
    } finally {
      setInspectorLoading(false);
    }
  };

  const handleInspectOutputResult = (result: ConvertResponse) => {
    setInspectorError(null);
    setInspectorData({
      filename: result.outputFilename,
      fileSize: result.verification.outputSize,
      report: result.outputInspection,
    });
    setActiveView('inspector');
  };

  const classification = archiveInfo ? describeArchiveKind(archiveInfo.report.archiveKind) : null;
  const canConvert = Boolean(selectedFile && archiveInfo && classification?.convertible && !isInspecting);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <input
        ref={hiddenPickerRef}
        type="file"
        accept=".zip,.xapk,.apks"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            setActiveView('converter');
            handleSelectConverterFile(file);
          }
          e.target.value = '';
        }}
      />

      <TopBar
        activeView={activeView}
        onNavigate={setActiveView}
        onPrimaryAction={() => hiddenPickerRef.current?.click()}
        hasActiveArchive={Boolean(selectedFile)}
      />

      <main className="mx-auto w-full max-w-[1320px] flex-1 px-6 py-8">
        {activeView === 'converter' && (
          <div className="space-y-8">
            <div className="max-w-3xl">
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-4xl [text-wrap:balance]">
                Convert ZIP archives into signed Android APKs
              </h1>
              <p className="mt-2.5 text-base leading-relaxed text-slate-600">
                Repackage unpacked Android archives or compile HTML5 web bundles into 4-byte
                zipaligned, v1 and v2 signed APK files ready for installation.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
              {/* Left 7 columns: Archive Dropzone, Inspection Table, and Build Result */}
              <div className="space-y-6 lg:col-span-7">
                {!archiveInfo ? (
                  <ArchiveDropzone
                    accept=".zip,.xapk,.apks"
                    onFileSelected={handleSelectConverterFile}
                    onLoadSample={handleLoadSample}
                    isLoading={isInspecting}
                  />
                ) : (
                  <section
                    aria-label="Selected archive overview"
                    className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                  >
                    <div className="flex flex-col gap-4 p-6 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          {classification?.convertible ? (
                            <CheckCircle2
                              className="h-4 w-4 shrink-0 text-emerald-700"
                              aria-hidden="true"
                            />
                          ) : (
                            <AlertTriangle
                              className="h-4 w-4 shrink-0 text-amber-700"
                              aria-hidden="true"
                            />
                          )}
                          <h2 className="font-display text-base font-semibold text-slate-900">
                            {archiveInfo.filename}
                          </h2>
                        </div>

                        <p className="mt-1 text-xs text-slate-600">
                          <span>{classification?.title}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono tabular-nums">
                            {formatBytes(archiveInfo.fileSize)}
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span className="tabular-nums">
                            {archiveInfo.report.totalEntries} entries
                          </span>
                          {archiveInfo.report.detectedRootPrefix && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="font-mono">
                                root: {archiveInfo.report.detectedRootPrefix}
                              </span>
                            </>
                          )}
                        </p>

                        <p className="mt-2.5 text-sm text-slate-600">
                          {classification?.summary}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => hiddenPickerRef.current?.click()}
                          className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                        >
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Replace ZIP</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedFile(null);
                            setArchiveInfo(null);
                            setInspectError(null);
                            setConvertError(null);
                            setLastResult(null);
                          }}
                          className="min-h-[38px] rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-slate-900 whitespace-nowrap shrink-0"
                        >
                          Clear
                        </button>
                      </div>
                    </div>

                    {!classification?.convertible && (
                      <div className="border-t border-amber-200 bg-amber-50 px-6 py-3.5 text-xs text-amber-900">
                        Tip: If this is a web project, run its production build first so{' '}
                        <span className="font-mono">index.html</span> is present, or load one of the
                        sample archives via Replace ZIP.
                      </div>
                    )}

                    <EntryTable
                      entries={archiveInfo.report.entries}
                      detectedRootPrefix={archiveInfo.report.detectedRootPrefix}
                      showAlignment={false}
                    />
                  </section>
                )}

                {inspectError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                    <span>{inspectError}</span>
                  </div>
                )}

                {convertError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                    <span>{convertError}</span>
                  </div>
                )}

                {lastResult && (
                  <ResultPanel
                    result={lastResult}
                    onInspectOutput={handleInspectOutputResult}
                  />
                )}
              </div>

              {/* Right 5 columns: Build & Signing Configuration */}
              <div className="lg:col-span-5">
                <BuildConfigPanel
                  config={config}
                  onChange={setConfig}
                  inspection={archiveInfo?.report ?? null}
                  customIconFile={customIconFile}
                  onCustomIconChange={setCustomIconFile}
                  onConvert={handleConvert}
                  isConverting={isConverting}
                  canConvert={canConvert}
                />
              </div>
            </div>
          </div>
        )}

        {activeView === 'inspector' && (
          <InspectorView
            inspected={inspectorData}
            isInspecting={inspectorLoading}
            error={inspectorError}
            onInspectFile={handleInspectStandalone}
          />
        )}

        {activeView === 'guide' && <BuildGuideView />}

        {activeView === 'history' && (
          <HistoryView
            items={history}
            onInspectBuild={handleInspectOutputResult}
            onGoToConverter={() => setActiveView('converter')}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1320px] flex-col gap-2 px-6 py-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <span>ApkPacker · Binary AXML, Dalvik DEX, 4-Byte Zipalign & RSA-2048 Signing</span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setActiveView('inspector')}
              className="hover:text-slate-900 transition-colors"
            >
              Inspect APK
            </button>
            <button
              type="button"
              onClick={() => setActiveView('guide')}
              className="hover:text-slate-900 transition-colors"
            >
              Build Guide
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
