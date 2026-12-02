import React, { useEffect, useRef, useState } from 'react';
import { Check, ImagePlus, Link2, Loader2, Trash2, Upload, X } from 'lucide-react';
import {
  ALL_BRANCHES,
  BranchName,
  DstStatus,
  EMBROIDERY_POINTS,
  EmbroideryPoint,
  PriorityLevel,
  VALIDATION_LIMITS,
  WorkOrder,
  WorkOrderFormInput,
} from '../types/embroidery';
import { compressImageToBase64 } from '../lib/imageUtils';

interface SpkFormModalProps {
  isOpen: boolean;
  editingOrder: WorkOrder | null;
  onClose: () => void;
  onSubmit: (data: WorkOrderFormInput, editingOrder: WorkOrder | null) => Promise<void>;
}

function getDefaultDeadline(): string {
  const d = new Date();
  d.setDate(d.getDate() + 3);
  return d.toISOString().slice(0, 10);
}

export const SpkFormModal: React.FC<SpkFormModalProps> = ({
  isOpen,
  editingOrder,
  onClose,
  onSubmit,
}) => {
  const [noSpk, setNoSpk] = useState('');
  const [namaSpk, setNamaSpk] = useState('');
  const [branch, setBranch] = useState<BranchName>('Bordir KTJ');
  const [targetQty, setTargetQty] = useState<string>('100');
  const [jenisBordir, setJenisBordir] = useState('');
  const [jarakBordir, setJarakBordir] = useState('');
  const [deadline, setDeadline] = useState(getDefaultDeadline());
  const [priority, setPriority] = useState<PriorityLevel>('Normal');
  const [dstStatus, setDstStatus] = useState<DstStatus>('Ready');
  const [kodeBenang, setKodeBenang] = useState('');
  const [designImage, setDesignImage] = useState('');
  const [imageMode, setImageMode] = useState<'upload' | 'url'>('upload');
  const [activePoints, setActivePoints] = useState<EmbroideryPoint[]>(['Dada Kiri']);

  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    if (editingOrder) {
      setNoSpk(editingOrder.noSpk);
      setNamaSpk(editingOrder.namaSpk);
      setBranch(editingOrder.branch);
      setTargetQty(String(editingOrder.targetQty));
      setJenisBordir(editingOrder.jenisBordir);
      setJarakBordir(editingOrder.jarakBordir);
      setDeadline(editingOrder.deadline);
      setPriority(editingOrder.priority);
      setDstStatus(editingOrder.dstStatus);
      setKodeBenang(editingOrder.kodeBenang);
      setDesignImage(editingOrder.designImage);
      setImageMode(editingOrder.designImage.startsWith('http') ? 'url' : 'upload');
      setActivePoints(
        editingOrder.activePoints.length > 0 ? editingOrder.activePoints : ['Dada Kiri']
      );
    } else {
      setNoSpk('');
      setNamaSpk('');
      setBranch('Bordir KTJ');
      setTargetQty('100');
      setJenisBordir('');
      setJarakBordir('');
      setDeadline(getDefaultDeadline());
      setPriority('Normal');
      setDstStatus('Ready');
      setKodeBenang('');
      setDesignImage('');
      setImageMode('upload');
      setActivePoints(['Dada Kiri']);
    }
  }, [isOpen, editingOrder]);

  if (!isOpen) return null;

  const togglePoint = (pt: EmbroideryPoint) => {
    setActivePoints((prev) =>
      prev.includes(pt) ? prev.filter((item) => item !== pt) : [...prev, pt]
    );
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setCompressing(true);
    try {
      const compressed = await compressImageToBase64(file);
      setDesignImage(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses gambar.');
    } finally {
      setCompressing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const parsedQty = Math.round(Number(targetQty));
    if (!noSpk.trim() || !namaSpk.trim() || !jenisBordir.trim()) {
      setError('Mohon lengkapi No. SPK, Nama SPK, dan Jenis Bordir.');
      return;
    }
    if (!Number.isFinite(parsedQty) || parsedQty < 1 || parsedQty > VALIDATION_LIMITS.targetQtyMax) {
      setError('Target Qty harus berupa angka minimal 1 pcs.');
      return;
    }
    if (!VALIDATION_LIMITS.deadlinePattern.test(deadline)) {
      setError('Pilih tanggal deadline yang valid.');
      return;
    }
    if (activePoints.length === 0) {
      setError('Centang minimal satu titik bordir yang aktif.');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit(
        {
          noSpk: noSpk.trim(),
          namaSpk: namaSpk.trim(),
          branch,
          targetQty: parsedQty,
          jenisBordir: jenisBordir.trim(),
          jarakBordir: jarakBordir.trim(),
          deadline,
          priority,
          dstStatus,
          kodeBenang: kodeBenang.trim(),
          designImage: designImage.trim(),
          activePoints,
        },
        editingOrder
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan SPK.');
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
        className="w-full sm:max-w-2xl max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-800">
              {editingOrder ? 'Edit / Pindah Cabang SPK' : 'Tambah Work Order (SPK) Baru'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {editingOrder
                ? 'Perubahan cabang atau detail akan langsung sinkron ke operator.'
                : 'Lengkapi spesifikasi produksi dan centang titik bordir yang dikerjakan.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup form"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleFormSubmit} className="overflow-y-auto px-6 py-5 space-y-5">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
              {error}
            </div>
          )}

          {/* Row 1: No. SPK & Nama SPK */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="noSpk" className="block text-xs font-semibold text-slate-700 mb-1.5">
                No. SPK <span className="text-rose-500">*</span>
              </label>
              <input
                id="noSpk"
                type="text"
                required
                maxLength={VALIDATION_LIMITS.noSpkMax}
                value={noSpk}
                onChange={(e) => setNoSpk(e.target.value)}
                placeholder="SPK-2611-005"
                className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-[#FAF9F6] px-3.5 text-sm font-mono text-slate-800 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="namaSpk" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nama SPK / Pesanan <span className="text-rose-500">*</span>
              </label>
              <input
                id="namaSpk"
                type="text"
                required
                maxLength={VALIDATION_LIMITS.namaSpkMax}
                value={namaSpk}
                onChange={(e) => setNamaSpk(e.target.value)}
                placeholder="Seragam Kemeja PDH PT Maju Jaya"
                className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-[#FAF9F6] px-3.5 text-sm text-slate-800 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
            </div>
          </div>

          {/* Row 2: Cabang Tujuan, Target Qty, Deadline */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="branch" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Cabang Tujuan <span className="text-rose-500">*</span>
              </label>
              <select
                id="branch"
                value={branch}
                onChange={(e) => setBranch(e.target.value as BranchName)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-[#FAF9F6] px-3 text-sm font-medium text-slate-800 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
              >
                {ALL_BRANCHES.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="targetQty" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Target Qty (pcs) <span className="text-rose-500">*</span>
              </label>
              <input
                id="targetQty"
                type="number"
                min={1}
                max={VALIDATION_LIMITS.targetQtyMax}
                required
                value={targetQty}
                onChange={(e) => setTargetQty(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-[#FAF9F6] px-3.5 text-sm font-mono tabular-nums text-slate-800 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
            </div>
            <div>
              <label htmlFor="deadline" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Tanggal Deadline <span className="text-rose-500">*</span>
              </label>
              <input
                id="deadline"
                type="date"
                required
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-[#FAF9F6] px-3 text-sm font-mono text-slate-800 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
            </div>
          </div>

          {/* Row 3: Prioritas & Status File DST */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <span className="block text-xs font-semibold text-slate-700 mb-1.5">Prioritas</span>
              <div className="grid grid-cols-2 gap-2">
                {(['Normal', 'Urgent'] as PriorityLevel[]).map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setPriority(level)}
                    className={`min-h-[44px] rounded-xl border text-sm font-semibold transition-all cursor-pointer ${
                      priority === level
                        ? level === 'Urgent'
                          ? 'border-rose-300 bg-rose-100 text-rose-800'
                          : 'border-indigo-300 bg-indigo-100 text-indigo-800'
                        : 'border-slate-200 bg-[#FAF9F6] text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {level}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                Status File Film / DST
              </span>
              <div className="grid grid-cols-2 gap-2">
                {(['Ready', 'Belum Ready'] as DstStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setDstStatus(st)}
                    className={`min-h-[44px] rounded-xl border text-sm font-semibold transition-all cursor-pointer ${
                      dstStatus === st
                        ? st === 'Ready'
                          ? 'border-emerald-300 bg-emerald-100 text-emerald-800'
                          : 'border-amber-300 bg-amber-100 text-amber-800'
                        : 'border-slate-200 bg-[#FAF9F6] text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Row 4: Jenis Bordir & Jarak Bordir */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="jenisBordir" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Jenis Bordir <span className="text-rose-500">*</span>
              </label>
              <input
                id="jenisBordir"
                type="text"
                required
                maxLength={VALIDATION_LIMITS.jenisBordirMax}
                value={jenisBordir}
                onChange={(e) => setJenisBordir(e.target.value)}
                placeholder="Bordir Komputer / Timbul 3D / Badge"
                className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-[#FAF9F6] px-3.5 text-sm text-slate-800 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
            </div>
            <div>
              <label htmlFor="jarakBordir" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Keterangan Jarak Bordir
              </label>
              <input
                id="jarakBordir"
                type="text"
                maxLength={VALIDATION_LIMITS.jarakBordirMax}
                value={jarakBordir}
                onChange={(e) => setJarakBordir(e.target.value)}
                placeholder="Misal: 2cm di atas saku kiri"
                className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-[#FAF9F6] px-3.5 text-sm text-slate-800 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
            </div>
          </div>

          {/* Row 5: Catatan Kode Benang */}
          <div>
            <label htmlFor="kodeBenang" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Catatan Kode Benang
            </label>
            <input
              id="kodeBenang"
              type="text"
              maxLength={VALIDATION_LIMITS.kodeBenangMax}
              value={kodeBenang}
              onChange={(e) => setKodeBenang(e.target.value)}
              placeholder="Misal: Navy #402, Gold #118, Putih #001"
              className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-[#FAF9F6] px-3.5 text-sm text-slate-800 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
          </div>

          {/* Row 6: Checklist Titik Bordir Aktif */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-700">
                Checklist Titik Bordir Aktif <span className="text-rose-500">*</span>
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                {activePoints.length} dari {EMBROIDERY_POINTS.length} titik dipilih
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {EMBROIDERY_POINTS.map((point) => {
                const checked = activePoints.includes(point);
                return (
                  <button
                    key={point}
                    type="button"
                    onClick={() => togglePoint(point)}
                    className={`min-h-[44px] flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-sm font-medium transition-all cursor-pointer ${
                      checked
                        ? 'border-indigo-400 bg-indigo-50 text-indigo-900'
                        : 'border-slate-200 bg-[#FAF9F6] text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                        checked
                          ? 'border-indigo-500 bg-indigo-500 text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {checked && <Check className="h-3.5 w-3.5" />}
                    </span>
                    <span className="truncate">{point}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Row 7: Referensi Desain (Upload Base64 or URL) */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-semibold text-slate-700">Referensi Desain</span>
              <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setImageMode('upload')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                    imageMode === 'upload' ? 'bg-white text-slate-800 shadow-2xs' : 'text-slate-500'
                  }`}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Upload Foto
                </button>
                <button
                  type="button"
                  onClick={() => setImageMode('url')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                    imageMode === 'url' ? 'bg-white text-slate-800 shadow-2xs' : 'text-slate-500'
                  }`}
                >
                  <Link2 className="h-3.5 w-3.5" />
                  URL Gambar
                </button>
              </div>
            </div>

            {imageMode === 'upload' ? (
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={compressing}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-dashed border-indigo-300 bg-indigo-50/50 px-4 py-2.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 transition-colors cursor-pointer disabled:opacity-60"
                >
                  {compressing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Mengompres gambar...
                    </>
                  ) : (
                    <>
                      <ImagePlus className="h-4 w-4" />
                      Pilih Foto Desain (Kompres Otomatis)
                    </>
                  )}
                </button>
                <span className="text-xs text-slate-500">
                  Otomatis dikompres ke Base64 ringan untuk Firestore.
                </span>
              </div>
            ) : (
              <input
                type="url"
                value={designImage.startsWith('data:') ? '' : designImage}
                onChange={(e) => setDesignImage(e.target.value)}
                placeholder="https://contoh.com/desain-bordir.jpg"
                className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-[#FAF9F6] px-3.5 text-sm text-slate-800 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
            )}

            {designImage && (
              <div className="mt-3 flex items-center gap-3 rounded-xl border border-slate-200 bg-[#FAF9F6] p-2.5">
                <img
                  src={designImage}
                  alt="Preview referensi desain"
                  referrerPolicy="no-referrer"
                  className="h-16 w-16 rounded-lg object-cover border border-slate-200 bg-white"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold text-slate-700">Preview Referensi Desain</p>
                  <p className="text-xs text-slate-500 truncate">
                    {designImage.startsWith('data:')
                      ? `Foto terkompresi (~${Math.round(designImage.length / 1024)} KB)`
                      : designImage}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDesignImage('')}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Hapus
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100 pb-safe">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || compressing}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-600 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {editingOrder ? 'Simpan Perubahan' : 'Simpan SPK Baru'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
