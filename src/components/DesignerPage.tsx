import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Clock,
  Download,
  ExternalLink,
  File as FileIcon,
  FileCheck2,
  FileCode2,
  Flame,
  Folder,
  FolderOpen,
  FolderUp,
  History,
  Image as ImageIcon,
  Info,
  Link2,
  Loader2,
  LogOut,
  Palette,
  PenTool,
  Ruler,
  Scissors,
  Search,
  Trash2,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  ALL_BRANCHES,
  BRANCH_STYLES,
  BranchName,
  EmbroideryFile,
  RoleSession,
  WorkOrder,
} from '../types/embroidery';
import {
  formatIndonesianDate,
  getDeadlineStatus,
  sortArchivedOrders,
  sortWorkOrdersByUrgency,
  updateWorkOrderDriveLink,
  validateGoogleDriveUrl,
} from '../lib/workOrderService';
import {
  deleteEmbroideryFile,
  deleteEmbroideryFolder,
  detectFolderPickerSupport,
  extractFilesFromDataTransfer,
  extractFilesFromFileList,
  formatFileSize,
  groupFilesByFolder,
  RawPickedFile,
  subscribeEmbroideryFiles,
} from '../lib/embroideryFileService';
import { PWAInstallButton } from './PWAInstallButton';
import { ConfirmModal } from './ConfirmModal';
import { FolderUploadModal } from './FolderUploadModal';

