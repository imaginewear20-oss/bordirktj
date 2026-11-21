import React, { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, X } from 'lucide-react';
import { HOLD_REASON_PRESETS, VALIDATION_LIMITS, WorkOrder } from '../types/embroidery';

interface HoldReportModalProps {
  order: WorkOrder | null;
  onClose: () => void;
  onSubmit: (order: WorkOrder, reason: string) => Promise<void>;
}

export const HoldReportModal: React.FC<HoldReportModalProps> = ({
  order,
  onClose,
  onSubmit,
}) => {
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (order) {
      setReason(order.holdReason || '');
      setError('');
    }
  }, [order]);

  if (!order) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) {
      setError('Pilih atau tulis alasan kendala terlebih dahulu.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await onSubmit(order, reason.trim());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal melaporkan kendala.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-xs sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-rose-200 p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-800">Laporkan Kendala / Hold</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {order.noSpk} · {order.namaSpk}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <span className="block text-xs font-semibold text-slate-700 mb-2">
              Pilih Cepat Penyebab Kendala
            </span>
            <div className="flex flex-wrap gap-2">
              {HOLD_REASON_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setReason(preset);
                    setError('');
                  }}
                  className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    reason === preset
                      ? 'border-rose-400 bg-rose-100 text-rose-800'
                      : 'border-slate-200 bg-[#FAF9F6] text-slate-700 hover:bg-rose-50'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="hold-reason" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Detail Keterangan Kendala <span className="text-rose-500">*</span>
            </label>
            <textarea
              id="hold-reason"
              rows={3}
              maxLength={VALIDATION_LIMITS.holdReasonMax}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setError('');
              }}
              placeholder="Contoh: Benang warna Gold #118 habis, butuh restock 2 cones"
              className="w-full rounded-xl border border-slate-200 bg-[#FAF9F6] p-3 text-sm text-slate-800 focus:border-rose-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-100"
            />
          </div>

          {error && <p className="text-xs font-medium text-rose-600">{error}</p>}

          <div className="flex items-center justify-end gap-2.5 pt-2 pb-safe">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="min-h-[44px] rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-rose-500 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-600 transition-colors cursor-pointer disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Tandai Kendala / Hold
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
