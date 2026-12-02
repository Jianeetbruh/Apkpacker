import { AlertCircle, CheckCircle2, FileCode2, ShieldCheck } from 'lucide-react';
import type { InspectResponse } from '../types';
import { describeArchiveKind, formatBytes } from '../utils/format';
import { ArchiveDropzone } from './ArchiveDropzone';
import { EntryTable } from './EntryTable';

interface InspectorViewProps {
  inspected: InspectResponse | null;
  isInspecting: boolean;
  error: string | null;
  onInspectFile: (file: File) => void;
}

export function InspectorView({
  inspected,
  isInspecting,
  error,
  onInspectFile,
}: InspectorViewProps) {
  const report = inspected?.report ?? null;
  const classification = report ? describeArchiveKind(report.archiveKind) : null;

  return (
    <div className="space-y-6">
      <div className="max-w-2xl">
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl [text-wrap:balance]">
          APK & ZIP Structural Inspector
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Audit binary AndroidManifest.xml metadata, JAR v1 and APK v2 signature blocks, and
          4-byte data-offset alignment across every entry.
        </p>
      </div>

      <ArchiveDropzone
        accept=".apk,.zip,.xapk,.apks"
        onFileSelected={onInspectFile}
        isLoading={isInspecting}
        loadingLabel="Parsing central directory & binary manifest…"
        title="Drop any .apk or .zip archive to inspect"
        subtitle="Reads local file headers, binary AXML resource maps, Dalvik DEX presence, and APK Signature Block 42 markers."
      />

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {inspected && report && classification && (
        <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-200">
          <div className="flex flex-col gap-3 p-6 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900">
                {inspected.filename}
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                <span>{classification.title}</span>
                <span aria-hidden="true"> · </span>
                <span className="font-mono tabular-nums">{formatBytes(inspected.fileSize)}</span>
                <span aria-hidden="true"> · </span>
                <span className="tabular-nums">{report.totalEntries} entries</span>
                <span aria-hidden="true"> · </span>
                <span className="font-mono tabular-nums">
                  {formatBytes(report.totalUncompressedBytes)} uncompressed
                </span>
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-2">
            {/* Manifest Summary */}
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <FileCode2 className="h-4 w-4 text-slate-400" aria-hidden="true" />
                <span>AndroidManifest.xml</span>
              </div>

              {report.manifest ? (
                <dl className="mt-3 space-y-2.5 text-xs">
                  <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                    <dt className="text-slate-500">Format</dt>
                    <dd className="font-mono text-slate-900">
                      {report.manifest.isBinary ? 'Compiled Binary AXML' : 'Plain-Text XML'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                    <dt className="text-slate-500">Package ID</dt>
                    <dd className="font-mono text-slate-900">
                      {report.manifest.packageName ?? 'Not declared'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                    <dt className="text-slate-500">Version</dt>
                    <dd className="font-mono tabular-nums text-slate-900">
                      {report.manifest.versionName ?? '—'} (code{' '}
                      {report.manifest.versionCode ?? '—'})
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                    <dt className="text-slate-500">SDK Range</dt>
                    <dd className="font-mono tabular-nums text-slate-900">
                      min {report.manifest.minSdkVersion ?? '—'} / target{' '}
                      {report.manifest.targetSdkVersion ?? '—'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500">Permissions</dt>
                    <dd className="text-right font-mono text-slate-800">
                      {report.manifest.permissions.length > 0
                        ? report.manifest.permissions.join(', ')
                        : 'None'}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="mt-3 text-xs text-slate-500">
                  No AndroidManifest.xml present in this archive.
                </p>
              )}
            </div>

            {/* Alignment & Signatures */}
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <ShieldCheck className="h-4 w-4 text-slate-400" aria-hidden="true" />
                <span>Alignment & Signature Verification</span>
              </div>

              <dl className="mt-3 space-y-2.5 text-xs">
                <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                  <dt className="text-slate-500">Dalvik Bytecode (classes.dex)</dt>
                  <dd className="font-medium text-slate-900">
                    {report.hasDex ? 'Present' : 'Not present'}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                  <dt className="text-slate-500">Resource Table (resources.arsc)</dt>
                  <dd className="font-medium text-slate-900">
                    {report.hasResourcesArsc ? 'Present' : 'Not present'}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                  <dt className="text-slate-500">JAR v1 Signature (META-INF)</dt>
                  <dd className="inline-flex items-center gap-1 font-medium text-slate-900">
                    {report.hasV1Signature ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                        <span>Present</span>
                      </>
                    ) : (
                      <span className="text-slate-500">Absent</span>
                    )}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                  <dt className="text-slate-500">APK Signature Scheme v2</dt>
                  <dd className="inline-flex items-center gap-1 font-medium text-slate-900">
                    {report.hasV2Signature ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                        <span>Present</span>
                      </>
                    ) : (
                      <span className="text-slate-500">Absent</span>
                    )}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">4-Byte Zipalign Audit</dt>
                  <dd className="font-mono tabular-nums text-slate-900">
                    {report.alignedStoreEntries} aligned / {report.unalignedStoreEntries} unaligned
                  </dd>
                </div>
              </dl>
            </div>
          </div>

          <EntryTable
            entries={report.entries}
            detectedRootPrefix={report.detectedRootPrefix}
            showAlignment
          />
        </div>
      )}
    </div>
  );
}
