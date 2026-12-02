import { AlertTriangle, CheckCircle2, Download, FileSearch } from 'lucide-react';
import type { ConvertResponse } from '../types';
import { describeBuildMode, formatBytes } from '../utils/format';

interface ResultPanelProps {
  result: ConvertResponse;
  onInspectOutput: (result: ConvertResponse) => void;
}

export function ResultPanel({ result, onInspectOutput }: ResultPanelProps) {
  const { verification } = result;

  return (
    <section
      aria-label="APK conversion result"
      className="rounded-xl border border-emerald-200 bg-white divide-y divide-slate-200"
    >
      <div className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              {result.outputFilename}
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              <span>{describeBuildMode(result.mode)}</span>
              <span aria-hidden="true"> · </span>
              <span className="font-mono tabular-nums">{formatBytes(verification.outputSize)}</span>
              <span aria-hidden="true"> · </span>
              <span className="tabular-nums">{verification.entryCount} entries</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onInspectOutput(result)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <FileSearch className="h-4 w-4" aria-hidden="true" />
            <span>Inspect Output</span>
          </button>

          <a
            href={result.downloadUrl}
            download={result.outputFilename}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>Download APK</span>
          </a>
        </div>
      </div>

      {result.warnings.length > 0 && (
        <div className="bg-amber-50/70 px-6 py-3.5">
          {result.warnings.map((w, idx) => (
            <div key={idx} className="flex items-start gap-2 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      <dl className="grid grid-cols-1 gap-x-6 gap-y-4 p-6 sm:grid-cols-2 text-xs">
        <div>
          <dt className="text-slate-500">Package ID & Version</dt>
          <dd className="mt-1 font-mono text-slate-900">
            {result.resolvedPackageName} ({result.resolvedVersionName} · code{' '}
            <span className="tabular-nums">{result.resolvedVersionCode}</span>)
          </dd>
        </div>

        <div>
          <dt className="text-slate-500">4-Byte Zipalign Verification</dt>
          <dd className="mt-1 font-medium text-slate-900">
            {verification.allStoreEntriesAligned
              ? `Verified (${verification.alignedStoreEntries} uncompressed entries aligned)`
              : `Disabled or unaligned entries present`}
          </dd>
        </div>

        <div>
          <dt className="text-slate-500">Signature Schemes</dt>
          <dd className="mt-1 text-slate-900">
            {[
              verification.v1Signed ? 'JAR v1 (CERT.RSA)' : null,
              verification.v2Signed ? 'APK Signature Scheme v2' : null,
            ]
              .filter(Boolean)
              .join(' · ') || 'Unsigned'}
          </dd>
        </div>

        <div>
          <dt className="text-slate-500">Certificate Subject</dt>
          <dd className="mt-1 truncate font-mono text-slate-800" title={verification.certSubject}>
            {verification.certSubject}
          </dd>
        </div>

        <div className="sm:col-span-2">
          <dt className="text-slate-500">Certificate SHA-256 Fingerprint</dt>
          <dd className="mt-1 break-all font-mono text-[11px] text-slate-700">
            {verification.certSha256Fingerprint}
          </dd>
        </div>

        <div className="sm:col-span-2">
          <dt className="text-slate-500">Output APK SHA-256 Digest</dt>
          <dd className="mt-1 break-all font-mono text-[11px] text-slate-700">
            {verification.apkSha256}
          </dd>
        </div>
      </dl>
    </section>
  );
}
