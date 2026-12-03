import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Edit3,
  ExternalLink,
  File as FileIcon,
  FileArchive,
  FileCheck2,
  FileCode2,
  Flame,
  Folder,
  FolderOpen,
  History,
  Image as ImageIcon,
  Loader2,
  Palette,
  Ruler,
  Scissors,
  Trash2,
  ZoomIn,
} from 'lucide-react';
import {
  BRANCH_STYLES,
  EmbroideryFile,
  EmbroideryPointTask,
  RoleSession,
  TASK_STATUS_STYLES,
  WorkOrder,
} from '../types/embroidery';
import {
  calculateRemainingPcs,
  formatIndonesianDate,
  getDeadlineStatus,
} from '../lib/workOrderService';
import {
  downloadSpkFilesAsZip,
  formatFileSize,
  groupFilesByFolder,
  subscribeEmbroideryFiles,
  ZipProgressState,
} from '../lib/embroideryFileService';

interface SpkCardProps {
  order: WorkOrder;
  session: RoleSession;
  onUpdatePoint: (order: WorkOrder, pointId: string, nextCount: number) => Promise<void>;
  onOpenHoldModal: (order: WorkOrder) => void;
  onResolveHold: (order: WorkOrder) => Promise<void>;
  onOpenActivityLog: (order: WorkOrder) => void;
  onOpenDesignPreview: (order: WorkOrder) => void;
  onEdit?: (order: WorkOrder) => void;
  onDelete?: (order: WorkOrder) => void;
}

