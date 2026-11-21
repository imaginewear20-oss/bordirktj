import React from 'react';
import { Palette, Ruler, X } from 'lucide-react';
import { WorkOrder } from '../types/embroidery';

interface DesignPreviewModalProps {
  order: WorkOrder | null;
  onClose: () => void;
}

export const DesignPreviewModal: React.FC<DesignPreviewModalProps> = ({ order, onClose }) => {
  if (!order || !order.designImage) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-800 truncate">{order.namaSpk}</h3>
            <p className="text-xs font-mono text-slate-500">{order.noSpk} · Referensi Desain</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup preview"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="bg-[#FAF9F6] flex items-center justify-center p-4 max-h-[65dvh] overflow-auto">
          <img
            src={order.designImage}
            alt={`Referensi desain ${order.namaSpk}`}
            referrerPolicy="no-referrer"
            className="max-h-[58dvh] w-auto rounded-xl object-contain border border-slate-200 bg-white"
          />
        </div>

        <div className="px-5 py-4 space-y-2 text-xs text-slate-600 bg-white border-t border-slate-100">
          {order.kodeBenang && (
            <div className="flex items-start gap-2">
              <Palette className="h-4 w-4 shrink-0 text-indigo-500 mt-0.5" />
              <span>
                <strong className="text-slate-800">Kode Benang:</strong> {order.kodeBenang}
              </span>
            </div>
          )}
          {order.jarakBordir && (
            <div className="flex items-start gap-2">
              <Ruler className="h-4 w-4 shrink-0 text-indigo-500 mt-0.5" />
              <span>
                <strong className="text-slate-800">Jarak Bordir:</strong> {order.jarakBordir}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
