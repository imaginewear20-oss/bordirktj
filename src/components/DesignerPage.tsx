import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  Download,
  FileCheck2,
  FileCode2,
  FileUp,
  Flame,
  History,
  Image as ImageIcon,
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
  ALLOWED_EMBROIDERY_FILE_EXTENSIONS,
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
} from '../lib/workOrderService';
import {
  deleteEmbroideryFile,
  formatFileSize,
  subscribeEmbroideryFiles,
  uploadEmbroideryFile,
  validateEmbroideryFile,
} from '../lib/embroideryFileService';
import { PWAInstallButton } from './PWAInstallButton';
import { ConfirmModal } from './ConfirmModal';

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

  // Upload Modal state
  const [uploadTargetOrder, setUploadTargetOrder] = useState<WorkOrder | null>(null);
  const [uploadExistingFiles, setUploadExistingFiles] = useState<EmbroideryFile[]>([]);

  // Delete File Confirm Modal state
  const [deleteTarget, setDeleteTarget] = useState<{
    order: WorkOrder;
    file: EmbroideryFile;
    remainingCount: number;
  } | null>(null);
  const [isDeletingFile, setIsDeletingFile] = useState(false);

  const summary = useMemo(() => {
    const activeOrders = orders.filter((o) => o.status === 'active');
    const withFiles = orders.filter((o) => (o.embroideryFileCount ?? 0) > 0).length;
    const withoutFilesActive = activeOrders.filter((o) => (o.embroideryFileCount ?? 0) === 0).length;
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

      const fileCount = order.embroideryFileCount ?? 0;
      if (fileFilter === 'has_file' && fileCount === 0) return false;
      if (fileFilter === 'no_file' && fileCount > 0) return false;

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
    if (!deleteTarget) return;
    setIsDeletingFile(true);
    try {
      await deleteEmbroideryFile({
        order: deleteTarget.order,
        fileDoc: deleteTarget.file,
        remainingCount: deleteTarget.remainingCount,
      });
      onToast(
        'info',
        `File v${deleteTarget.file.version} (${deleteTarget.file.fileName}) berhasil dihapus.`
      );
      setDeleteTarget(null);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menghapus file bordir.');
    } finally {
      setIsDeletingFile(false);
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
              <span className="text-xs text-slate-500">Mode Baca SPK · Kelola File Bordir</span>
            </div>
            <h1 className="mt-2 text-xl sm:text-2xl font-bold text-slate-800">
              Manajemen File Desain & Film Bordir
            </h1>
            <p className="mt-0.5 text-xs sm:text-sm text-slate-500">
              Pantau posisi SPK di seluruh cabang dan unggah file bordir (.dst, .pes, .jef, .exp, .vp3, .xxx, .zip, .pdf) hingga 10 MB.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-5 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-100 shrink-0">
            <div>
              <p className="text-xs text-slate-500">Total SPK</p>
              <p className="mt-0.5 text-xl font-bold text-slate-800 tabular-nums">{summary.total}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">File Tersedia</p>
              <p className="mt-0.5 text-xl font-bold text-emerald-600 tabular-nums">
                {summary.withFiles}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Aktif Tanpa File</p>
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
                placeholder="Cari No. SPK, nama pesanan, jenis bordir..."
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
                  { id: 'no_file', label: 'Belum Ada File' },
                  { id: 'has_file', label: 'File Tersedia' },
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

        {/* SPK Read-Only List + File Management */}
        {loading ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-64 rounded-2xl border border-slate-200/80 bg-white p-5 animate-pulse space-y-4"
              >
                <div className="h-5 w-1/3 rounded-lg bg-slate-100" />
                <div className="h-6 w-2/3 rounded-lg bg-slate-100" />
                <div className="h-20 rounded-xl bg-slate-100" />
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
                onOpenUpload={(o, currentFiles) => {
                  setUploadTargetOrder(o);
                  setUploadExistingFiles(currentFiles);
                }}
                onRequestDeleteFile={(o, file, remainingCount) =>
                  setDeleteTarget({ order: o, file, remainingCount })
                }
                onOpenActivityLog={onOpenActivityLog}
                onOpenDesignPreview={onOpenDesignPreview}
              />
            ))}
          </section>
        )}
      </main>

      <footer className="mx-auto w-full max-w-7xl px-4 sm:px-6 py-6 text-center text-xs text-slate-400">
        BordirTrack · Workspace Desainer Bordir
      </footer>

      {/* Upload File Modal */}
      <UploadEmbroideryFileModal
        order={uploadTargetOrder}
        existingFiles={uploadExistingFiles}
        onClose={() => {
          setUploadTargetOrder(null);
          setUploadExistingFiles([]);
        }}
        onSuccess={(uploaded) => {
          onToast(
            'success',
            `File bordir v${uploaded.version} (${uploaded.fileName}) berhasil diunggah.`
          );
        }}
        onError={(msg) => onToast('error', msg)}
      />

      {/* Delete File Confirmation Modal */}
      <ConfirmModal
        isOpen={!!deleteTarget}
        title="Hapus File Bordir?"
        description={
          deleteTarget
            ? `File "${deleteTarget.file.fileName}" (v${deleteTarget.file.version}) pada SPK ${deleteTarget.order.noSpk} akan dihapus permanen dari Storage dan riwayat versi.`
            : ''
        }
        confirmLabel="Ya, Hapus File"
        isLoading={isDeletingFile}
        onConfirm={handleConfirmDeleteFile}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};

