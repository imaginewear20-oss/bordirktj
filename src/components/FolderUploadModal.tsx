import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  File as FileIcon,
  FolderUp,
  Info,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  EmbroideryFile,
  MAX_FILES_PER_FOLDER_UPLOAD,
  WorkOrder,
} from '../types/embroidery';
import {
  BatchUploadController,
  detectFolderPickerSupport,
  extractFilesFromDataTransfer,
  extractFilesFromFileList,
  FolderUploadMode,
  formatFileSize,
  prepareFolderUpload,
  PreparedFolderUpload,
  RawPickedFile,
  startDesignFolderUpload,
  UploadItemProgress,
  ValidatedUploadItem,
} from '../lib/embroideryFileService';

interface FolderUploadModalProps {
  order: WorkOrder | null;
  existingFiles: EmbroideryFile[];
  initialRawFiles: RawPickedFile[] | null;
  onClose: () => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

type Stage = 'select' | 'review' | 'uploading' | 'done';

export const FolderUploadModal: React.FC<FolderUploadModalProps> = ({
  order,
  existingFiles,
  initialRawFiles,
  onClose,
  onToast,
}) => {
  const [stage, setStage] = useState<Stage>('select');
  const [prepared, setPrepared] = useState<PreparedFolderUpload | null>(null);
  const [folderName, setFolderName] = useState('');
  const [uploadMode, setUploadMode] = useState<FolderUploadMode>('new_version');
  const [notes, setNotes] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [readingEntries, setReadingEntries] = useState(false);
  const [localError, setLocalError] = useState('');

  // Upload progress tracking
  const [itemStates, setItemStates] = useState<Record<string, UploadItemProgress>>({});
  const [activeVersion, setActiveVersion] = useState<number>(1);
  const [replaceDoneOnce, setReplaceDoneOnce] = useState(false);

  const controllerRef = useRef<BatchUploadController | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const multiFileInputRef = useRef<HTMLInputElement | null>(null);

  const folderSupport = useMemo(() => detectFolderPickerSupport(), []);
  const maxVersion = useMemo(
    () => existingFiles.reduce((max, f) => Math.max(max, f.version), 0),
    [existingFiles]
  );
  const nextVersion = maxVersion + 1;

  // Apply non-standard webkitdirectory attribute via ref so React + TypeScript stay clean
  useEffect(() => {
    if (folderInputRef.current) {
      folderInputRef.current.setAttribute('webkitdirectory', '');
      folderInputRef.current.setAttribute('directory', '');
    }
  }, [order, stage]);

  const applyRawFiles = (rawFiles: RawPickedFile[]) => {
    setLocalError('');
    if (rawFiles.length === 0) {
      setLocalError('Tidak ada file ditemukan dalam pilihan atau folder tersebut.');
      return;
    }
    const result = prepareFolderUpload(rawFiles);
    setPrepared(result);
    setFolderName(result.detectedFolderName);
    setUploadMode(existingFiles.length > 0 ? 'new_version' : 'new_version');
    setItemStates({});
    setReplaceDoneOnce(false);
    setStage('review');
  };

  // Initialize when modal opens
  useEffect(() => {
    if (!order) {
      controllerRef.current = null;
      return;
    }
    setLocalError('');
    setNotes('');
    setIsDragging(false);
    setReadingEntries(false);
    setItemStates({});
    setReplaceDoneOnce(false);

    if (initialRawFiles && initialRawFiles.length > 0) {
      applyRawFiles(initialRawFiles);
    } else {
      setPrepared(null);
      setFolderName('');
      setStage('select');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, initialRawFiles]);

  if (!order) return null;

  const isUploading = stage === 'uploading';

  const handleFolderPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const raw = extractFilesFromFileList(files);
    applyRawFiles(raw);
    e.target.value = '';
  };

  const handleMultiFilesPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const raw = extractFilesFromFileList(files);
    applyRawFiles(raw);
    e.target.value = '';
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (isUploading) return;

    setReadingEntries(true);
    setLocalError('');
    try {
      const raw = await extractFilesFromDataTransfer(e.dataTransfer);
      applyRawFiles(raw);
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Gagal membaca folder yang di-drop.'
      );
    } finally {
      setReadingEntries(false);
    }
  };

  const handleRemovePreparedFile = (clientId: string) => {
    if (!prepared) return;
    const nextValid = prepared.validFiles.filter((f) => f.clientId !== clientId);
    const nextSize = nextValid.reduce((sum, f) => sum + f.fileSize, 0);
    setPrepared({
      ...prepared,
      validFiles: nextValid,
      totalSize: nextSize,
    });
  };

  const runBatchUpload = async (
    itemsToUpload: ValidatedUploadItem[],
    isRetry: boolean
  ) => {
    if (!prepared || itemsToUpload.length === 0) return;

    const cleanFolder = folderName.trim() || prepared.detectedFolderName || 'Desain';
    setLocalError('');
    setStage('uploading');

    // Initialize queued states for the items we are about to upload
    setItemStates((prev) => {
      const next = isRetry ? { ...prev } : {};
      for (const item of itemsToUpload) {
        next[item.clientId] = {
          clientId: item.clientId,
          fileName: item.fileName,
          relativePath: item.relativePath,
          fileSize: item.fileSize,
          status: 'queued',
          progress: 0,
          bytesTransferred: 0,
        };
      }
      return next;
    });

    const controller = startDesignFolderUpload({
      order,
      items: itemsToUpload,
      folderName: cleanFolder,
      existingFiles,
      mode: uploadMode,
      versionOverride: isRetry ? activeVersion : undefined,
      skipReplaceCleanup: isRetry || replaceDoneOnce,
      notes,
      onItemUpdate: (update) => {
        setItemStates((prev) => ({
          ...prev,
          [update.clientId]: update,
        }));
      },
    });

    controllerRef.current = controller;

    try {
      const result = await controller.promise;
      setActiveVersion(result.version);
      if (uploadMode === 'replace') {
        setReplaceDoneOnce(true);
      }
      setStage('done');

      if (result.succeededCount > 0 && result.failedCount === 0 && result.canceledCount === 0) {
        onToast(
          'success',
          `Folder "${result.folderName}" (${result.succeededCount} file) berhasil diunggah.`
        );
      } else if (result.succeededCount > 0) {
        onToast(
          'info',
          `${result.succeededCount} file berhasil diunggah, ${result.failedCount} gagal, ${result.canceledCount} dibatalkan.`
        );
      } else if (result.canceledCount > 0) {
        onToast('info', 'Unggahan folder dibatalkan.');
      } else {
        onToast('error', 'Semua file gagal diunggah. Periksa koneksi atau Firebase Storage Rules.');
      }
    } catch (err) {
      setStage('done');
      const msg = err instanceof Error ? err.message : 'Terjadi kendala saat menyimpan metadata unggahan.';
      setLocalError(msg);
      onToast('error', msg);
    } finally {
      controllerRef.current = null;
    }
  };

  const handleStartUpload = () => {
    if (!prepared || prepared.validFiles.length === 0) {
      setLocalError('Tidak ada file valid yang bisa diunggah.');
      return;
    }
    void runBatchUpload(prepared.validFiles, false);
  };

  const handleCancelUpload = () => {
    controllerRef.current?.cancel();
  };

  const handleRetryFailed = () => {
    if (!prepared) return;
    const retryItems = prepared.validFiles.filter((item) => {
      const st = itemStates[item.clientId]?.status;
      return st === 'error' || st === 'canceled';
    });
    if (retryItems.length === 0) return;
    void runBatchUpload(retryItems, true);
  };

  // Compute aggregate upload metrics
  const allProgressItems = Object.values(itemStates);
  const totalBytesAll = allProgressItems.reduce((sum, i) => sum + i.fileSize, 0);
  const transferredBytesAll = allProgressItems.reduce(
    (sum, i) => sum + (i.status === 'success' ? i.fileSize : i.bytesTransferred),
    0
  );
  const overallPercent =
    totalBytesAll > 0 ? Math.min(100, Math.round((transferredBytesAll / totalBytesAll) * 100)) : 0;

  const successCount = allProgressItems.filter((i) => i.status === 'success').length;
  const failedCount = allProgressItems.filter((i) => i.status === 'error').length;
  const canceledCount = allProgressItems.filter((i) => i.status === 'canceled').length;
  const retryableCount = failedCount + canceledCount;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 backdrop-blur-xs sm:p-4"
      onClick={() => !isUploading && onClose()}
    >
      <div
        className="w-full sm:max-w-2xl max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-100 text-teal-700">
              <FolderUp className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-800 truncate">
                Upload Folder Desain Bordir
              </h3>
              <p className="text-xs text-slate-500 truncate">
                {order.noSpk} · {order.namaSpk}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isUploading}
            onClick={onClose}
            aria-label="Tutup modal upload"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 cursor-pointer disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Hidden file inputs */}
        <input
          ref={folderInputRef}
          type="file"
          multiple
          onChange={handleFolderPicked}
          className="hidden"
        />
        <input
          ref={multiFileInputRef}
          type="file"
          multiple
          onChange={handleMultiFilesPicked}
          className="hidden"
        />

        {/* Scrollable Content */}
        <div className="overflow-y-auto px-6 py-5 space-y-4 flex-1">
          {/* Mobile / unsupported browser notice */}
          {!folderSupport.supported && stage === 'select' && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900">
              <Info className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
              <div>
                <p className="font-bold">Pemilihan folder penuh disarankan lewat komputer / laptop</p>
                <p className="mt-0.5 text-amber-800">
                  Browser HP umumnya tidak mendukung pemilihan satu folder beserta subfolder sekaligus.
                  Anda tetap bisa memakai tombol <strong>Pilih Banyak File</strong> di bawah sebagai cadangan.
                </p>
              </div>
            </div>
          )}

          {localError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
              <span>{localError}</span>
            </div>
          )}

          {/* STAGE 1: SELECT FOLDER / DRAG & DROP */}
          {stage === 'select' && (
            <div className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDragging(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDragging(false);
                }}
                onDrop={(e) => void handleDrop(e)}
                className={`rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
                  isDragging
                    ? 'border-indigo-500 bg-indigo-50'
                    : 'border-indigo-200 bg-indigo-50/35 hover:bg-indigo-50/60'
                }`}
              >
                {readingEntries ? (
                  <div className="py-6 flex flex-col items-center gap-2 text-indigo-700">
                    <Loader2 className="h-7 w-7 animate-spin" />
                    <p className="text-sm font-semibold">Membaca struktur folder...</p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white border border-indigo-100 text-indigo-500 shadow-2xs">
                      <FolderUp className="h-6 w-6" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-slate-800">
                        Tarik & Lepas Folder atau Banyak File ke Sini
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Struktur subfolder otomatis dipertahankan · Maks {MAX_FILES_PER_FOLDER_UPLOAD} file · Maks 10 MB per file
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => folderInputRef.current?.click()}
                        className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-600 transition-colors cursor-pointer"
                      >
                        <FolderUp className="h-4 w-4" />
                        Pilih Folder
                      </button>
                      <button
                        type="button"
                        onClick={() => multiFileInputRef.current?.click()}
                        className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        <Upload className="h-4 w-4 text-indigo-500" />
                        Pilih Banyak File
                      </button>
                    </div>

                    <p className="text-[11px] text-slate-400">
                      File sistem (.DS_Store, Thumbs.db) otomatis diabaikan · File berbahaya (.exe, .bat, .js, .sh) ditolak.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STAGE 2: PRE-UPLOAD REVIEW & SUMMARY */}
          {stage === 'review' && prepared && (
            <div className="space-y-4">
              {/* Summary Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div className="rounded-xl border border-slate-200 bg-[#FAF9F6] p-3">
                  <p className="text-[11px] font-medium text-slate-500">File Siap Upload</p>
                  <p className="mt-0.5 text-lg font-bold text-slate-800 tabular-nums">
                    {prepared.validFiles.length} file
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-[#FAF9F6] p-3">
                  <p className="text-[11px] font-medium text-slate-500">Total Ukuran</p>
                  <p className="mt-0.5 text-lg font-bold text-indigo-700 tabular-nums">
                    {formatFileSize(prepared.totalSize)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-[#FAF9F6] p-3 col-span-2 sm:col-span-1">
                  <p className="text-[11px] font-medium text-slate-500">Ditolak / Diabaikan</p>
                  <p className="mt-0.5 text-sm font-bold text-slate-700 tabular-nums">
                    <span className={prepared.rejectedFiles.length > 0 ? 'text-rose-600' : ''}>
                      {prepared.rejectedFiles.length} ditolak
                    </span>
                    {' · '}
                    <span className="text-slate-500 font-medium">
                      {prepared.ignoredSystemFiles.length} sistem
                    </span>
                  </p>
                </div>
              </div>

              {/* Rejected Files Warning */}
              {prepared.rejectedFiles.length > 0 && (
                <div className="rounded-xl border border-rose-200 bg-rose-50/80 p-3 space-y-1.5">
                  <p className="text-xs font-bold text-rose-800 flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    {prepared.rejectedFiles.length} File Ditolak (Tidak Akan Diunggah)
                  </p>
                  <ul className="max-h-28 overflow-y-auto space-y-1 text-xs text-rose-800">
                    {prepared.rejectedFiles.map((rej, idx) => (
                      <li key={`${rej.relativePath}-${idx}`} className="flex justify-between gap-2">
                        <span className="font-mono truncate">{rej.relativePath}</span>
                        <span className="shrink-0 font-semibold">{rej.reason}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Folder Name & Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="folder-name-input" className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Folder Penyimpanan
                  </label>
                  <input
                    id="folder-name-input"
                    type="text"
                    maxLength={100}
                    value={folderName}
                    onChange={(e) => setFolderName(e.target.value)}
                    placeholder="ModelA"
                    className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-[#FAF9F6] px-3 text-sm font-medium text-slate-800 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
                  />
                </div>
                <div>
                  <label htmlFor="folder-notes-input" className="block text-xs font-semibold text-slate-700 mb-1">
                    Catatan Versi (Opsional)
                  </label>
                  <input
                    id="folder-notes-input"
                    type="text"
                    maxLength={250}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Misal: Revisi kerapatan jahitan lengan"
                    className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-[#FAF9F6] px-3 text-sm text-slate-800 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
                  />
                </div>
              </div>

              {/* Existing Files Mode Choice (Replace vs New Version) */}
              {existingFiles.length > 0 && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 space-y-2">
                  <p className="text-xs font-bold text-indigo-900">
                    SPK ini sudah memiliki {existingFiles.length} file desain. Pilih cara unggah:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setUploadMode('new_version')}
                      className={`min-h-[48px] rounded-xl border px-3 py-2 text-left transition-all cursor-pointer ${
                        uploadMode === 'new_version'
                          ? 'border-indigo-500 bg-white text-indigo-900 ring-2 ring-indigo-200'
                          : 'border-slate-200 bg-white/70 text-slate-600 hover:bg-white'
                      }`}
                    >
                      <p className="text-xs font-bold">Tambahkan sebagai versi baru (v{nextVersion})</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        File lama tetap tersimpan bersama versi baru.
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setUploadMode('replace')}
                      className={`min-h-[48px] rounded-xl border px-3 py-2 text-left transition-all cursor-pointer ${
                        uploadMode === 'replace'
                          ? 'border-rose-400 bg-white text-rose-900 ring-2 ring-rose-200'
                          : 'border-slate-200 bg-white/70 text-slate-600 hover:bg-white'
                      }`}
                    >
                      <p className="text-xs font-bold">Ganti semua</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Hapus seluruh file lama SPK ini dan ganti dengan folder baru.
                      </p>
                    </button>
                  </div>
                </div>
              )}

              {/* File Preview List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700">
                    Daftar File ({prepared.validFiles.length})
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => folderInputRef.current?.click()}
                      className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 cursor-pointer"
                    >
                      Ganti Folder
                    </button>
                    <span className="text-slate-300">·</span>
                    <button
                      type="button"
                      onClick={() => multiFileInputRef.current?.click()}
                      className="text-xs font-semibold text-slate-600 hover:text-slate-800 cursor-pointer"
                    >
                      Pilih File Lain
                    </button>
                  </div>
                </div>

                {prepared.validFiles.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-[#FAF9F6] px-4 py-6 text-center text-xs text-slate-500">
                    Tidak ada file valid tersisa untuk diunggah. Pilih folder atau file lain.
                  </div>
                ) : (
                  <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white">
                    {prepared.validFiles.map((item) => (
                      <div
                        key={item.clientId}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-[#FAF9F6]"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <FileIcon className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          <span className="font-mono text-slate-700 truncate" title={item.relativePath}>
                            {item.relativePath}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-slate-500 tabular-nums">
                            {formatFileSize(item.fileSize)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemovePreparedFile(item.clientId)}
                            aria-label={`Hapus ${item.fileName} dari daftar`}
                            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STAGE 3 & 4: UPLOADING PROGRESS + FINAL RESULT */}
          {(stage === 'uploading' || stage === 'done') && (
            <div className="space-y-4">
              {/* Total Progress Box */}
              <div className="rounded-xl border border-slate-200 bg-[#FAF9F6] p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-800 flex items-center gap-2">
                    {stage === 'uploading' ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
                        Mengunggah folder “{folderName || prepared?.detectedFolderName}”...
                      </>
                    ) : failedCount === 0 && canceledCount === 0 ? (
                      <>
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        Unggahan Selesai ({successCount} file berhasil)
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="h-4 w-4 text-amber-600" />
                        Hasil Unggahan: {successCount} berhasil · {failedCount} gagal
                        {canceledCount > 0 ? ` · ${canceledCount} dibatalkan` : ''}
                      </>
                    )}
                  </span>
                  <span className="font-mono font-bold text-slate-700 tabular-nums">
                    {overallPercent}%
                  </span>
                </div>

                <div className="h-3 w-full overflow-hidden rounded-full bg-slate-200/80">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-all duration-200"
                    style={{ width: `${overallPercent}%` }}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
                  <span>
                    {formatFileSize(transferredBytesAll)} / {formatFileSize(totalBytesAll)}
                  </span>
                  <span>
                    {successCount} dari {allProgressItems.length} file selesai
                  </span>
                </div>
              </div>

              {/* Per-File Progress List */}
              <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white">
                {allProgressItems.map((item) => (
                  <div key={item.clientId} className="px-3.5 py-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono text-slate-700 truncate" title={item.relativePath}>
                        {item.relativePath}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {item.status === 'success' && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                            <CheckCircle2 className="h-3 w-3" />
                            Berhasil
                          </span>
                        )}
                        {item.status === 'uploading' && (
                          <span className="font-mono text-[11px] font-bold text-indigo-700 tabular-nums">
                            {item.progress}%
                          </span>
                        )}
                        {item.status === 'queued' && (
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                            Menunggu
                          </span>
                        )}
                        {item.status === 'error' && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-800">
                            <XCircle className="h-3 w-3" />
                            Gagal
                          </span>
                        )}
                        {item.status === 'canceled' && (
                          <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                            Dibatalkan
                          </span>
                        )}
                      </div>
                    </div>

                    {item.status === 'uploading' && (
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-indigo-500 transition-all duration-150"
                          style={{ width: `${item.progress}%` }}
                        />
                      </div>
                    )}

                    {item.errorMessage && (item.status === 'error' || item.status === 'canceled') && (
                      <p className="text-[11px] text-rose-700">{item.errorMessage}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 px-6 py-4 pb-safe">
          {stage === 'select' && (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Tutup
            </button>
          )}

          {stage === 'review' && (
            <>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!prepared || prepared.validFiles.length === 0}
                onClick={handleStartUpload}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-600 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Upload className="h-4 w-4" />
                Mulai Upload ({prepared?.validFiles.length ?? 0} file)
              </button>
            </>
          )}

          {stage === 'uploading' && (
            <button
              type="button"
              onClick={handleCancelUpload}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer"
            >
              <XCircle className="h-4 w-4" />
              Batalkan Upload
            </button>
          )}

          {stage === 'done' && (
            <>
              {retryableCount > 0 && (
                <button
                  type="button"
                  onClick={handleRetryFailed}
                  className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-100 transition-colors cursor-pointer"
                >
                  <RefreshCw className="h-4 w-4" />
                  Ulangi File Gagal ({retryableCount})
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-600 transition-colors cursor-pointer"
              >
                Selesai
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
