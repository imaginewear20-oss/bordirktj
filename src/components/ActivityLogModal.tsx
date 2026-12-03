import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  FileEdit,
  FileUp,
  FileX2,
  History,
  Link2,
  PlusCircle,
  TrendingUp,
  X,
} from 'lucide-react';
import { ActivityActionType, ActivityLog, WorkOrder } from '../types/embroidery';
import { subscribeActivityLogs } from '../lib/workOrderService';

interface ActivityLogModalProps {
  order: WorkOrder | null;
  onClose: () => void;
}

function formatLogTime(log: ActivityLog): string {
  if (!log.createdAt) return 'Baru saja';
  const d = log.createdAt.toDate();
  return d.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getActionMeta(actionType: ActivityActionType) {
  switch (actionType) {
    case 'created':
      return { icon: PlusCircle, bg: 'bg-indigo-100 text-indigo-700', label: 'SPK Dibuat' };
    case 'transferred':
      return { icon: ArrowRightLeft, bg: 'bg-violet-100 text-violet-700', label: 'Pindah Cabang' };
    case 'progress':
      return { icon: TrendingUp, bg: 'bg-sky-100 text-sky-700', label: 'Update Progress' };
    case 'hold':
      return { icon: AlertTriangle, bg: 'bg-rose-100 text-rose-700', label: 'Kendala / Hold' };
    case 'resolved':
      return { icon: CheckCircle2, bg: 'bg-emerald-100 text-emerald-700', label: 'Kendala Selesai' };
    case 'completed':
      return { icon: CheckCircle2, bg: 'bg-emerald-100 text-emerald-800', label: 'Selesai 100%' };
    case 'file_uploaded':
      return { icon: FileUp, bg: 'bg-teal-100 text-teal-700', label: 'File Bordir Diunggah' };
    case 'file_deleted':
      return { icon: FileX2, bg: 'bg-rose-100 text-rose-700', label: 'File Bordir Dihapus' };
    case 'drive_link_updated':
      return { icon: Link2, bg: 'bg-sky-100 text-sky-700', label: 'Link Google Drive' };
    default:
      return { icon: FileEdit, bg: 'bg-slate-100 text-slate-700', label: 'Diperbarui' };
  }
}

export const ActivityLogModal: React.FC<ActivityLogModalProps> = ({ order, onClose }) => {
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!order) return;
    setLoading(true);
    setError('');
    const unsub = subscribeActivityLogs(
      order.id,
      (items) => {
        setLogs(items);
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      }
    );
    return () => unsub();
  }, [order]);

  if (!order) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-xs sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[85dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700">
              <History className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-800 truncate">Riwayat Aktivitas SPK</h3>
              <p className="text-xs text-slate-500 truncate">
                {order.noSpk} · {order.namaSpk}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto px-6 py-5 flex-1">
          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-16 rounded-xl bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
              Gagal memuat riwayat aktivitas.
            </div>
          ) : logs.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Belum ada catatan aktivitas pada SPK ini.
            </div>
          ) : (
            <ol className="space-y-4">
              {logs.map((log) => {
                const meta = getActionMeta(log.actionType);
                const Icon = meta.icon;
                return (
                  <li key={log.id} className="flex items-start gap-3">
                    <div
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${meta.bg}`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="flex-1 min-w-0 border-b border-slate-100 pb-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-slate-800">{log.actorRole}</span>
                        <span className="inline-flex items-center gap-1 text-slate-400 tabular-nums">
                          <Clock className="h-3 w-3" />
                          {formatLogTime(log)}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-slate-600 leading-relaxed">{log.message}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
};
