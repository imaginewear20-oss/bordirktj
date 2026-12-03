import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  AlertTriangle,
  Archive,
  ClipboardList,
  Database,
  Download,
  Loader2,
  LogOut,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  ALL_BRANCHES,
  BRANCH_STYLES,
  BranchName,
  RoleSession,
  WorkOrder,
  WorkOrderFormInput,
} from './types/embroidery';
import { clearRoleSession, loadRoleSession, saveRoleSession } from './lib/authPin';
import {
  auth,
  ensureAnonymousAuth,
  mapFirebaseAuthError,
  MappedFirebaseAuthError,
} from './lib/firebase';
import {
  calculateRemainingPcs,
  createWorkOrder,
  deleteWorkOrder,
  reportWorkOrderHold,
  resolveWorkOrderHold,
  seedSampleWorkOrders,
  sortArchivedOrders,
  sortWorkOrdersByUrgency,
  subscribeWorkOrders,
  updatePointProgress,
  updateWorkOrder,
} from './lib/workOrderService';
import { exportWorkOrdersToCsv } from './lib/imageUtils';
import { PinLoginScreen } from './components/PinLoginScreen';
import { WorkloadSummary } from './components/WorkloadSummary';
import { SpkCard } from './components/SpkCard';
import { SpkFormModal } from './components/SpkFormModal';
import { HoldReportModal } from './components/HoldReportModal';
import { ActivityLogModal } from './components/ActivityLogModal';
import { DesignPreviewModal } from './components/DesignPreviewModal';
import { ConfirmModal } from './components/ConfirmModal';
import { DesignerPage } from './components/DesignerPage';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { ToastContainer, ToastItem } from './components/ToastContainer';

type TabMode = 'active' | 'completed';

