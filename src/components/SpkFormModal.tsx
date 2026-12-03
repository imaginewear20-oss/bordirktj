import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ImagePlus,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ALL_BRANCHES,
  BranchName,
  DstStatus,
  PRESET_EMBROIDERY_POINTS,
  PresetEmbroideryPoint,
  PriorityLevel,
  VALIDATION_LIMITS,
  WorkOrder,
  WorkOrderFormInput,
} from '../types/embroidery';
import { compressImageToBase64 } from '../lib/imageUtils';
import {
  findCanonicalPresetPoint,
  generatePointTaskId,
  normalizePointNameKey,
} from '../lib/workOrderService';
import { ConfirmModal } from './ConfirmModal';

interface SpkFormModalProps {
  isOpen: boolean;
  editingOrder: WorkOrder | null;
  onClose: () => void;
  onSubmit: (data: WorkOrderFormInput, editingOrder: WorkOrder | null) => Promise<void>;
}

interface DraftPointItem {
  id: string;
  name: string;
  targetQty: string;
  doneQty: number;
  hasCustomTarget: boolean;
  isPreset: boolean;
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

  // Unified embroidery point tasks state (preset chips + manual input)
  const [points, setPoints] = useState<DraftPointItem[]>([]);
  const [newPointName, setNewPointName] = useState('');
  const [newPointTarget, setNewPointTarget] = useState('');
  const [pointInputError, setPointInputError] = useState('');
  const [confirmDeletePoint, setConfirmDeletePoint] = useState<DraftPointItem | null>(null);

  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const newPointInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setPointInputError('');
    setNewPointName('');
    setNewPointTarget('');
    setConfirmDeletePoint(null);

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
      setPoints(
        editingOrder.points.map((pt) => {
          const canonicalPreset = findCanonicalPresetPoint(pt.name);
          return {
            id: pt.id,
            name: canonicalPreset ?? pt.name,
            targetQty: String(pt.targetQty),
            doneQty: pt.doneQty,
            hasCustomTarget: pt.targetQty !== editingOrder.targetQty,
            isPreset: canonicalPreset !== null,
          };
        })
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
      setPoints([]);
    }
  }, [isOpen, editingOrder]);

  if (!isOpen) return null;

  const parsedSpkQty = Math.max(1, Math.round(Number(targetQty) || 1));

  const handleSpkTargetQtyChange = (nextVal: string) => {
    setTargetQty(nextVal);
    const nextNum = Math.round(Number(nextVal));
    if (Number.isFinite(nextNum) && nextNum >= 1) {
      setPoints((prev) =>
        prev.map((pt) =>
          pt.hasCustomTarget ? pt : { ...pt, targetQty: String(nextNum) }
        )
      );
    }
  };

  const handleTogglePresetPoint = (presetName: PresetEmbroideryPoint) => {
    setPointInputError('');
    const presetKey = normalizePointNameKey(presetName);
    const existingItem = points.find((pt) => normalizePointNameKey(pt.name) === presetKey);

    if (existingItem) {
      // Unselect: require confirmation if this point already has progress
      if (existingItem.doneQty > 0) {
        setConfirmDeletePoint(existingItem);
        return;
      }
      setPoints((prev) => prev.filter((item) => item.id !== existingItem.id));
      return;
    }

    if (points.length >= VALIDATION_LIMITS.maxPointsPerSpk) {
      setPointInputError(`Maksimal ${VALIDATION_LIMITS.maxPointsPerSpk} titik bordir per SPK.`);
      return;
    }

    setPoints((prev) => [
      ...prev,
      {
        id: generatePointTaskId(),
        name: presetName,
        targetQty: String(parsedSpkQty),
        doneQty: 0,
        hasCustomTarget: false,
        isPreset: true,
      },
    ]);
  };

  const handleAddManualPoint = () => {
    setPointInputError('');
    const trimmedName = newPointName.trim().slice(0, VALIDATION_LIMITS.pointNameMax);
    if (!trimmedName) {
      setPointInputError('Ketik nama titik bordir lainnya terlebih dahulu (contoh: Ban Lengan).');
      newPointInputRef.current?.focus();
      return;
    }

    if (points.length >= VALIDATION_LIMITS.maxPointsPerSpk) {
      setPointInputError(`Maksimal ${VALIDATION_LIMITS.maxPointsPerSpk} titik bordir per SPK.`);
      return;
    }

    const candidateKey = normalizePointNameKey(trimmedName);
    const duplicate = points.find((pt) => normalizePointNameKey(pt.name) === candidateKey);
    if (duplicate) {
      setPointInputError(`Titik "${duplicate.name}" sudah ada di daftar SPK ini.`);
      newPointInputRef.current?.focus();
      return;
    }

    const customTargetRaw = newPointTarget.trim();
    const hasCustom = customTargetRaw.length > 0;
    const resolvedTarget = hasCustom ? Math.round(Number(customTargetRaw)) : parsedSpkQty;

    if (
      !Number.isFinite(resolvedTarget) ||
      resolvedTarget < VALIDATION_LIMITS.targetQtyMin ||
      resolvedTarget > VALIDATION_LIMITS.targetQtyMax
    ) {
      setPointInputError('Target qty titik harus berupa angka minimal 1 pcs.');
      return;
    }

    const canonicalPreset = findCanonicalPresetPoint(trimmedName);

    setPoints((prev) => [
      ...prev,
      {
        id: generatePointTaskId(),
        name: canonicalPreset ?? trimmedName,
        targetQty: String(resolvedTarget),
        doneQty: 0,
        hasCustomTarget: hasCustom && resolvedTarget !== parsedSpkQty,
        isPreset: canonicalPreset !== null,
      },
    ]);
    setNewPointName('');
    setNewPointTarget('');
    newPointInputRef.current?.focus();
  };

  const handleRenameManualPoint = (id: string, nextName: string) => {
    setPointInputError('');
    setPoints((prev) =>
      prev.map((pt) => (pt.id === id && !pt.isPreset ? { ...pt, name: nextName } : pt))
    );
  };

  const handleChangePointTarget = (id: string, nextTarget: string) => {
    setPointInputError('');
    setPoints((prev) =>
      prev.map((pt) =>
        pt.id === id
          ? {
              ...pt,
              targetQty: nextTarget,
              hasCustomTarget: Number(nextTarget) !== parsedSpkQty,
            }
          : pt
      )
    );
  };

  const handleSyncAllTargetsToSpk = () => {
    setPoints((prev) =>
      prev.map((pt) => ({
        ...pt,
        targetQty: String(parsedSpkQty),
        hasCustomTarget: false,
      }))
    );
  };

  const handleRequestDeletePoint = (pt: DraftPointItem) => {
    setPointInputError('');
    if (pt.doneQty > 0) {
      setConfirmDeletePoint(pt);
      return;
    }
    setPoints((prev) => prev.filter((item) => item.id !== pt.id));
  };

  const handleConfirmDeletePoint = () => {
    if (!confirmDeletePoint) return;
    setPoints((prev) => prev.filter((item) => item.id !== confirmDeletePoint.id));
    setConfirmDeletePoint(null);
  };

  const hasDifferentPointTarget = points.some((pt) => Number(pt.targetQty) !== parsedSpkQty);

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
    setPointInputError('');

    const parsedQty = Math.round(Number(targetQty));
    if (!noSpk.trim() || !namaSpk.trim() || !jenisBordir.trim()) {
      setError('Mohon lengkapi No. SPK, Nama SPK, dan Jenis Bordir.');
      return;
    }
    if (!Number.isFinite(parsedQty) || parsedQty < 1 || parsedQty > VALIDATION_LIMITS.targetQtyMax) {
      setError('Target Qty SPK harus berupa angka minimal 1 pcs.');
      return;
    }
    if (!VALIDATION_LIMITS.deadlinePattern.test(deadline)) {
      setError('Pilih tanggal deadline yang valid.');
      return;
    }

    if (points.length === 0) {
      setError('Pilih minimal satu titik bordir tetap atau tambahkan titik bordir manual.');
      return;
    }

    // Validate all point items (non-empty, no case-insensitive duplicates, valid target >= 1)
    const seenKeys = new Set<string>();
    const preparedPoints: WorkOrderFormInput['points'] = [];

    for (let i = 0; i < points.length; i++) {
      const pt = points[i];
      const trimmed = pt.name.trim().slice(0, VALIDATION_LIMITS.pointNameMax);
      if (!trimmed) {
        setError(`Nama titik bordir ke-${i + 1} tidak boleh kosong.`);
        return;
      }

      const canonicalPreset = findCanonicalPresetPoint(trimmed);
      const cleanName = canonicalPreset ?? trimmed;
      const key = normalizePointNameKey(cleanName);
      if (seenKeys.has(key)) {
        setError(`Titik bordir "${cleanName}" sudah ada. Setiap titik harus memiliki nama berbeda.`);
        return;
      }
      seenKeys.add(key);

      const ptTarget = Math.round(Number(pt.targetQty));
      if (!Number.isFinite(ptTarget) || ptTarget < 1 || ptTarget > VALIDATION_LIMITS.targetQtyMax) {
        setError(`Target qty untuk titik "${cleanName}" harus berupa angka minimal 1 pcs.`);
        return;
      }

      preparedPoints.push({
        id: pt.id,
        name: cleanName,
        targetQty: ptTarget,
        doneQty: pt.doneQty,
      });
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
          points: preparedPoints,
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
    <>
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
                  ? 'Perubahan cabang, detail, atau titik bordir akan langsung sinkron ke operator.'
                  : 'Lengkapi spesifikasi produksi lalu pilih atau tambahkan titik bordir sebagai task.'}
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
                  Target Qty SPK (pcs) <span className="text-rose-500">*</span>
                </label>
                <input
                  id="targetQty"
                  type="number"
                  min={1}
                  max={VALIDATION_LIMITS.targetQtyMax}
                  required
                  value={targetQty}
                  onChange={(e) => handleSpkTargetQtyChange(e.target.value)}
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

            {/* Row 6: Preset Chips + Manual Input + Unified Task List */}
            <div className="rounded-2xl border border-slate-200/90 bg-[#FAF9F6] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-bold text-slate-800">
                    Pilihan Titik Bordir <span className="text-rose-500">*</span>
                  </span>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Pilih dari daftar titik tetap di bawah atau tambahkan titik lainnya secara manual.
                  </p>
                </div>
                <span className="inline-flex items-center rounded-xl bg-indigo-100 px-2.5 py-1 text-xs font-bold text-indigo-800 tabular-nums">
                  {points.length} titik dipilih
                </span>
              </div>

              {/* 6A: Preset Selectable Chips */}
              <div className="space-y-2">
                <span className="block text-[11px] font-semibold text-slate-600">
                  Titik Bordir Tetap (klik untuk pilih / batal)
                </span>
                <div className="flex flex-wrap gap-2">
                  {PRESET_EMBROIDERY_POINTS.map((preset) => {
                    const presetKey = normalizePointNameKey(preset);
                    const isSelected = points.some(
                      (pt) => normalizePointNameKey(pt.name) === presetKey
                    );
                    return (
                      <button
                        key={preset}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => handleTogglePresetPoint(preset)}
                        className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer active:scale-[0.98] ${
                          isSelected
                            ? 'border-indigo-400 bg-indigo-100 text-indigo-900 shadow-2xs'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-200 hover:bg-indigo-50/50'
                        }`}
                      >
                        {isSelected ? (
                          <Check className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                        ) : (
                          <Plus className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        )}
                        <span>{preset}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 6B: Manual Input "Titik bordir lainnya" */}
              <div className="space-y-1.5 pt-2 border-t border-slate-200/70">
                <label
                  htmlFor="manualPointInput"
                  className="block text-[11px] font-semibold text-slate-600"
                >
                  Titik bordir lainnya
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="manualPointInput"
                    ref={newPointInputRef}
                    type="text"
                    maxLength={VALIDATION_LIMITS.pointNameMax}
                    value={newPointName}
                    onChange={(e) => {
                      setNewPointName(e.target.value);
                      if (pointInputError) setPointInputError('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddManualPoint();
                      }
                    }}
                    placeholder="Contoh: Ban Lengan, Kerah, Pundak..."
                    className="flex-1 min-h-[44px] rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                  />
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={VALIDATION_LIMITS.targetQtyMax}
                      value={newPointTarget}
                      onChange={(e) => {
                        setNewPointTarget(e.target.value);
                        if (pointInputError) setPointInputError('');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddManualPoint();
                        }
                      }}
                      placeholder={`Target (${parsedSpkQty})`}
                      title="Target pcs khusus titik ini (kosongkan untuk ikuti target SPK)"
                      aria-label="Target qty titik bordir lainnya"
                      className="w-28 sm:w-32 min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-sm font-mono tabular-nums text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                    />
                    <button
                      type="button"
                      onClick={handleAddManualPoint}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-600 active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Plus className="h-4 w-4" />
                      Tambah Titik
                    </button>
                  </div>
                </div>

                {pointInputError && (
                  <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                    <span>{pointInputError}</span>
                  </div>
                )}
              </div>

              {/* 6C: Unified Selected Task List "Titik Bordir SPK Ini" */}
              <div className="space-y-2 pt-2 border-t border-slate-200/70">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700">
                    Titik Bordir SPK Ini ({points.length})
                  </span>
                  {hasDifferentPointTarget && (
                    <button
                      type="button"
                      onClick={handleSyncAllTargetsToSpk}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 transition-colors cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Samakan semua target ke {parsedSpkQty} pcs
                    </button>
                  )}
                </div>

                {points.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-white/70 px-4 py-5 text-center text-xs text-slate-500">
                    Belum ada titik bordir dipilih. Klik chip titik tetap di atas atau tambahkan
                    melalui kolom <strong className="text-slate-700">Titik bordir lainnya</strong>.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {points.map((pt, index) => (
                      <div
                        key={pt.id}
                        className="rounded-xl border border-slate-200 bg-white p-2.5 flex flex-col sm:flex-row sm:items-center gap-2"
                      >
                        <div className="flex items-center gap-2 flex-1 min-w-0">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 font-mono text-xs font-bold text-slate-600 tabular-nums">
                            {index + 1}
                          </span>
                          {pt.isPreset ? (
                            <div className="flex-1 min-w-0 min-h-[40px] flex items-center justify-between gap-2 rounded-lg border border-indigo-100 bg-indigo-50/40 px-3">
                              <span className="text-sm font-semibold text-slate-800 truncate">
                                {pt.name}
                              </span>
                              <span className="shrink-0 rounded-md bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                                Tetap
                              </span>
                            </div>
                          ) : (
                            <input
                              type="text"
                              maxLength={VALIDATION_LIMITS.pointNameMax}
                              value={pt.name}
                              onChange={(e) => handleRenameManualPoint(pt.id, e.target.value)}
                              aria-label={`Nama titik ${index + 1}`}
                              placeholder="Nama titik bordir"
                              className="flex-1 min-w-0 min-h-[40px] rounded-lg border border-slate-200 bg-[#FAF9F6] px-3 text-sm font-semibold text-slate-800 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
                            />
                          )}
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-2 pl-9 sm:pl-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-medium text-slate-500">Target:</span>
                            <input
                              type="number"
                              min={1}
                              max={VALIDATION_LIMITS.targetQtyMax}
                              value={pt.targetQty}
                              onChange={(e) => handleChangePointTarget(pt.id, e.target.value)}
                              aria-label={`Target qty titik ${pt.name}`}
                              className="w-20 min-h-[40px] rounded-lg border border-slate-200 bg-[#FAF9F6] px-2.5 text-center font-mono text-xs font-semibold tabular-nums text-slate-800 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
                            />
                            <span className="text-[11px] text-slate-500">pcs</span>
                          </div>

                          {pt.doneQty > 0 && (
                            <span
                              className="inline-flex items-center rounded-lg bg-emerald-100 px-2 py-1 font-mono text-[11px] font-bold text-emerald-800 tabular-nums whitespace-nowrap"
                              title="Progress yang sudah dikerjakan operator"
                            >
                              Selesai: {pt.doneQty}
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={() => handleRequestDeletePoint(pt)}
                            aria-label={`Hapus titik ${pt.name}`}
                            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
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

      {/* Confirmation modal when deleting a point task that already has progress */}
      <ConfirmModal
        isOpen={!!confirmDeletePoint}
        title="Hapus Titik Bordir yang Sudah Berprogress?"
        description={
          confirmDeletePoint
            ? `Titik "${confirmDeletePoint.name}" sudah memiliki progress ${confirmDeletePoint.doneQty}/${confirmDeletePoint.targetQty} pcs. Jika dihapus dan SPK disimpan, data progress pada titik ini akan hilang.`
            : ''
        }
        confirmLabel="Ya, Hapus Titik"
        onConfirm={handleConfirmDeletePoint}
        onCancel={() => setConfirmDeletePoint(null)}
      />
    </>
  );
};
