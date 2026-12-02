import { Download, FileSearch, FolderOutput } from 'lucide-react';
import type { BuildHistoryItem, ConvertResponse } from '../types';
import { describeBuildMode, formatBytes } from '../utils/format';

interface HistoryViewProps {
  items: BuildHistoryItem[];
  onInspectBuild: (result: ConvertResponse) => void;
  onGoToConverter: () => void;
}

export function HistoryView({
  items,
  onInspectBuild,
  onGoToConverter,
}: HistoryViewProps) {
  return (
    <div className="space-y-6">
      <div className="max-w-2xl">
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl [text-wrap:balance]">
          Session Build History
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          APKs built during this session remain available for download and structural inspection.
        </p>
      </div>

      {items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500">
            <FolderOutput className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-base font-semibold text-slate-900">
            No APK builds yet
          </h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
            Convert a .zip archive in the Converter to see output sizes, SHA-256 digests, and
            re-download links here.
          </p>
          <button
            type="button"
            onClick={onGoToConverter}
            className="mt-5 inline-flex min-h-[40px] items-center rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-800 whitespace-nowrap"
          >
            Open Converter
          </button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="py-3 pl-6 pr-3 font-medium">Output APK</th>
                  <th className="px-3 py-3 font-medium">Pipeline</th>
                  <th className="px-3 py-3 font-medium">Package ID</th>
                  <th className="px-3 py-3 text-right font-medium">Size</th>
                  <th className="px-3 py-3 font-medium">SHA-256 Prefix</th>
                  <th className="py-3 pl-3 pr-6 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 pl-6 pr-3 font-medium text-slate-900 whitespace-nowrap">
                      <div>{item.outputFilename}</div>
                      <div className="text-[11px] font-normal text-slate-500">
                        from {item.sourceFilename}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-slate-600 whitespace-nowrap">
                      {describeBuildMode(item.mode)}
                    </td>
                    <td className="px-3 py-3 font-mono text-slate-800 whitespace-nowrap">
                      {item.packageName} ({item.versionName})
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {formatBytes(item.outputSize)}
                    </td>
                    <td className="px-3 py-3 font-mono text-slate-600 whitespace-nowrap">
                      {item.apkSha256.slice(0, 16)}…
                    </td>
                    <td className="py-3 pl-3 pr-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onInspectBuild(item.result)}
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <FileSearch className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Inspect</span>
                        </button>
                        <a
                          href={item.downloadUrl}
                          download={item.outputFilename}
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-800"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Download</span>
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