export const SpkCard: React.FC<SpkCardProps> = ({
  order,
  session,
  onUpdatePoint,
  onOpenHoldModal,
  onResolveHold,
  onOpenActivityLog,
  onOpenDesignPreview,
  onEdit,
  onDelete,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const [savingPointId, setSavingPointId] = useState<string | null>(null);
  const [draftCounts, setDraftCounts] = useState<Record<string, string>>({});
  const [resolvingHold, setResolvingHold] = useState(false);
  const [embroideryFiles, setEmbroideryFiles] = useState<EmbroideryFile[]>([]);
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [zipProgress, setZipProgress] = useState<ZipProgressState | null>(null);
  const [zipError, setZipError] = useState('');

  useEffect(() => {
    const unsub = subscribeEmbroideryFiles(
      order.id,
      (items) => setEmbroideryFiles(items),
      () => setEmbroideryFiles([])
    );
    return () => unsub();
  }, [order.id]);

  const folderGroups = useMemo(() => groupFilesByFolder(embroideryFiles), [embroideryFiles]);

  const branchStyle = BRANCH_STYLES[order.branch];
  const deadlineStatus = order.status === 'completed' ? 'normal' : getDeadlineStatus(order.deadline);
  const remainingPcs = calculateRemainingPcs(order);
  const isCompleted = order.status === 'completed';
  const driveUrl = (order.driveFolderUrl ?? '').trim();
  const hasEmbroideryFiles =
    embroideryFiles.length > 0 || (order.embroideryFileCount ?? 0) > 0 || Boolean(driveUrl);
  const completedTasksCount = order.points.filter((pt) => pt.status === 'completed').length;

  const toggleFolder = (name: string) => {
    setExpandedFolders((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  const handleDownloadAllZip = async () => {
    if (embroideryFiles.length === 0 || zipProgress) return;
    setZipError('');
    setZipProgress({
      phase: 'downloading',
      current: 0,
      total: embroideryFiles.length,
      percent: 0,
    });
    try {
      const result = await downloadSpkFilesAsZip({
        order,
        files: embroideryFiles,
        onProgress: (st) => setZipProgress(st),
      });
      if (result.failedFiles.length > 0) {
        setZipError(
          `ZIP dibuat (${result.includedCount} file), namun ${result.failedFiles.length} file gagal diunduh.`
        );
      }
    } catch (err) {
      setZipError(err instanceof Error ? err.message : 'Gagal membuat file ZIP.');
    } finally {
      setZipProgress(null);
    }
  };

  const handleCommitPoint = async (task: EmbroideryPointTask, nextVal: number) => {
    const clamped = Math.max(0, Math.min(task.targetQty, Math.round(nextVal)));
    setSavingPointId(task.id);
    try {
      await onUpdatePoint(order, task.id, clamped);
      setDraftCounts((prev) => {
        const next = { ...prev };
        delete next[task.id];
        return next;
      });
    } finally {
      setSavingPointId(null);
    }
  };

  const handleResolve = async () => {
    setResolvingHold(true);
    try {
      await onResolveHold(order);
    } finally {
      setResolvingHold(false);
    }
  };

  const cardSurface = order.isHold
    ? 'bg-rose-50/80 border-rose-300'
    : 'bg-white border-slate-200/90';

  return (
    <article
      className={`rounded-2xl border p-5 shadow-2xs transition-colors flex flex-col justify-between gap-4 ${cardSurface}`}
    >
      {/* Top Header: Title + Branch & Status Badges */}
      <div className="space-y-3">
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
              {!isCompleted && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">Sisa ~{remainingPcs.toLocaleString('id-ID')} pcs</span>
                </>
              )}
            </div>
            <h3 className="mt-1 text-base sm:text-lg font-bold text-slate-800 leading-snug">
              {order.namaSpk}
            </h3>
          </div>

          {/* Design Thumbnail or Clean Fallback */}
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
            <div
              className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-xl border border-slate-200/80 bg-[#FAF9F6] text-slate-400"
              title="Belum ada foto referensi desain"
            >
              <ImageIcon className="h-5 w-5" />
              <span className="mt-0.5 text-[10px] font-medium">Desain</span>
            </div>
          )}
        </div>

        {/* Requested Pastel Badges for Branch & Critical Status */}
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center rounded-xl px-2.5 py-1 text-xs font-bold ${branchStyle.badge}`}>
            {order.branch}
          </span>

          {order.priority === 'Urgent' && !isCompleted && (
            <span className="inline-flex items-center gap-1 rounded-xl bg-rose-100 px-2.5 py-1 text-xs font-bold text-rose-800">
              <Flame className="h-3.5 w-3.5" />
              Urgent
            </span>
          )}

          {isCompleted && (
            <span className="inline-flex items-center gap-1 rounded-xl bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Selesai 100%
            </span>
          )}

          {order.isHold && (
            <span className="inline-flex items-center gap-1 rounded-xl bg-rose-200/90 px-2.5 py-1 text-xs font-bold text-rose-900">
              <AlertTriangle className="h-3.5 w-3.5" />
              Kendala / Hold
            </span>
          )}

          <span
            className={`inline-flex items-center gap-1 text-xs font-semibold ${
              order.dstStatus === 'Ready' ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            <FileCode2 className="h-3.5 w-3.5" />
            DST {order.dstStatus}
          </span>

          {hasEmbroideryFiles ? (
            <span className="inline-flex items-center gap-1 rounded-xl bg-teal-100 px-2.5 py-1 text-xs font-bold text-teal-800">
              <FileCheck2 className="h-3.5 w-3.5" />
              File bordir tersedia
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
              Belum ada file bordir
            </span>
          )}
        </div>

        {/* Hold Alert Box when active */}
        {order.isHold && (
          <div className="rounded-xl border border-rose-200 bg-white/90 px-3.5 py-2.5 text-sm text-rose-900">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-bold text-rose-800">
                  Kendala Dilaporkan ({order.holdReportedBy || order.branch})
                </p>
                <p className="mt-0.5 text-sm text-slate-700">{order.holdReason}</p>
              </div>
              <button
                type="button"
                disabled={resolvingHold}
                onClick={handleResolve}
                className="shrink-0 min-h-[38px] rounded-xl bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-200 transition-colors cursor-pointer disabled:opacity-50"
              >
                {resolvingHold ? 'Menyimpan...' : 'Selesaikan Kendala'}
              </button>
            </div>
          </div>
        )}

        {/* Production Spec Details */}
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
        </div>

        {/* Design Files & Google Drive Folder Section (Operator & Kepala Divisi) */}
        {(embroideryFiles.length > 0 || driveUrl) ? (
          <div className="rounded-xl border border-teal-200/80 bg-teal-50/50 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-teal-900 flex items-center gap-1.5">
                <FolderOpen className="h-4 w-4 text-teal-700" />
                File Desain Bordir
                {embroideryFiles.length > 0 && ` (${embroideryFiles.length} file)`}
              </span>

              <div className="flex flex-wrap items-center gap-1.5">
                {driveUrl && (
                  <a
                    href={driveUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 transition-colors whitespace-nowrap"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Buka Folder Desain
                  </a>
                )}

                {embroideryFiles.length > 0 && (
                  <button
                    type="button"
                    disabled={!!zipProgress}
                    onClick={() => void handleDownloadAllZip()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-600 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    {zipProgress ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        {zipProgress.phase === 'downloading'
                          ? `Ambil ${zipProgress.current}/${zipProgress.total}...`
                          : `ZIP ${zipProgress.percent}%...`}
                      </>
                    ) : (
                      <>
                        <FileArchive className="h-3.5 w-3.5" />
                        Unduh Semua (ZIP)
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            {zipProgress && (
              <div className="space-y-1">
                <div className="h-2 w-full overflow-hidden rounded-full bg-teal-100">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-all duration-150"
                    style={{ width: `${zipProgress.percent}%` }}
                  />
                </div>
              </div>
            )}

            {zipError && (
              <p className="text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
                {zipError}
              </p>
            )}

            {folderGroups.length > 0 && (
              <div className="space-y-2">
                {folderGroups.map((group) => {
                  const isExpanded = expandedFolders[group.folderName] ?? false;
                  return (
                    <div
                      key={group.folderName}
                      className="rounded-xl bg-white border border-teal-100 overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => toggleFolder(group.folderName)}
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-teal-50/30 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {isExpanded ? (
                            <ChevronDown className="h-4 w-4 shrink-0 text-teal-700" />
                          ) : (
                            <ChevronRight className="h-4 w-4 shrink-0 text-teal-700" />
                          )}
                          <Folder className="h-4 w-4 shrink-0 text-teal-600" />
                          <span className="text-xs font-bold text-slate-800 truncate">
                            {group.folderName}
                          </span>
                          <span className="rounded-md bg-teal-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-teal-800">
                            v{group.latestVersion}
                          </span>
                        </div>
                        <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                          {group.files.length} file · {formatFileSize(group.totalSize)}
                        </span>
                      </button>

                      {isExpanded && (
                        <div className="border-t border-teal-100/80 px-3 py-2 space-y-2">
                          {group.subfolders.map((sub) => (
                            <div key={sub.subfolderPath || '__root'} className="space-y-1">
                              {sub.subfolderPath && (
                                <p className="text-[11px] font-mono font-semibold text-indigo-700 flex items-center gap-1">
                                  <FolderOpen className="h-3 w-3 shrink-0" />
                                  {sub.subfolderPath}/
                                </p>
                              )}
                              {sub.files.map((file) => (
                                <div
                                  key={file.id}
                                  className="flex items-center justify-between gap-2 rounded-lg bg-[#FAF9F6] px-2.5 py-1.5"
                                >
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 text-xs">
                                      <FileIcon className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                      <span
                                        className="font-semibold text-slate-800 truncate"
                                        title={file.relativePath}
                                      >
                                        {file.fileName}
                                      </span>
                                    </div>
                                    <p className="text-[10px] text-slate-500 tabular-nums pl-5">
                                      {formatFileSize(file.fileSize)} · v{file.version}
                                    </p>
                                  </div>
                                  <a
                                    href={file.downloadUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    download={file.fileName}
                                    className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg bg-indigo-500 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-600 transition-colors whitespace-nowrap"
                                  >
                                    <Download className="h-3 w-3" />
                                    Unduh
                                  </a>
                                </div>
                              ))}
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
        ) : (
          <div className="rounded-xl border border-slate-200/70 bg-[#FAF9F6] px-3 py-2 text-xs text-slate-500">
            Folder desain belum tersedia
          </div>
        )}

        {/* Overall Progress Bar (Sky to Mint Soft Pastel Gradient) */}
        <div className="pt-1">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="font-semibold text-slate-600">Progress Keseluruhan</span>
            <span className="font-mono font-bold text-slate-800 tabular-nums">
              {order.progressPercent}%
            </span>
          </div>
          <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(0, order.progressPercent))}%` }}
            />
          </div>
        </div>

        {/* Dynamic Embroidery Point Tasks Section */}
        <div className="pt-2 border-t border-slate-100 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-500">
              Task Titik Bordir ({order.points.length})
            </p>
            <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
              {completedTasksCount}/{order.points.length} selesai
            </span>
          </div>

          {order.points.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-[#FAF9F6] px-3 py-3 text-xs text-slate-500">
              Belum ada task titik bordir pada SPK ini.
            </div>
          ) : !session.isHead && !isCompleted ? (
            /* OPERATOR MOBILE-FIRST INTERACTIVE TASK PROGRESS CONTROLS */
            <div className="space-y-2.5">
              {order.points.map((task) => {
                const currentCount = Math.round(Number(task.doneQty ?? 0));
                const isPointDone = currentCount >= task.targetQty;
                const isSaving = savingPointId === task.id;
                const draftValue = draftCounts[task.id];
                const displayValue = draftValue !== undefined ? draftValue : String(currentCount);
                const pointPct = Math.min(
                  100,
                  Math.round((currentCount / Math.max(1, task.targetQty)) * 100)
                );
                const statusStyle = TASK_STATUS_STYLES[task.status];

                return (
                  <div
                    key={task.id}
                    className={`rounded-xl border p-3 transition-colors ${
                      isPointDone
                        ? 'border-emerald-200 bg-emerald-50/50'
                        : 'border-slate-200/80 bg-[#FAF9F6]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm font-bold text-slate-800 flex items-center gap-1.5 truncate">
                          {isPointDone && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />}
                          <span className="truncate">{task.name}</span>
                        </span>
                        <span
                          className={`inline-flex shrink-0 items-center rounded-lg px-2 py-0.5 text-[11px] font-bold ${statusStyle.badge}`}
                        >
                          {statusStyle.label}
                        </span>
                      </div>
                      <span className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
                        {currentCount.toLocaleString('id-ID')} / {task.targetQty.toLocaleString('id-ID')} pcs ({pointPct}%)
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-1.5 flex-1 min-w-[140px]">
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={task.targetQty}
                          value={displayValue}
                          disabled={isSaving}
                          onChange={(e) =>
                            setDraftCounts((prev) => ({ ...prev, [task.id]: e.target.value }))
                          }
                          onBlur={() => {
                            if (draftValue !== undefined) {
                              const parsed = Number(draftValue);
                              if (Number.isFinite(parsed) && parsed !== currentCount) {
                                void handleCommitPoint(task, parsed);
                              } else {
                                setDraftCounts((prev) => {
                                  const next = { ...prev };
                                  delete next[task.id];
                                  return next;
                                });
                              }
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.currentTarget.blur();
                            }
                          }}
                          aria-label={`Jumlah selesai titik ${task.name}`}
                          className="w-24 min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-center font-mono text-sm font-semibold tabular-nums text-slate-800 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                        />
                        {draftValue !== undefined && Number(draftValue) !== currentCount && (
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => void handleCommitPoint(task, Number(draftValue))}
                            className="min-h-[44px] px-3 rounded-xl bg-indigo-500 text-white text-xs font-semibold hover:bg-indigo-600 transition-colors cursor-pointer"
                          >
                            Simpan
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isSaving || isPointDone}
                          onClick={() => void handleCommitPoint(task, currentCount + 10)}
                          className="min-h-[44px] min-w-[58px] rounded-xl border border-indigo-200 bg-indigo-50 px-3 text-sm font-bold text-indigo-700 hover:bg-indigo-100 active:scale-[0.98] transition-all disabled:opacity-40 cursor-pointer tabular-nums"
                        >
                          +10
                        </button>
                        <button
                          type="button"
                          disabled={isSaving || isPointDone}
                          onClick={() => void handleCommitPoint(task, task.targetQty)}
                          className="min-h-[44px] inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-white hover:bg-emerald-600 active:scale-[0.98] transition-all disabled:opacity-40 cursor-pointer whitespace-nowrap"
                        >
                          <Check className="h-4 w-4" />
                          Selesai Penuh
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            /* COMPACT TASK SUMMARY LIST (KEPALA DIVISI OR ARCHIVED SPK) */
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {order.points.map((task) => {
                const done = Math.round(Number(task.doneQty ?? 0));
                const pct = Math.min(100, Math.round((done / Math.max(1, task.targetQty)) * 100));
                const pointDone = done >= task.targetQty;
                const statusStyle = TASK_STATUS_STYLES[task.status];

                return (
                  <div
                    key={task.id}
                    className={`rounded-xl px-3 py-2.5 flex flex-col gap-1.5 border ${
                      pointDone
                        ? 'border-emerald-200/70 bg-emerald-50/40'
                        : 'border-slate-200/60 bg-[#FAF9F6]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-700 truncate" title={task.name}>
                        {task.name}
                      </span>
                      <span
                        className={`inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold ${statusStyle.badge}`}
                      >
                        {statusStyle.label}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          pointDone ? 'text-emerald-700' : 'text-slate-600'
                        }`}
                      >
                        {done.toLocaleString('id-ID')} / {task.targetQty.toLocaleString('id-ID')} pcs
                      </span>
                      <span className="font-mono text-slate-500 tabular-nums">{pct}%</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/70">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Card Footer Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenActivityLog(order)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <History className="h-3.5 w-3.5 text-indigo-500" />
            Riwayat
          </button>

          {!isCompleted && !order.isHold && (
            <button
              type="button"
              onClick={() => onOpenHoldModal(order)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              Laporkan Kendala
            </button>
          )}
        </div>

        {session.isHead && (
          <div className="flex items-center gap-1.5">
            {onEdit && (
              <button
                type="button"
                onClick={() => onEdit(order)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 transition-colors cursor-pointer"
              >
                <Edit3 className="h-3.5 w-3.5" />
                Edit / Pindah
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => onDelete(order)}
                aria-label={`Hapus SPK ${order.noSpk}`}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
};
