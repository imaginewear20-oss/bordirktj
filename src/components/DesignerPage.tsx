import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Calendar,
  Check,
  ClipboardList,
  Clock,
  Copy,
  ExternalLink,
  Flame,
  FolderOpen,
  History,
  Image as ImageIcon,
  Link2,
  Loader2,
  LogOut,
  Palette,
  PenTool,
  Ruler,
  Scissors,
  Search,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  ALL_BRANCHES,
  BRANCH_STYLES,
  BranchName,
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
import { PWAInstallButton } from './PWAInstallButton';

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
type LinkFilter = 'ALL' | 'has_link' | 'no_link';

function hasDriveLink(order: WorkOrder): boolean {
  return Boolean(order.driveFolderUrl?.trim());
}

function formatDriveUpdatedAt(order: WorkOrder): string {
  if (!order.driveFolderUpdatedAt) return 'Baru saja';
  return order.driveFolderUpdatedAt.toDate().toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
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
  const [linkFilter, setLinkFilter] = useState<LinkFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const summary = useMemo(() => {
    const activeOrders = orders.filter((o) => o.status === 'active');
    const withLink = orders.filter((o) => hasDriveLink(o)).length;
    const withoutLinkActive = activeOrders.filter((o) => !hasDriveLink(o)).length;
    const holdCount = activeOrders.filter((o) => o.isHold).length;
    return {
      total: orders.length,
      withLink,
      withoutLinkActive,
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

      const available = hasDriveLink(order);
      if (linkFilter === 'has_link' && !available) return false;
      if (linkFilter === 'no_link' && available) return false;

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
  }, [orders, branchFilter, statusFilter, linkFilter, searchQuery]);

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
                Mode Baca SPK · Link Google Drive Desain
              </span>
            </div>
            <h1 className="mt-2 text-xl sm:text-2xl font-bold text-slate-800">
              Manajemen Link Google Drive Desain
            </h1>
            <p className="mt-0.5 text-xs sm:text-sm text-slate-500">
              Pantau posisi SPK lintas cabang dan sematkan link folder Google Drive desain agar langsung bisa diakses tim cabang.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-5 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-100 shrink-0">
            <div>
              <p className="text-xs text-slate-500">Total SPK</p>
              <p className="mt-0.5 text-xl font-bold text-slate-800 tabular-nums">{summary.total}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Link Tersedia</p>
              <p className="mt-0.5 text-xl font-bold text-emerald-600 tabular-nums">
                {summary.withLink}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Aktif Belum Ada Link</p>
              <p className="mt-0.5 text-xl font-bold text-amber-600 tabular-nums">
                {summary.withoutLinkActive}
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

          {/* Secondary Filters: Status & Drive Link Availability */}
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
                  { id: 'ALL', label: 'Semua Link' },
                  { id: 'no_link', label: 'Belum ada link desain' },
                  { id: 'has_link', label: 'Link Tersedia' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setLinkFilter(item.id)}
                  className={`min-h-[38px] rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    linkFilter === item.id
                      ? item.id === 'no_link'
                        ? 'bg-amber-500 text-white'
                        : 'bg-teal-600 text-white'
                      : 'bg-[#FAF9F6] border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* SPK Read-Only List + Google Drive Design Link */}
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
              Ubah kata kunci pencarian atau reset filter cabang, status, dan link desain untuk melihat SPK lainnya.
            </p>
            {(searchQuery || branchFilter !== 'ALL' || statusFilter !== 'ALL' || linkFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setBranchFilter('ALL');
                  setStatusFilter('ALL');
                  setLinkFilter('ALL');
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
    </div>
  );
};

interface DesignerSpkCardProps {
  order: WorkOrder;
  onOpenActivityLog: (order: WorkOrder) => void;
  onOpenDesignPreview: (order: WorkOrder) => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const DesignerSpkCard: React.FC<DesignerSpkCardProps> = ({
  order,
  onOpenActivityLog,
  onOpenDesignPreview,
  onToast,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const [driveInput, setDriveInput] = useState(order.driveFolderUrl ?? '');
  const [driveError, setDriveError] = useState('');
  const [savingDrive, setSavingDrive] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setDriveInput(order.driveFolderUrl ?? '');
    setDriveError('');
  }, [order.driveFolderUrl]);

  const branchStyle = BRANCH_STYLES[order.branch];
  const isCompleted = order.status === 'completed';
  const deadlineStatus = isCompleted ? 'normal' : getDeadlineStatus(order.deadline);
  const savedDriveUrl = (order.driveFolderUrl ?? '').trim();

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

  const handleCopyDriveLink = async () => {
    if (!savedDriveUrl) return;
    const ok = await copyTextToClipboard(savedDriveUrl);
    if (ok) {
      setCopied(true);
      onToast('info', `Link Google Drive SPK ${order.noSpk} disalin.`);
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      onToast('error', 'Gagal menyalin link. Salin secara manual dari kolom input.');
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

          {savedDriveUrl ? (
            <span className="inline-flex items-center gap-1 rounded-xl bg-teal-100 px-2.5 py-1 text-xs font-bold text-teal-800">
              <FolderOpen className="h-3.5 w-3.5" />
              Link desain tersedia
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-xl bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800">
              <Link2 className="h-3.5 w-3.5" />
              Belum ada link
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

        {/* GOOGLE DRIVE DESIGN LINK FORM */}
        <form
          onSubmit={handleSaveDriveLink}
          className={`rounded-xl border p-3.5 space-y-2.5 ${
            savedDriveUrl
              ? 'border-teal-200/80 bg-teal-50/40'
              : 'border-slate-200/80 bg-[#FAF9F6]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={`drive-link-${order.id}`}
              className="text-xs font-bold text-slate-800 flex items-center gap-1.5"
            >
              <Link2 className="h-4 w-4 text-sky-600" />
              Link Google Drive Desain
            </label>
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
              className="flex-1 min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="submit"
                disabled={savingDrive || driveInput.trim() === savedDriveUrl}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-600 transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
              >
                {savingDrive ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                Simpan
              </button>
              {savedDriveUrl && (
                <button
                  type="button"
                  disabled={savingDrive}
                  onClick={() => void handleClearDriveLink()}
                  aria-label="Hapus link Google Drive"
                  title="Hapus link Google Drive"
                  className="inline-flex h-[42px] w-[42px] items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer disabled:opacity-45"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {driveError && (
            <p className="text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-200/80 rounded-lg px-2.5 py-1.5">
              {driveError}
            </p>
          )}

          {savedDriveUrl && (
            <div className="pt-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={savedDriveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 transition-colors whitespace-nowrap"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Buka Folder Desain
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopyDriveLink()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      Tersalin
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-slate-500" />
                      Salin Link
                    </>
                  )}
                </button>
              </div>

              <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <Clock className="h-3 w-3 shrink-0 text-slate-400" />
                <span>
                  Terakhir diubah oleh{' '}
                  <strong className="text-slate-700">
                    {order.driveFolderUpdatedBy || 'Desainer Bordir'}
                  </strong>{' '}
                  · {formatDriveUpdatedAt(order)}
                </span>
              </p>
            </div>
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