interface DesignerPageProps {
  session: RoleSession;
  orders: WorkOrder[];
  loading: boolean;
  syncError: string | null;
  onLogout: () => void;
  onOpenActivityLog: (order: WorkOrder) => void;
  onOpenDesignPreview: (order: WorkOrder) => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

type StatusFilter = 'ALL' | 'active' | 'completed' | 'hold';
type FileFilter = 'ALL' | 'has_file' | 'no_file';

function formatUploadedTime(file: EmbroideryFile): string {
  if (!file.uploadedAt) return 'Baru saja';
  return file.uploadedAt.toDate().toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function hasDesignAssets(order: WorkOrder): boolean {
  return (order.embroideryFileCount ?? 0) > 0 || Boolean(order.driveFolderUrl?.trim());
}

export const DesignerPage: React.FC<DesignerPageProps> = ({
  session,
  orders,
  loading,
  syncError,
  onLogout,
  onOpenActivityLog,
  onOpenDesignPreview,
  onToast,
}) => {
  const [branchFilter, setBranchFilter] = useState<BranchName | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [fileFilter, setFileFilter] = useState<FileFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Folder Upload Modal state
  const [uploadState, setUploadState] = useState<{
    order: WorkOrder;
    existingFiles: EmbroideryFile[];
    initialRawFiles: RawPickedFile[] | null;
  } | null>(null);

  // Delete single file OR entire folder confirmation state
  const [deleteFileTarget, setDeleteFileTarget] = useState<{
    order: WorkOrder;
    file: EmbroideryFile;
    remainingCount: number;
  } | null>(null);
  const [deleteFolderTarget, setDeleteFolderTarget] = useState<{
    order: WorkOrder;
    folderName: string;
    folderFiles: EmbroideryFile[];
    remainingCount: number;
  } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const summary = useMemo(() => {
    const activeOrders = orders.filter((o) => o.status === 'active');
    const withFiles = orders.filter((o) => hasDesignAssets(o)).length;
    const withoutFilesActive = activeOrders.filter((o) => !hasDesignAssets(o)).length;
    const holdCount = activeOrders.filter((o) => o.isHold).length;
    return {
      total: orders.length,
      withFiles,
      withoutFilesActive,
      holdCount,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const matched = orders.filter((order) => {
      if (branchFilter !== 'ALL' && order.branch !== branchFilter) return false;

      if (statusFilter === 'active' && order.status !== 'active') return false;
      if (statusFilter === 'completed' && order.status !== 'completed') return false;
      if (statusFilter === 'hold' && !(order.status === 'active' && order.isHold)) return false;

      const available = hasDesignAssets(order);
      if (fileFilter === 'has_file' && !available) return false;
      if (fileFilter === 'no_file' && available) return false;

      if (q) {
        const haystack = [
          order.noSpk,
          order.namaSpk,
          order.branch,
          order.jenisBordir,
          order.kodeBenang,
          order.jarakBordir,
          ...order.points.map((pt) => pt.name),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    const activePart = sortWorkOrdersByUrgency(matched.filter((o) => o.status === 'active'));
    const archivedPart = sortArchivedOrders(matched.filter((o) => o.status === 'completed'));
    return [...activePart, ...archivedPart];
  }, [orders, branchFilter, statusFilter, fileFilter, searchQuery]);

  const handleConfirmDeleteFile = async () => {
    if (!deleteFileTarget) return;
    setIsDeleting(true);
    try {
      await deleteEmbroideryFile({
        order: deleteFileTarget.order,
        fileDoc: deleteFileTarget.file,
        remainingCount: deleteFileTarget.remainingCount,
      });
      onToast('info', `File "${deleteFileTarget.file.fileName}" berhasil dihapus.`);
      setDeleteFileTarget(null);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menghapus file desain.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleConfirmDeleteFolder = async () => {
    if (!deleteFolderTarget) return;
    setIsDeleting(true);
    try {
      await deleteEmbroideryFolder({
        order: deleteFolderTarget.order,
        folderName: deleteFolderTarget.folderName,
        folderFiles: deleteFolderTarget.folderFiles,
        remainingCount: deleteFolderTarget.remainingCount,
      });
      onToast(
        'info',
        `Folder "${deleteFolderTarget.folderName}" (${deleteFolderTarget.folderFiles.length} file) berhasil dihapus.`
      );
      setDeleteFolderTarget(null);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menghapus folder desain.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#FAF9F6] text-slate-800 flex flex-col">
      {/* Compact Sticky Top Navigation Bar */}
      <header className="sticky top-0 z-30 h-16 bg-white/90 backdrop-blur-md border-b border-slate-200/80">
        <div className="mx-auto h-full max-w-7xl px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/icon.svg"
              alt="Logo BordirTrack"
              className="h-9 w-9 shrink-0 rounded-xl shadow-2xs"
            />
            <span className="text-base sm:text-lg font-bold tracking-tight text-slate-800 whitespace-nowrap shrink-0">
              BordirTrack
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-xl bg-teal-100 px-3 py-1 text-xs font-bold text-teal-800 whitespace-nowrap">
              <PenTool className="h-3.5 w-3.5" />
              {session.label}
            </span>
            <PWAInstallButton variant="header" />
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="h-4 w-4 text-slate-500" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 py-6 space-y-6">
        <div className="sm:hidden">
          <PWAInstallButton variant="banner" />
        </div>

        {syncError && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-900 flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 shrink-0 text-rose-600 mt-0.5" />
            <div className="min-w-0">
              <p className="font-bold">Kendala Koneksi Firestore</p>
              <p className="mt-0.5 text-xs text-rose-800 break-words">{syncError}</p>
            </div>
          </div>
        )}

        {/* Workspace Header + Summary Metrics */}
        <section className="rounded-2xl bg-white border border-slate-200/90 p-5 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-teal-100 px-2.5 py-1 text-xs font-bold text-teal-800">
                <PenTool className="h-3.5 w-3.5" />
                Desainer Bordir
              </span>
              <span className="text-xs text-slate-500">
                Mode Baca SPK · Upload Folder & Link Google Drive
              </span>
            </div>
            <h1 className="mt-2 text-xl sm:text-2xl font-bold text-slate-800">
              Manajemen File & Folder Desain Bordir
            </h1>
            <p className="mt-0.5 text-xs sm:text-sm text-slate-500">
              Pantau posisi SPK lintas cabang, unggah satu folder desain sekaligus (termasuk subfolder), atau sematkan link folder Google Drive.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-5 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-100 shrink-0">
            <div>
              <p className="text-xs text-slate-500">Total SPK</p>
              <p className="mt-0.5 text-xl font-bold text-slate-800 tabular-nums">{summary.total}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Desain Tersedia</p>
              <p className="mt-0.5 text-xl font-bold text-emerald-600 tabular-nums">
                {summary.withFiles}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Aktif Belum Ada</p>
              <p className="mt-0.5 text-xl font-bold text-amber-600 tabular-nums">
                {summary.withoutFilesActive}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Kendala</p>
              <p
                className={`mt-0.5 text-xl font-bold tabular-nums ${
                  summary.holdCount > 0 ? 'text-rose-600' : 'text-slate-700'
                }`}
              >
                {summary.holdCount}
              </p>
            </div>
          </div>
        </section>

        {/* Search & Filter Toolbar */}
        <section className="rounded-2xl bg-white border border-slate-200/90 p-4 shadow-2xs space-y-3.5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* Branch Filters */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setBranchFilter('ALL')}
                className={`min-h-[40px] rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  branchFilter === 'ALL'
                    ? 'bg-indigo-500 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'
                }`}
              >
                Semua Cabang
              </button>
              {ALL_BRANCHES.map((b) => {
                const active = branchFilter === b;
                const st = BRANCH_STYLES[b];
                return (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setBranchFilter(b)}
                    className={`min-h-[40px] rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? `${st.badge} ring-2 ring-inset ring-current/25`
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'
                    }`}
                  >
                    {b}
                  </button>
                );
              })}
            </div>

            {/* Search Input */}
            <div className="relative flex-1 lg:max-w-sm">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari No. SPK, pesanan, titik bordir..."
                className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-[#FAF9F6] pl-10 pr-9 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Hapus pencarian"
                  className="absolute right-2 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-200/70 hover:text-slate-600 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {/* Secondary Filters: Status & File Availability */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'ALL', label: 'Semua Status' },
                  { id: 'active', label: 'Aktif' },
                  { id: 'hold', label: 'Kendala' },
                  { id: 'completed', label: 'Arsip' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStatusFilter(item.id)}
                  className={`min-h-[38px] rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    statusFilter === item.id
                      ? item.id === 'hold'
                        ? 'bg-rose-500 text-white'
                        : item.id === 'completed'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-800 text-white'
                      : 'bg-[#FAF9F6] border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'ALL', label: 'Semua File' },
                  { id: 'no_file', label: 'Belum Ada Desain' },
                  { id: 'has_file', label: 'Desain Tersedia' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFileFilter(item.id)}
                  className={`min-h-[38px] rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    fileFilter === item.id
                      ? 'bg-teal-600 text-white'
                      : 'bg-[#FAF9F6] border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* SPK Read-Only List + Folder Upload + Optional Drive Link */}
        {loading ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-64 rounded-2xl border border-slate-200/80 bg-white p-5 animate-pulse space-y-4"
              >
                <div className="h-5 w-1/3 rounded-lg bg-slate-100" />
                <div className="h-6 w-2/3 rounded-lg bg-slate-100" />
                <div className="h-24 rounded-xl bg-slate-100" />
              </div>
            ))}
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="rounded-2xl bg-white border border-slate-200/90 px-6 py-14 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 text-teal-600">
              <ClipboardList className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-base font-bold text-slate-800">
              Tidak ada SPK yang sesuai filter
            </h2>
            <p className="mt-1.5 text-sm text-slate-500 max-w-md mx-auto">
              Ubah kata kunci pencarian atau reset filter cabang dan status untuk melihat SPK lainnya.
            </p>
            {(searchQuery || branchFilter !== 'ALL' || statusFilter !== 'ALL' || fileFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setBranchFilter('ALL');
                  setStatusFilter('ALL');
                  setFileFilter('ALL');
                }}
                className="mt-5 min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Reset Filter
              </button>
            )}
          </div>
        ) : (
          <section aria-label="Daftar SPK Semua Cabang" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredOrders.map((order) => (
              <DesignerSpkCard
                key={order.id}
                order={order}
                onOpenFolderUpload={(o, currentFiles, rawFiles) =>
                  setUploadState({
                    order: o,
                    existingFiles: currentFiles,
                    initialRawFiles: rawFiles,
                  })
                }
                onRequestDeleteFile={(o, file, remainingCount) =>
                  setDeleteFileTarget({ order: o, file, remainingCount })
                }
                onRequestDeleteFolder={(o, folderName, folderFiles, remainingCount) =>
                  setDeleteFolderTarget({ order: o, folderName, folderFiles, remainingCount })
                }
                onOpenActivityLog={onOpenActivityLog}
                onOpenDesignPreview={onOpenDesignPreview}
                onToast={onToast}
              />
            ))}
          </section>
        )}
      </main>

      <footer className="mx-auto w-full max-w-7xl px-4 sm:px-6 py-6 text-center text-xs text-slate-400">
        BordirTrack · Workspace Desainer Bordir
      </footer>

      {/* Folder Upload Modal */}
      <FolderUploadModal
        order={uploadState?.order ?? null}
        existingFiles={uploadState?.existingFiles ?? []}
        initialRawFiles={uploadState?.initialRawFiles ?? null}
        onClose={() => setUploadState(null)}
        onToast={onToast}
      />

      {/* Delete Single File Confirmation Modal */}
      <ConfirmModal
        isOpen={!!deleteFileTarget}
        title="Hapus File Desain?"
        description={
          deleteFileTarget
            ? `File "${deleteFileTarget.file.relativePath || deleteFileTarget.file.fileName}" (v${deleteFileTarget.file.version}) pada SPK ${deleteFileTarget.order.noSpk} akan dihapus permanen dari Storage.`
            : ''
        }
        confirmLabel="Ya, Hapus File"
        isLoading={isDeleting}
        onConfirm={handleConfirmDeleteFile}
        onCancel={() => setDeleteFileTarget(null)}
      />

      {/* Delete Entire Folder Confirmation Modal */}
      <ConfirmModal
        isOpen={!!deleteFolderTarget}
        title="Hapus Seluruh Folder Desain?"
        description={
          deleteFolderTarget
            ? `Folder "${deleteFolderTarget.folderName}" berisi ${deleteFolderTarget.folderFiles.length} file pada SPK ${deleteFolderTarget.order.noSpk} akan dihapus permanen dari Storage dan Firestore.`
            : ''
        }
        confirmLabel="Ya, Hapus Folder"
        isLoading={isDeleting}
        onConfirm={handleConfirmDeleteFolder}
        onCancel={() => setDeleteFolderTarget(null)}
      />
    </div>
  );
};

interface DesignerSpkCardProps {
  order: WorkOrder;
  onOpenFolderUpload: (
    order: WorkOrder,
    currentFiles: EmbroideryFile[],
    initialRawFiles: RawPickedFile[] | null
  ) => void;
  onRequestDeleteFile: (order: WorkOrder, file: EmbroideryFile, remainingCount: number) => void;
  onRequestDeleteFolder: (
    order: WorkOrder,
    folderName: string,
    folderFiles: EmbroideryFile[],
    remainingCount: number
  ) => void;
  onOpenActivityLog: (order: WorkOrder) => void;
  onOpenDesignPreview: (order: WorkOrder) => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const DesignerSpkCard: React.FC<DesignerSpkCardProps> = ({
  order,
  onOpenFolderUpload,
  onRequestDeleteFile,
  onRequestDeleteFolder,
  onOpenActivityLog,
  onOpenDesignPreview,
  onToast,
}) => {
  const [files, setFiles] = useState<EmbroideryFile[]>([]);
  const [filesLoading, setFilesLoading] = useState(true);
  const [filesError, setFilesError] = useState('');
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [imgFailed, setImgFailed] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  // Optional Google Drive Link state
  const [driveInput, setDriveInput] = useState(order.driveFolderUrl ?? '');
  const [driveError, setDriveError] = useState('');
  const [savingDrive, setSavingDrive] = useState(false);

  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const multiInputRef = useRef<HTMLInputElement | null>(null);
  const folderSupport = useMemo(() => detectFolderPickerSupport(), []);

  useEffect(() => {
    if (folderInputRef.current) {
      folderInputRef.current.setAttribute('webkitdirectory', '');
      folderInputRef.current.setAttribute('directory', '');
    }
  }, []);

  useEffect(() => {
    setDriveInput(order.driveFolderUrl ?? '');
    setDriveError('');
  }, [order.driveFolderUrl]);

  useEffect(() => {
    setFilesLoading(true);
    setFilesError('');
    const unsub = subscribeEmbroideryFiles(
      order.id,
      (items) => {
        setFiles(items);
        setFilesLoading(false);
      },
      (err) => {
        setFilesError(err.message);
        setFilesLoading(false);
      }
    );
    return () => unsub();
  }, [order.id]);

  const folderGroups = useMemo(() => groupFilesByFolder(files), [files]);

  const branchStyle = BRANCH_STYLES[order.branch];
  const isCompleted = order.status === 'completed';
  const deadlineStatus = isCompleted ? 'normal' : getDeadlineStatus(order.deadline);
  const savedDriveUrl = (order.driveFolderUrl ?? '').trim();
  const hasAnyDesign = files.length > 0 || Boolean(savedDriveUrl);

  const toggleFolderExpand = (folderName: string) => {
    setExpandedFolders((prev) => ({ ...prev, [folderName]: !prev[folderName] }));
  };

  const handleCardDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);
    try {
      const raw = await extractFilesFromDataTransfer(e.dataTransfer);
      if (raw.length === 0) {
        onToast('error', 'Tidak ada file ditemukan dalam folder yang di-drop.');
        return;
      }
      onOpenFolderUpload(order, files, raw);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal membaca folder.');
    }
  };

  const handleDirectFolderPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files;
    if (!picked || picked.length === 0) return;
    const raw = extractFilesFromFileList(picked);
    e.target.value = '';
    onOpenFolderUpload(order, files, raw);
  };

  const handleSaveDriveLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setDriveError('');
    const check = validateGoogleDriveUrl(driveInput);
    if (!check.valid) {
      setDriveError(check.error);
      return;
    }
    setSavingDrive(true);
    try {
      const saved = await updateWorkOrderDriveLink(order, driveInput, 'Desainer Bordir');
      onToast(
        'success',
        saved
          ? `Link Google Drive untuk SPK ${order.noSpk} berhasil disimpan.`
          : `Link Google Drive untuk SPK ${order.noSpk} dihapus.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan link Google Drive.';
      setDriveError(msg);
      onToast('error', msg);
    } finally {
      setSavingDrive(false);
    }
  };

  const handleClearDriveLink = async () => {
    setDriveError('');
    setSavingDrive(true);
    try {
      await updateWorkOrderDriveLink(order, '', 'Desainer Bordir');
      setDriveInput('');
      onToast('info', `Link Google Drive SPK ${order.noSpk} berhasil dihapus.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghapus link Google Drive.';
      setDriveError(msg);
      onToast('error', msg);
    } finally {
      setSavingDrive(false);
    }
  };

  return (
    <article
      className={`rounded-2xl border p-5 shadow-2xs flex flex-col justify-between gap-4 ${
        order.isHold ? 'bg-rose-50/75 border-rose-300' : 'bg-white border-slate-200/90'
      }`}
    >
      <div className="space-y-3">
        {/* Top Row: No. SPK, Order Name, Design Thumb */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-mono font-semibold text-slate-700 tabular-nums">
                {order.noSpk}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums font-semibold text-slate-700">
                {order.targetQty.toLocaleString('id-ID')} pcs
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">Progress {order.progressPercent}%</span>
            </div>
            <h3 className="mt-1 text-base sm:text-lg font-bold text-slate-800 leading-snug">
              {order.namaSpk}
            </h3>
          </div>

          {order.designImage && !imgFailed ? (
            <button
              type="button"
              onClick={() => onOpenDesignPreview(order)}
              className="group relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-white cursor-pointer"
              title="Perbesar referensi desain"
            >
              <img
                src={order.designImage}
                alt={`Desain ${order.namaSpk}`}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
              />
              <span className="absolute inset-0 flex items-center justify-center bg-slate-900/0 group-hover:bg-slate-900/35 transition-colors">
                <ZoomIn className="h-4 w-4 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
              </span>
            </button>
          ) : (
            <div className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-xl border border-slate-200/80 bg-[#FAF9F6] text-slate-400">
              <ImageIcon className="h-5 w-5" />
              <span className="mt-0.5 text-[10px] font-medium">Desain</span>
            </div>
          )}
        </div>

        {/* Branch Position + Status Badges */}
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center rounded-xl px-2.5 py-1 text-xs font-bold ${branchStyle.badge}`}>
            Posisi: {order.branch}
          </span>

          {isCompleted ? (
            <span className="inline-flex items-center gap-1 rounded-xl bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800">
              <Archive className="h-3.5 w-3.5" />
              Arsip (Selesai 100%)
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-xl bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700">
              Aktif
            </span>
          )}

          {order.priority === 'Urgent' && !isCompleted && (
            <span className="inline-flex items-center gap-1 rounded-xl bg-rose-100 px-2.5 py-1 text-xs font-bold text-rose-800">
              <Flame className="h-3.5 w-3.5" />
              Urgent
            </span>
          )}

          {order.isHold && (
            <span className="inline-flex items-center gap-1 rounded-xl bg-rose-200/90 px-2.5 py-1 text-xs font-bold text-rose-900">
              <AlertTriangle className="h-3.5 w-3.5" />
              Kendala: {order.holdReason || 'Hold'}
            </span>
          )}

          {hasAnyDesign ? (
            <span className="inline-flex items-center gap-1 rounded-xl bg-teal-100 px-2.5 py-1 text-xs font-bold text-teal-800">
              <FileCheck2 className="h-3.5 w-3.5" />
              File bordir tersedia
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-xl bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800">
              <FileCode2 className="h-3.5 w-3.5" />
              Belum ada file bordir
            </span>
          )}
        </div>

        {/* Read-only SPK Specification Details */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 pt-2 border-t border-slate-100 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <Calendar className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span>
              Deadline:{' '}
              <strong
                className={`tabular-nums ${
                  deadlineStatus === 'overdue'
                    ? 'text-rose-700'
                    : deadlineStatus === 'soon'
                      ? 'text-amber-700'
                      : 'text-slate-800'
                }`}
              >
                {formatIndonesianDate(order.deadline)}
                {deadlineStatus === 'overdue' && ' (Lewat)'}
              </strong>
            </span>
          </div>
          <div className="flex items-center gap-2 min-w-0">
            <Scissors className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span className="truncate" title={order.jenisBordir}>
              Jenis: <strong className="text-slate-800">{order.jenisBordir}</strong>
            </span>
          </div>
          {order.jarakBordir && (
            <div className="flex items-start gap-2 sm:col-span-2">
              <Ruler className="h-3.5 w-3.5 shrink-0 text-slate-400 mt-0.5" />
              <span>
                Jarak: <span className="text-slate-700">{order.jarakBordir}</span>
              </span>
            </div>
          )}
          {order.kodeBenang && (
            <div className="flex items-start gap-2 sm:col-span-2">
              <Palette className="h-3.5 w-3.5 shrink-0 text-slate-400 mt-0.5" />
              <span>
                Benang: <span className="text-slate-700 font-medium">{order.kodeBenang}</span>
              </span>
            </div>
          )}
          {order.points.length > 0 && (
            <div className="sm:col-span-2 text-slate-500">
              Titik bordir:{' '}
              <span className="font-medium text-slate-700">
                {order.points.map((pt) => `${pt.name} (${pt.doneQty}/${pt.targetQty})`).join(', ')}
              </span>
            </div>
          )}
        </div>

        {/* AREA 1: FILE DESAIN BORDIR (UPLOAD FOLDER + DRAG & DROP) */}
        <div className="rounded-xl border border-slate-200/80 bg-[#FAF9F6] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <FolderOpen className="h-4 w-4 text-teal-600" />
              File Desain Bordir ({files.length} file)
            </span>

            <input
              ref={folderInputRef}
              type="file"
              multiple
              onChange={handleDirectFolderPick}
              className="hidden"
            />
            <input
              ref={multiInputRef}
              type="file"
              multiple
              onChange={handleDirectFolderPick}
              className="hidden"
            />

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  folderSupport.supported
                    ? folderInputRef.current?.click()
                    : onOpenFolderUpload(order, files, null)
                }
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-600 active:scale-[0.99] transition-all cursor-pointer whitespace-nowrap"
              >
                <FolderUp className="h-3.5 w-3.5" />
                Pilih Folder
              </button>
              <button
                type="button"
                onClick={() => multiInputRef.current?.click()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
                title="Unggah banyak file sekaligus"
              >
                <Upload className="h-3.5 w-3.5 text-indigo-500" />
                Banyak File
              </button>
            </div>
          </div>

          {!folderSupport.supported && (
            <p className="flex items-start gap-1.5 text-[11px] text-amber-800 bg-amber-50 border border-amber-200/80 rounded-lg px-2.5 py-1.5">
              <Info className="h-3.5 w-3.5 shrink-0 text-amber-600 mt-0.5" />
              <span>
                Pilih Folder disarankan lewat komputer/laptop. Di HP, gunakan tombol{' '}
                <strong>Banyak File</strong> sebagai cadangan.
              </span>
            </p>
          )}

          {/* Drag-and-Drop Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDraggingOver(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDraggingOver(false);
            }}
            onDrop={(e) => void handleCardDrop(e)}
            onClick={() => onOpenFolderUpload(order, files, null)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onOpenFolderUpload(order, files, null);
              }
            }}
            className={`rounded-xl border-2 border-dashed px-3 py-3 text-center transition-colors cursor-pointer ${
              isDraggingOver
                ? 'border-indigo-500 bg-indigo-50 text-indigo-800'
                : 'border-indigo-200/90 bg-white/80 text-slate-500 hover:border-indigo-300 hover:bg-indigo-50/40'
            }`}
          >
            <p className="text-xs font-semibold text-slate-700">
              {isDraggingOver
                ? 'Lepas folder atau file di sini...'
                : 'Tarik & lepas satu folder atau banyak file ke sini'}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Subfolder tetap terjaga · Maks 200 file & 10 MB/file
            </p>
          </div>

          {/* Uploaded Folders Tree */}
          {filesLoading ? (
            <div className="flex items-center gap-2 text-xs text-slate-500 py-1">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
              Memuat file desain...
            </div>
          ) : filesError ? (
            <p className="text-xs text-rose-700">Gagal memuat daftar file desain.</p>
          ) : folderGroups.length === 0 ? (
            <p className="text-xs text-slate-500">
              Belum ada folder/file desain diunggah ke Storage untuk SPK ini.
            </p>
          ) : (
            <div className="space-y-2">
              {folderGroups.map((group) => {
                const isExpanded = expandedFolders[group.folderName] ?? folderGroups.length === 1;
                return (
                  <div
                    key={group.folderName}
                    className="rounded-xl border border-teal-200/80 bg-white overflow-hidden"
                  >
                    <div className="flex items-center justify-between gap-2 px-3 py-2.5 bg-teal-50/40">
                      <button
                        type="button"
                        onClick={() => toggleFolderExpand(group.folderName)}
                        className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4 shrink-0 text-teal-700" />
                        ) : (
                          <ChevronRight className="h-4 w-4 shrink-0 text-teal-700" />
                        )}
                        <Folder className="h-4 w-4 shrink-0 text-teal-600" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-bold text-slate-800 truncate">
                              {group.folderName}
                            </span>
                            <span className="rounded-md bg-teal-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-teal-800">
                              v{group.latestVersion}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            {group.files.length} file · {formatFileSize(group.totalSize)}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onRequestDeleteFolder(
                            order,
                            group.folderName,
                            group.files,
                            files.length - group.files.length
                          )
                        }
                        title={`Hapus seluruh folder ${group.folderName}`}
                        aria-label={`Hapus folder ${group.folderName}`}
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="divide-y divide-slate-100 px-3 py-2 space-y-2">
                        {group.subfolders.map((sub) => (
                          <div key={sub.subfolderPath || '__root'} className="pt-1 first:pt-0 space-y-1.5">
                            {sub.subfolderPath && (
                              <p className="text-[11px] font-mono font-semibold text-indigo-700 flex items-center gap-1">
                                <FolderOpen className="h-3 w-3 shrink-0" />
                                {sub.subfolderPath}/
                              </p>
                            )}
                            <div className="space-y-1">
                              {sub.files.map((file) => (
                                <div
                                  key={file.id}
                                  className="flex items-center justify-between gap-2 rounded-lg bg-[#FAF9F6] px-2.5 py-1.5"
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 text-xs">
                                      <FileIcon className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                      <span
                                        className="font-semibold text-slate-700 truncate"
                                        title={file.relativePath}
                                      >
                                        {file.fileName}
                                      </span>
                                      <span className="font-mono text-[10px] text-slate-400">
                                        v{file.version}
                                      </span>
                                    </div>
                                    <p className="text-[10px] text-slate-500 flex items-center gap-1.5 tabular-nums pl-5">
                                      <span>{formatFileSize(file.fileSize)}</span>
                                      <span>·</span>
                                      <Clock className="h-2.5 w-2.5 shrink-0" />
                                      <span>{formatUploadedTime(file)}</span>
                                    </p>
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    <a
                                      href={file.downloadUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      download={file.fileName}
                                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                    >
                                      <Download className="h-3 w-3 text-indigo-500" />
                                      Unduh
                                    </a>
                                    {file.uploadedBy === 'Desainer Bordir' && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onRequestDeleteFile(order, file, files.length - 1)
                                        }
                                        aria-label={`Hapus ${file.fileName}`}
                                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* AREA 2: LINK FOLDER GOOGLE DRIVE (OPSIONAL) */}
        <form
          onSubmit={handleSaveDriveLink}
          className="rounded-xl border border-slate-200/80 bg-[#FAF9F6] p-3.5 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={`drive-link-${order.id}`}
              className="text-xs font-bold text-slate-700 flex items-center gap-1.5"
            >
              <Link2 className="h-3.5 w-3.5 text-sky-600" />
              Link Folder Google Drive (Opsional)
            </label>
            {savedDriveUrl && (
              <a
                href={savedDriveUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 hover:text-sky-800"
              >
                Buka Folder
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id={`drive-link-${order.id}`}
              type="url"
              value={driveInput}
              disabled={savingDrive}
              onChange={(e) => {
                setDriveInput(e.target.value);
                if (driveError) setDriveError('');
              }}
              placeholder="https://drive.google.com/drive/folders/..."
              className="flex-1 min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="submit"
                disabled={savingDrive || driveInput.trim() === savedDriveUrl}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
              >
                {savingDrive ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                Simpan Link
              </button>
              {savedDriveUrl && (
                <button
                  type="button"
                  disabled={savingDrive}
                  onClick={() => void handleClearDriveLink()}
                  aria-label="Hapus link Google Drive"
                  title="Hapus link Google Drive"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer disabled:opacity-45"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {driveError && (
            <p className="text-[11px] font-medium text-rose-700">{driveError}</p>
          )}

          <p className="text-[11px] text-slate-500">
            Pastikan folder dibagikan ke tim cabang (akses &lsquo;Siapa saja yang memiliki link&rsquo;).
          </p>
        </form>
      </div>

      {/* Footer Actions (Read-only Activity Log) */}
      <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
        <button
          type="button"
          onClick={() => onOpenActivityLog(order)}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <History className="h-3.5 w-3.5 text-indigo-500" />
          Riwayat Aktivitas
        </button>

        <span className="text-[11px] font-medium text-slate-400">
          Status DST: <strong className="text-slate-600">{order.dstStatus}</strong>
        </span>
      </div>
    </article>
  );
};
