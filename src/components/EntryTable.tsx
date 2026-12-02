import { Check, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ArchiveEntryInfo } from '../types';
import { formatBytes } from '../utils/format';

interface EntryTableProps {
  entries: ArchiveEntryInfo[];
  detectedRootPrefix?: string;
  showAlignment?: boolean;
}

export function EntryTable({
  entries,
  detectedRootPrefix = '',
  showAlignment = true,
}: EntryTableProps) {
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'store' | 'deflate'>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (filterMode === 'store' && entry.method !== 'STORE') return false;
      if (filterMode === 'deflate' && entry.method !== 'DEFLATE') return false;
      if (q && !entry.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [entries, query, filterMode]);

  return (
    <div className="border-t border-slate-200">
      <div className="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter archive entries…"
            aria-label="Filter archive entries"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:bg-white focus:outline-none"
          />
        </div>

        <div
          role="group"
          aria-label="Filter by compression method"
          className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 self-start sm:self-auto"
        >
          {(
            [
              { id: 'all', label: `All (${entries.length})` },
              {
                id: 'store',
                label: `STORE (${entries.filter((e) => e.method === 'STORE').length})`,
              },
              {
                id: 'deflate',
                label: `DEFLATE (${entries.filter((e) => e.method === 'DEFLATE').length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterMode(tab.id)}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                filterMode === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="max-h-[340px] overflow-auto border-t border-slate-100">
        {filtered.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-500">
            No entries match the current filter.
          </div>
        ) : (
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2.5 pl-6 pr-3 font-medium">Entry Path</th>
                <th className="px-3 py-2.5 font-medium">Method</th>
                {showAlignment && <th className="px-3 py-2.5 font-medium">4-Byte Align</th>}
                <th className="px-3 py-2.5 text-right font-medium">Compressed</th>
                <th className="py-2.5 pl-3 pr-6 text-right font-medium">Uncompressed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.slice(0, 250).map((entry) => {
                const displayName =
                  detectedRootPrefix && entry.name.startsWith(detectedRootPrefix)
                    ? entry.name.slice(detectedRootPrefix.length)
                    : entry.name;

                return (
                  <tr key={entry.name} className="h-9 hover:bg-slate-50/80 transition-colors">
                    <td className="max-w-[280px] truncate py-2 pl-6 pr-3 font-mono text-slate-800">
                      <span title={entry.name}>{displayName || entry.name}</span>
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-600 whitespace-nowrap">
                      {entry.method}
                    </td>
                    {showAlignment && (
                      <td className="px-3 py-2 whitespace-nowrap">
                        {entry.aligned4 === true ? (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Aligned</span>
                          </span>
                        ) : entry.aligned4 === false ? (
                          <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Unaligned</span>
                          </span>
                        ) : (
                          <span className="text-slate-400">Compressed</span>
                        )}
                      </td>
                    )}
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatBytes(entry.compressedSize)}
                    </td>
                    <td className="py-2 pl-3 pr-6 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {formatBytes(entry.uncompressedSize)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {filtered.length > 250 && (
          <div className="border-t border-slate-100 bg-slate-50 px-6 py-2.5 text-xs text-slate-500">
            Showing first 250 of {filtered.length} matching entries.
          </div>
        )}
      </div>
    </div>
  );
}