export default function App() {
  const navigate = useNavigate();
  const [authStatus, setAuthStatus] = useState<'initializing' | 'authenticated' | 'error'>(
    'initializing'
  );
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<MappedFirebaseAuthError | null>(null);
  const [authRetryTick, setAuthRetryTick] = useState(0);

  const [session, setSession] = useState<RoleSession | null>(() => loadRoleSession());
  const [orders, setOrders] = useState<WorkOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);

  // Filters & Tabs
  const [activeTab, setActiveTab] = useState<TabMode>('active');
  const [branchFilter, setBranchFilter] = useState<BranchName | 'ALL'>('ALL');
  const [onlyHold, setOnlyHold] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<WorkOrder | null>(null);
  const [holdModalOrder, setHoldModalOrder] = useState<WorkOrder | null>(null);
  const [activityLogOrder, setActivityLogOrder] = useState<WorkOrder | null>(null);
  const [designPreviewOrder, setDesignPreviewOrder] = useState<WorkOrder | null>(null);
  const [deletingOrder, setDeletingOrder] = useState<WorkOrder | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSeeding, setIsSeeding] = useState(false);

  // Toasts
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((type: ToastItem['type'], message: string) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // 1. Initialize Firebase Anonymous Auth automatically before opening any Firestore listener
  useEffect(() => {
    let cancelled = false;
    let signInTriggered = false;

    setAuthStatus('initializing');
    setAuthError(null);

    const unsubscribeAuth = onAuthStateChanged(
      auth,
      (user) => {
        if (cancelled) return;
        if (user) {
          setAuthUser(user);
          setAuthStatus('authenticated');
          setAuthError(null);
          return;
        }

        if (!signInTriggered) {
          signInTriggered = true;
          ensureAnonymousAuth()
            .then((signedInUser) => {
              if (cancelled) return;
              setAuthUser(signedInUser);
              setAuthStatus('authenticated');
              setAuthError(null);
            })
            .catch((err) => {
              if (cancelled) return;
              setAuthUser(null);
              setAuthStatus('error');
              setAuthError(mapFirebaseAuthError(err));
            });
        }
      },
      (err) => {
        if (cancelled) return;
        setAuthUser(null);
        setAuthStatus('error');
        setAuthError(mapFirebaseAuthError(err));
      }
    );

    return () => {
      cancelled = true;
      unsubscribeAuth();
    };
  }, [authRetryTick]);

  // 2. Subscribe to Firestore workOrders ONLY after Firebase Auth is ready AND PIN session is active
  useEffect(() => {
    if (!session) {
      setOrders([]);
      setLoading(false);
      return;
    }

    if (authStatus !== 'authenticated' || !authUser) {
      setLoading(true);
      return;
    }

    setLoading(true);
    setSyncError(null);
    const branchScope: BranchName | null =
      session.isHead || session.isDesigner ? null : session.branch;

    const unsubscribe = subscribeWorkOrders(
      branchScope,
      (items) => {
        setOrders(items);
        setLoading(false);
        setSyncError(null);
      },
      (err) => {
        setLoading(false);
        setSyncError(err.message);
      }
    );

    return () => unsubscribe();
  }, [session, authStatus, authUser]);

  const handleLoginSuccess = (newSession: RoleSession) => {
    saveRoleSession(newSession);
    setSession(newSession);
    setBranchFilter('ALL');
    setActiveTab('active');
    setOnlyHold(false);
    setSearchQuery('');
    navigate(newSession.isDesigner ? '/desainer' : '/', { replace: true });
    pushToast('success', `Selamat datang, ${newSession.label}.`);
  };

  const handleLogout = () => {
    clearRoleSession();
    setSession(null);
    setOrders([]);
    setFormOpen(false);
    setEditingOrder(null);
    navigate('/', { replace: true });
  };

  // Derived filtered lists
  const { activeCount, completedCount, holdActiveCount, filteredOrders } = useMemo(() => {
    const scopedByBranch =
      session?.isHead && branchFilter !== 'ALL'
        ? orders.filter((o) => o.branch === branchFilter)
        : orders;

    const actCount = scopedByBranch.filter((o) => o.status === 'active').length;
    const compCount = scopedByBranch.filter((o) => o.status === 'completed').length;
    const holdCount = scopedByBranch.filter((o) => o.status === 'active' && o.isHold).length;

    const q = searchQuery.trim().toLowerCase();

    const filtered = scopedByBranch.filter((order) => {
      if (order.status !== activeTab) return false;
      if (onlyHold && activeTab === 'active' && !order.isHold) return false;
      if (q) {
        const haystack = [
          order.noSpk,
          order.namaSpk,
          order.branch,
          order.jenisBordir,
          order.kodeBenang,
          order.holdReason,
          ...order.points.map((pt) => pt.name),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    const sorted =
      activeTab === 'active' ? sortWorkOrdersByUrgency(filtered) : sortArchivedOrders(filtered);

    return {
      activeCount: actCount,
      completedCount: compCount,
      holdActiveCount: holdCount,
      filteredOrders: sorted,
    };
  }, [orders, session, branchFilter, activeTab, onlyHold, searchQuery]);

  // Operator branch summary metrics
  const operatorSummary = useMemo(() => {
    if (!session || session.isHead) return null;
    const activeOrders = orders.filter((o) => o.status === 'active');
    const remainingPcs = activeOrders.reduce((acc, o) => acc + calculateRemainingPcs(o), 0);
    const holdCount = activeOrders.filter((o) => o.isHold).length;
    const urgentCount = activeOrders.filter((o) => o.priority === 'Urgent').length;
    return { activeCount: activeOrders.length, remainingPcs, holdCount, urgentCount };
  }, [orders, session]);

  // Handlers
  const handleSaveSpk = async (input: WorkOrderFormInput, existing: WorkOrder | null) => {
    if (!session || session.isDesigner) return;
    const actor = session.actorName as 'Kepala Divisi' | BranchName;
    if (existing) {
      const movedBranch = existing.branch !== input.branch;
      await updateWorkOrder(existing, input, actor);
      pushToast(
        'success',
        movedBranch
          ? `SPK ${input.noSpk} berhasil dipindahkan ke ${input.branch}.`
          : `SPK ${input.noSpk} berhasil diperbarui.`
      );
    } else {
      await createWorkOrder(input, actor);
      pushToast('success', `SPK ${input.noSpk} berhasil ditambahkan ke ${input.branch}.`);
    }
  };

  const handleUpdatePoint = async (
    order: WorkOrder,
    pointId: string,
    nextCount: number
  ) => {
    if (!session || session.isDesigner) return;
    const actor = session.actorName as 'Kepala Divisi' | BranchName;
    try {
      const { completedNow, pointName, pointTargetQty, nextCount: savedCount } =
        await updatePointProgress(order, pointId, nextCount, actor);
      if (completedNow) {
        pushToast(
          'success',
          `SPK ${order.noSpk} mencapai 100% dan otomatis dipindahkan ke Tab Arsip.`
        );
      } else {
        pushToast('info', `${pointName} diupdate: ${savedCount}/${pointTargetQty} pcs.`);
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Gagal memperbarui progress bordir.'
      );
    }
  };

  const handleReportHold = async (order: WorkOrder, reason: string) => {
    if (!session || session.isDesigner) return;
    const actor = session.actorName as 'Kepala Divisi' | BranchName;
    await reportWorkOrderHold(order, reason, actor);
    pushToast('error', `Kendala pada SPK ${order.noSpk} dilaporkan.`);
  };

  const handleResolveHold = async (order: WorkOrder) => {
    if (!session || session.isDesigner) return;
    const actor = session.actorName as 'Kepala Divisi' | BranchName;
    try {
      await resolveWorkOrderHold(order, actor);
      pushToast('success', `Kendala pada SPK ${order.noSpk} telah diselesaikan.`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal menyelesaikan kendala.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingOrder) return;
    setIsDeleting(true);
    try {
      await deleteWorkOrder(deletingOrder.id);
      pushToast('info', `SPK ${deletingOrder.noSpk} telah dihapus.`);
      setDeletingOrder(null);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal menghapus SPK.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExportCsv = () => {
    const scopeOrders =
      branchFilter === 'ALL' ? orders : orders.filter((o) => o.branch === branchFilter);
    if (scopeOrders.length === 0) {
      pushToast('info', 'Belum ada data SPK untuk diekspor ke CSV.');
      return;
    }
    const scopeLabel = branchFilter === 'ALL' ? 'semua-cabang' : branchFilter;
    exportWorkOrdersToCsv(scopeOrders, scopeLabel);
    pushToast(
      'success',
      `Laporan CSV (${scopeOrders.length} SPK · ${
        branchFilter === 'ALL' ? 'Semua Cabang' : branchFilter
      }) diunduh.`
    );
  };

  const handleSeedSamples = async () => {
    setIsSeeding(true);
    try {
      await seedSampleWorkOrders();
      pushToast('success', '4 contoh data SPK lintas cabang berhasil ditambahkan.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal membuat contoh data.');
    } finally {
      setIsSeeding(false);
    }
  };

  if (authStatus === 'initializing') {
    return (
      <div className="min-h-dvh bg-[#FAF9F6] flex items-center justify-center p-6">
        <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
          <h2 className="text-base font-bold text-slate-800">Menyiapkan Koneksi Firebase</h2>
          <p className="mt-1.5 text-sm text-slate-500">
            Menghubungkan sesi autentikasi aman sebelum membuka data SPK...
          </p>
        </div>
        <OfflineIndicator />
      </div>
    );
  }

  if (authStatus === 'error') {
    return (
      <div className="min-h-dvh bg-[#FAF9F6] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-6 shadow-sm">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 text-rose-700">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h2 className="text-center text-lg font-bold text-slate-800">
            {authError?.title || 'Gagal Menghubungkan Sesi Firebase'}
          </h2>
          <p className="mt-2 text-center text-sm text-slate-600 leading-relaxed">
            {authError?.message ||
              'Autentikasi anonim Firebase gagal dijalankan sehingga aplikasi belum dapat mengakses database.'}
          </p>

          {authError?.isProviderDisabled && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-left text-xs text-amber-900 space-y-1.5">
              <p className="font-semibold">Cara mengaktifkan Anonymous Authentication:</p>
              <ol className="list-decimal list-inside space-y-1 text-amber-800">
                <li>Buka Firebase Console lalu pilih menu Authentication.</li>
                <li>Buka tab Sign-in method dan pilih Anonymous.</li>
                <li>Aktifkan tombol Enable lalu klik Save.</li>
              </ol>
            </div>
          )}

          <button
            type="button"
            onClick={() => setAuthRetryTick((prev) => prev + 1)}
            className="mt-5 inline-flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-600 transition-colors cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" />
            Coba Hubungkan Ulang
          </button>
        </div>
        <OfflineIndicator />
      </div>
    );
  }

  if (!session) {
    return (
      <>
        <Routes>
          <Route path="*" element={<PinLoginScreen onLoginSuccess={handleLoginSuccess} />} />
        </Routes>
        <OfflineIndicator />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  // Strict Route Isolation: Desainer Bordir ONLY allowed on /desainer
  if (session.isDesigner) {
    return (
      <>
        <Routes>
          <Route
            path="/desainer"
            element={
              <DesignerPage
                session={session}
                orders={orders}
                loading={loading}
                syncError={syncError}
                onLogout={handleLogout}
                onOpenActivityLog={(o) => setActivityLogOrder(o)}
                onOpenDesignPreview={(o) => setDesignPreviewOrder(o)}
                onToast={pushToast}
              />
            }
          />
          <Route path="*" element={<Navigate to="/desainer" replace />} />
        </Routes>

        <ActivityLogModal
          order={activityLogOrder}
          onClose={() => setActivityLogOrder(null)}
        />

        <DesignPreviewModal
          order={designPreviewOrder}
          onClose={() => setDesignPreviewOrder(null)}
        />

        <OfflineIndicator />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const branchBadgeStyle = session.branch ? BRANCH_STYLES[session.branch].badge : 'bg-indigo-100 text-indigo-800';

  const mainDashboard = (
    <div className="min-h-dvh bg-[#FAF9F6] text-slate-800 flex flex-col">
      {/* Compact Sticky Top Navigation Bar (Mobile Sticky Cap Compliant) */}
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
            <span
              className={`hidden sm:inline-flex items-center rounded-xl px-3 py-1 text-xs font-bold whitespace-nowrap ${branchBadgeStyle}`}
            >
              {session.label}
            </span>
            <PWAInstallButton variant="header" />
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="h-4 w-4 text-slate-500" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Canvas */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 py-6 space-y-6">
        {/* Dismissible Mobile PWA Install Banner */}
        <div className="sm:hidden">
          <PWAInstallButton variant="banner" />
        </div>

        {/* Sync Error Alert */}
        {syncError && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-900 flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 shrink-0 text-rose-600 mt-0.5" />
            <div className="min-w-0">
              <p className="font-bold">Kendala Koneksi Firestore</p>
              <p className="mt-0.5 text-xs text-rose-800 break-words">{syncError}</p>
            </div>
          </div>
        )}

        {/* Role Header Section */}
        {session.isHead ? (
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-indigo-600">Dashboard Kepala Divisi</p>
              <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-slate-800 text-balance">
                Monitoring Progress Team Bordir
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Pantau beban kerja cabang, kendala produksi, dan progress SPK secara real-time.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Download className="h-4 w-4 text-slate-500" />
                Export CSV
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingOrder(null);
                  setFormOpen(true);
                }}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-indigo-600 active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Input SPK Baru
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-white border border-slate-200/90 p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <span className={`inline-flex items-center rounded-xl px-2.5 py-1 text-xs font-bold ${branchBadgeStyle}`}>
                  {session.branch}
                </span>
                <span className="text-xs text-slate-500">Halaman Operator Lapangan</span>
              </div>
              <h1 className="mt-2 text-xl sm:text-2xl font-bold text-slate-800">
                Daftar Tugas SPK {session.branch}
              </h1>
              <p className="mt-0.5 text-xs sm:text-sm text-slate-500">
                Diurutkan otomatis berdasarkan prioritas Urgent dan deadline terdekat.
              </p>
            </div>

            {operatorSummary && (
              <div className="grid grid-cols-3 gap-3 sm:gap-5 pt-3 sm:pt-0 border-t sm:border-t-0 border-slate-100 shrink-0">
                <div>
                  <p className="text-xs text-slate-500">SPK Aktif</p>
                  <p className="mt-0.5 text-xl font-bold text-slate-800 tabular-nums">
                    {operatorSummary.activeCount}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Sisa Pcs</p>
                  <p className="mt-0.5 text-xl font-bold text-slate-800 tabular-nums">
                    {operatorSummary.remainingPcs.toLocaleString('id-ID')}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Kendala</p>
                  <p
                    className={`mt-0.5 text-xl font-bold tabular-nums ${
                      operatorSummary.holdCount > 0 ? 'text-rose-600' : 'text-emerald-600'
                    }`}
                  >
                    {operatorSummary.holdCount}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Kepala Divisi: 3 Branch Workload Summary Cards */}
        {session.isHead && (
          <WorkloadSummary
            orders={orders}
            selectedBranch={branchFilter}
            onSelectBranch={(b) => setBranchFilter(b)}
          />
        )}

        {/* Filter, Tabs & Search Toolbar */}
        <section className="rounded-2xl bg-white border border-slate-200/90 p-4 shadow-2xs space-y-3.5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* Active vs Archive Tabs */}
            <div className="inline-flex rounded-xl bg-[#FAF9F6] border border-slate-200/70 p-1 self-start">
              <button
                type="button"
                onClick={() => setActiveTab('active')}
                className={`min-h-[40px] inline-flex items-center gap-2 rounded-lg px-4 py-1.5 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
                  activeTab === 'active'
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-800'
                }`}
              >
                <ClipboardList className="h-4 w-4" />
                SPK Aktif
                <span className="font-mono text-xs tabular-nums opacity-80">({activeCount})</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('completed');
                  setOnlyHold(false);
                }}
                className={`min-h-[40px] inline-flex items-center gap-2 rounded-lg px-4 py-1.5 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
                  activeTab === 'completed'
                    ? 'bg-white text-emerald-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-800'
                }`}
              >
                <Archive className="h-4 w-4" />
                Arsip (Selesai 100%)
                <span className="font-mono text-xs tabular-nums opacity-80">({completedCount})</span>
              </button>
            </div>

            {/* Search Input */}
            <div className="relative flex-1 lg:max-w-sm">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari No. SPK, pesanan, titik bordir, benang..."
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

          {/* Branch Filter & Kendala Toggle (Kepala Divisi) */}
          {(session.isHead || (activeTab === 'active' && holdActiveCount > 0)) && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
              {session.isHead ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setBranchFilter('ALL')}
                    className={`min-h-[38px] rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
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
                        className={`min-h-[38px] rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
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
              ) : (
                <span className="text-xs text-slate-500">Filter cepat status lapangan:</span>
              )}

              {activeTab === 'active' && (
                <button
                  type="button"
                  onClick={() => setOnlyHold((prev) => !prev)}
                  className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    onlyHold
                      ? 'bg-rose-500 text-white'
                      : holdActiveCount > 0
                        ? 'bg-rose-100 text-rose-800 hover:bg-rose-200/80'
                        : 'bg-slate-100 text-slate-500 hover:bg-slate-200/70'
                  }`}
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Hanya Kendala ({holdActiveCount})
                </button>
              )}
            </div>
          )}
        </section>

        {/* SPK Cards Grid */}
        {loading ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {[1, 2, 3, 4].map((skeleton) => (
              <div
                key={skeleton}
                className="h-72 rounded-2xl border border-slate-200/80 bg-white p-5 animate-pulse space-y-4"
              >
                <div className="h-5 w-1/3 rounded-lg bg-slate-100" />
                <div className="h-6 w-2/3 rounded-lg bg-slate-100" />
                <div className="h-3 w-full rounded-full bg-slate-100" />
                <div className="grid grid-cols-2 gap-3 pt-2">
                  <div className="h-14 rounded-xl bg-slate-100" />
                  <div className="h-14 rounded-xl bg-slate-100" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="rounded-2xl bg-white border border-slate-200/90 px-6 py-14 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-500">
              {activeTab === 'active' ? (
                <ClipboardList className="h-6 w-6" />
              ) : (
                <Archive className="h-6 w-6" />
              )}
            </div>
            <h2 className="mt-4 text-base font-bold text-slate-800">
              {searchQuery || onlyHold || branchFilter !== 'ALL'
                ? 'Tidak ada SPK yang sesuai filter'
                : activeTab === 'active'
                  ? 'Belum ada SPK aktif saat ini'
                  : 'Belum ada SPK di Arsip Selesai'}
            </h2>
            <p className="mt-1.5 text-sm text-slate-500 max-w-md mx-auto">
              {searchQuery || onlyHold || branchFilter !== 'ALL'
                ? 'Coba ubah kata kunci pencarian atau reset filter cabang untuk melihat SPK lainnya.'
                : session.isHead
                  ? 'Tambahkan SPK baru untuk langsung dibagikan ke cabang Bordir KTJ, Sakura, atau Candi Abang.'
                  : 'Semua tugas produksi untuk cabang Anda akan tampil otomatis di sini.'}
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              {(searchQuery || onlyHold || branchFilter !== 'ALL') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setOnlyHold(false);
                    setBranchFilter('ALL');
                  }}
                  className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Reset Filter
                </button>
              )}

              {session.isHead && activeTab === 'active' && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingOrder(null);
                      setFormOpen(true);
                    }}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-600 transition-colors cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    Input SPK Baru
                  </button>

                  {orders.length === 0 && (
                    <button
                      type="button"
                      disabled={isSeeding}
                      onClick={handleSeedSamples}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-100 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Database className="h-4 w-4" />
                      {isSeeding ? 'Mengisi Contoh...' : 'Isi Contoh Data SPK'}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        ) : (
          <section
            aria-label={activeTab === 'active' ? 'Daftar SPK Aktif' : 'Daftar Arsip SPK Selesai'}
            className="grid grid-cols-1 lg:grid-cols-2 gap-4"
          >
            {filteredOrders.map((order) => (
              <SpkCard
                key={order.id}
                order={order}
                session={session}
                onUpdatePoint={handleUpdatePoint}
                onOpenHoldModal={(o) => setHoldModalOrder(o)}
                onResolveHold={handleResolveHold}
                onOpenActivityLog={(o) => setActivityLogOrder(o)}
                onOpenDesignPreview={(o) => setDesignPreviewOrder(o)}
                onEdit={
                  session.isHead
                    ? (o) => {
                        setEditingOrder(o);
                        setFormOpen(true);
                      }
                    : undefined
                }
                onDelete={session.isHead ? (o) => setDeletingOrder(o) : undefined}
              />
            ))}
          </section>
        )}
      </main>

      <footer className="mx-auto w-full max-w-7xl px-4 sm:px-6 py-6 text-center text-xs text-slate-400">
        BordirTrack · Monitoring Progress Kerja Team Bordir
      </footer>

      {/* Modals */}
      <SpkFormModal
        isOpen={formOpen}
        editingOrder={editingOrder}
        onClose={() => {
          setFormOpen(false);
          setEditingOrder(null);
        }}
        onSubmit={handleSaveSpk}
      />

      <HoldReportModal
        order={holdModalOrder}
        onClose={() => setHoldModalOrder(null)}
        onSubmit={handleReportHold}
      />

      <ActivityLogModal
        order={activityLogOrder}
        onClose={() => setActivityLogOrder(null)}
      />

      <DesignPreviewModal
        order={designPreviewOrder}
        onClose={() => setDesignPreviewOrder(null)}
      />

      <ConfirmModal
        isOpen={!!deletingOrder}
        title="Hapus Data SPK?"
        description={
          deletingOrder
            ? `SPK ${deletingOrder.noSpk} (${deletingOrder.namaSpk}) beserta seluruh riwayat aktivitasnya akan dihapus permanen dari Firestore.`
            : ''
        }
        confirmLabel="Ya, Hapus Permanen"
        isLoading={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingOrder(null)}
      />

      <OfflineIndicator />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );

  // Strict Route Isolation: Kepala Divisi & Operator CANNOT open /desainer
  return (
    <Routes>
      <Route path="/" element={mainDashboard} />
      <Route path="/desainer" element={<Navigate to="/" replace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
