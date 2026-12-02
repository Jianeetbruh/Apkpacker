import { FileArchive, Loader2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';

interface ArchiveDropzoneProps {
  accept: string;
  onFileSelected: (file: File) => void;
  onLoadSample?: (kind: 'web-bundle' | 'android-archive') => void;
  isLoading: boolean;
  loadingLabel?: string;
  title?: string;
  subtitle?: string;
}

export function ArchiveDropzone({
  accept,
  onFileSelected,
  onLoadSample,
  isLoading,
  loadingLabel = 'Inspecting archive contents…',
  title = 'Drop a .zip archive here, or browse from disk',
  subtitle = 'Supports web app bundles (index.html), unpacked Android APK directories, and .xapk / .apks split archives up to 80 MB.',
}: ArchiveDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    onFileSelected(files[0]);
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        handleFiles(e.dataTransfer.files);
      }}
      className={`rounded-xl border border-dashed p-8 transition-colors duration-150 ${
        isDragging
          ? 'border-emerald-600 bg-emerald-50/50'
          : 'border-slate-300 bg-white hover:border-slate-400'
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="sr-only"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />

      <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700">
            {isLoading ? (
              <Loader2 className="h-5 w-5 animate-spin text-emerald-700" aria-hidden="true" />
            ) : (
              <FileArchive className="h-5 w-5" aria-hidden="true" />
            )}
          </div>
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              {isLoading ? loadingLabel : title}
            </h2>
            <p className="mt-1 max-w-xl text-sm leading-relaxed text-slate-600">{subtitle}</p>
          </div>
        </div>

        <button
          type="button"
          disabled={isLoading}
          onClick={() => inputRef.current?.click()}
          className="inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
        >
          <Upload className="h-4 w-4" aria-hidden="true" />
          <span>Choose File</span>
        </button>
      </div>

      {onLoadSample && (
        <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-100 pt-4 text-xs text-slate-600">
          <span className="font-medium text-slate-500">Test with a generated archive:</span>
          <button
            type="button"
            disabled={isLoading}
            onClick={() => onLoadSample('web-bundle')}
            className="font-medium text-emerald-700 underline decoration-emerald-700/30 underline-offset-4 transition-colors hover:text-emerald-800 hover:decoration-emerald-800 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            Load Sample Web App ZIP
          </button>
          <span aria-hidden="true" className="text-slate-300">
            /
          </span>
          <button
            type="button"
            disabled={isLoading}
            onClick={() => onLoadSample('android-archive')}
            className="font-medium text-slate-700 underline decoration-slate-400/50 underline-offset-4 transition-colors hover:text-slate-900 hover:decoration-slate-900 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            Load Sample Android Archive ZIP
          </button>
        </div>
      )}
    </div>
  );
}