interface DesignerSpkCardProps {
  order: WorkOrder;
  onOpenUpload: (order: WorkOrder, currentFiles: EmbroideryFile[]) => void;
  onRequestDeleteFile: (order: WorkOrder, file: EmbroideryFile, remainingCount: number) => void;
  onOpenActivityLog: (order: WorkOrder) => void;
  onOpenDesignPreview: (order: WorkOrder) => void;
}

const DesignerSpkCard: React.FC<DesignerSpkCardProps> = ({
  order,
  onOpenUpload,
  onRequestDeleteFile,
  onOpenActivityLog,
  onOpenDesignPreview,
}) => {
  const [files, setFiles] = useState<EmbroideryFile[]>([]);
  const [filesLoading, setFilesLoading] = useState(true);
  const [filesError, setFilesError] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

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

  const branchStyle = BRANCH_STYLES[order.branch];
  const isCompleted = order.status === 'completed';
  const deadlineStatus = isCompleted ? 'normal' : getDeadlineStatus(order.deadline);
  const latestFile = files[0] ?? null;
  const olderFiles = files.slice(1);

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

          {latestFile ? (
            <span className="inline-flex items-center gap-1 rounded-xl bg-teal-100 px-2.5 py-1 text-xs font-bold text-teal-800">
              <FileCheck2 className="h-3.5 w-3.5" />
              File bordir tersedia (v{latestFile.version})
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

        {/* Embroidery Files Management Box */}
        <div className="rounded-xl border border-slate-200/80 bg-[#FAF9F6] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-700">
              File Bordir ({files.length})
            </span>
            <button
              type="button"
              onClick={() => onOpenUpload(order, files)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-600 active:scale-[0.99] transition-all cursor-pointer whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" />
              {latestFile ? 'Ganti File (Versi Baru)' : 'Unggah File Bordir'}
            </button>
          </div>

          {filesLoading ? (
            <div className="flex items-center gap-2 text-xs text-slate-500 py-2">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
              Memuat daftar file bordir...
            </div>
          ) : filesError ? (
            <p className="text-xs text-rose-700">Gagal memuat file bordir.</p>
          ) : !latestFile ? (
            <p className="text-xs text-slate-500">
              Belum ada file bordir diunggah untuk SPK ini. Klik tombol di atas untuk mengunggah.
            </p>
          ) : (
            <div className="space-y-2.5">
              {/* Latest Version Highlight */}
              <div className="rounded-xl border border-teal-200 bg-white p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center rounded-lg bg-teal-100 px-2 py-0.5 font-mono text-[11px] font-bold text-teal-800">
                        v{latestFile.version} · Terbaru
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 uppercase">
                        {latestFile.fileExt}
                      </span>
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        {formatFileSize(latestFile.fileSize)}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-slate-800 break-all">
                      {latestFile.fileName}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 flex items-center gap-1.5">
                      <Clock className="h-3 w-3 shrink-0" />
                      <span>
                        {latestFile.uploadedBy} · {formatUploadedTime(latestFile)}
                      </span>
                    </p>
                    {latestFile.notes && (
                      <p className="mt-1 text-xs text-slate-600 italic">“{latestFile.notes}”</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={latestFile.downloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      download={latestFile.fileName}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                    >
                      <Download className="h-3.5 w-3.5 text-indigo-500" />
                      Unduh
                    </a>
                    {latestFile.uploadedBy === 'Desainer Bordir' && (
                      <button
                        type="button"
                        onClick={() => onRequestDeleteFile(order, latestFile, files.length - 1)}
                        aria-label={`Hapus file ${latestFile.fileName}`}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Older Version History Toggle */}
              {olderFiles.length > 0 && (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowHistory((prev) => !prev)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-700 cursor-pointer"
                  >
                    {showHistory ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                    {showHistory
                      ? 'Sembunyikan Riwayat Versi Sebelumnya'
                      : `Lihat Riwayat Versi Sebelumnya (${olderFiles.length})`}
                  </button>

                  {showHistory && (
                    <div className="mt-2 space-y-2">
                      {olderFiles.map((file) => (
                        <div
                          key={file.id}
                          className="rounded-xl border border-slate-200 bg-white/90 p-2.5 flex items-start justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                              <span className="font-mono font-bold text-slate-700">v{file.version}</span>
                              <span>·</span>
                              <span className="tabular-nums">{formatFileSize(file.fileSize)}</span>
                              <span>·</span>
                              <span>{formatUploadedTime(file)}</span>
                            </div>
                            <p className="mt-0.5 text-xs font-semibold text-slate-700 break-all">
                              {file.fileName}
                            </p>
                            {file.notes && (
                              <p className="mt-0.5 text-[11px] text-slate-500 italic">“{file.notes}”</p>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <a
                              href={file.downloadUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              download={file.fileName}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Download className="h-3.5 w-3.5 text-indigo-500" />
                              Unduh
                            </a>
                            {file.uploadedBy === 'Desainer Bordir' && (
                              <button
                                type="button"
                                onClick={() => onRequestDeleteFile(order, file, files.length - 1)}
                                aria-label={`Hapus versi v${file.version}`}
                                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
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

interface UploadEmbroideryFileModalProps {
  order: WorkOrder | null;
  existingFiles: EmbroideryFile[];
  onClose: () => void;
  onSuccess: (uploaded: EmbroideryFile) => void;
  onError: (msg: string) => void;
}

const UploadEmbroideryFileModal: React.FC<UploadEmbroideryFileModalProps> = ({
  order,
  existingFiles,
  onClose,
  onSuccess,
  onError,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [notes, setNotes] = useState('');
  const [uploading, setUploading] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [localError, setLocalError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (order) {
      setSelectedFile(null);
      setNotes('');
      setUploading(false);
      setProgressPct(0);
      setLocalError('');
    }
  }, [order]);

  if (!order) return null;

  const nextVersion = existingFiles.reduce((max, f) => Math.max(max, f.version), 0) + 1;

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const check = validateEmbroideryFile(file);
    if (!check.valid) {
      setSelectedFile(null);
      setLocalError(check.error);
      return;
    }
    setLocalError('');
    setSelectedFile(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setLocalError('Pilih file bordir terlebih dahulu.');
      return;
    }
    setUploading(true);
    setProgressPct(0);
    setLocalError('');
    try {
      const uploaded = await uploadEmbroideryFile({
        order,
        file: selectedFile,
        existingFiles,
        notes,
        onProgress: (pct) => setProgressPct(pct),
      });
      onSuccess(uploaded);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengunggah file bordir.';
      setLocalError(msg);
      onError(msg);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-xs sm:p-4"
      onClick={() => !uploading && onClose()}
    >
      <div
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white border border-slate-200 p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-100 text-teal-700">
              <FileUp className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-800 truncate">
                {existingFiles.length > 0
                  ? `Unggah Versi Baru (v${nextVersion})`
                  : 'Unggah File Bordir (v1)'}
              </h3>
              <p className="text-xs text-slate-500 truncate">
                {order.noSpk} · {order.namaSpk}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={uploading}
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 cursor-pointer disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept={ALLOWED_EMBROIDERY_FILE_EXTENSIONS.join(',')}
              onChange={handleFilePicked}
              disabled={uploading}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="w-full min-h-[96px] flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-indigo-200 bg-indigo-50/40 px-4 py-5 text-center hover:bg-indigo-50/80 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Upload className="h-6 w-6 text-indigo-500" />
              <span className="text-sm font-semibold text-slate-800">
                {selectedFile ? selectedFile.name : 'Pilih File Bordir dari Perangkat'}
              </span>
              <span className="text-xs text-slate-500">
                {selectedFile
                  ? `Ukuran: ${formatFileSize(selectedFile.size)} · Klik untuk ganti pilihan`
                  : `Format: ${ALLOWED_EMBROIDERY_FILE_EXTENSIONS.join(', ')} · Maks 10 MB`}
              </span>
            </button>
          </div>

          <div>
            <label htmlFor="file-notes" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Catatan Versi (Opsional)
            </label>
            <input
              id="file-notes"
              type="text"
              maxLength={250}
              disabled={uploading}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: Revisi kerapatan jahitan logo dada kiri"
              className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-[#FAF9F6] px-3.5 text-sm text-slate-800 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
          </div>

          {uploading && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" />
                  Mengunggah ke Firebase Storage...
                </span>
                <span className="font-mono tabular-nums">{progressPct}%</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-all duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          {localError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {localError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 pb-safe">
            <button
              type="button"
              disabled={uploading}
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={uploading || !selectedFile}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-600 transition-colors cursor-pointer disabled:opacity-50"
            >
              {uploading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Mengunggah...
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  Unggah v{nextVersion}
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
