import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ActivityActionType,
  ActivityLog,
  BranchName,
  EMBROIDERY_POINTS,
  EmbroideryPoint,
  VALIDATION_LIMITS,
  WorkOrder,
  WorkOrderFormInput,
} from '../types/embroidery';
import { db, handleFirestoreError, OperationType } from './firebase';

const WORK_ORDERS_COLLECTION = 'workOrders';

function generateSafeId(prefix: string): string {
  const randomPart = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${randomPart}`;
}

function clampString(val: string, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function sanitizeProgressMap(
  activePoints: EmbroideryPoint[],
  rawProgress: Partial<Record<EmbroideryPoint, number>>,
  targetQty: number
): Partial<Record<EmbroideryPoint, number>> {
  const sanitized: Partial<Record<EmbroideryPoint, number>> = {};
  for (const pt of activePoints) {
    if (EMBROIDERY_POINTS.includes(pt)) {
      const raw = Number(rawProgress[pt] ?? 0);
      const safeInt = Number.isFinite(raw) ? Math.round(raw) : 0;
      sanitized[pt] = Math.max(0, Math.min(targetQty, safeInt));
    }
  }
  return sanitized;
}

export function calculateProgressPercent(
  activePoints: EmbroideryPoint[],
  progress: Partial<Record<EmbroideryPoint, number>>,
  targetQty: number
): number {
  if (!activePoints.length || targetQty <= 0) return 0;
  let totalDone = 0;
  for (const pt of activePoints) {
    const val = Math.min(targetQty, Math.max(0, Math.round(Number(progress[pt] ?? 0))));
    totalDone += val;
  }
  const totalTarget = activePoints.length * targetQty;
  const pct = (totalDone / totalTarget) * 100;
  if (activePoints.every((pt) => (progress[pt] ?? 0) >= targetQty)) {
    return 100;
  }
  return Math.min(99, Math.max(0, Math.round(pct)));
}

export function calculateRemainingPcs(order: Pick<WorkOrder, 'targetQty' | 'progressPercent' | 'status'>): number {
  if (order.status === 'completed' || order.progressPercent >= 100) return 0;
  const completedEquiv = Math.floor((order.targetQty * order.progressPercent) / 100);
  return Math.max(0, order.targetQty - completedEquiv);
}

export function sortWorkOrdersByUrgency(orders: WorkOrder[]): WorkOrder[] {
  return [...orders].sort((a, b) => {
    // 1. Urgent priority first
    if (a.priority !== b.priority) {
      return a.priority === 'Urgent' ? -1 : 1;
    }
    // 2. Nearest deadline ascending
    if (a.deadline !== b.deadline) {
      return a.deadline.localeCompare(b.deadline);
    }
    // 3. Created time descending as tie-breaker
    const aTime = a.createdAt instanceof Timestamp ? a.createdAt.toMillis() : 0;
    const bTime = b.createdAt instanceof Timestamp ? b.createdAt.toMillis() : 0;
    return bTime - aTime;
  });
}

export function sortArchivedOrders(orders: WorkOrder[]): WorkOrder[] {
  return [...orders].sort((a, b) => {
    const aTime =
      a.completedAt instanceof Timestamp
        ? a.completedAt.toMillis()
        : a.updatedAt instanceof Timestamp
          ? a.updatedAt.toMillis()
          : 0;
    const bTime =
      b.completedAt instanceof Timestamp
        ? b.completedAt.toMillis()
        : b.updatedAt instanceof Timestamp
          ? b.updatedAt.toMillis()
          : 0;
    return bTime - aTime;
  });
}

export function formatIndonesianDate(isoDate: string): string {
  if (!VALIDATION_LIMITS.deadlinePattern.test(isoDate)) return isoDate;
  const [year, month, day] = isoDate.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return date.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function getDeadlineStatus(isoDate: string): 'overdue' | 'soon' | 'normal' {
  if (!VALIDATION_LIMITS.deadlinePattern.test(isoDate)) return 'normal';
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [year, month, day] = isoDate.split('-').map(Number);
  const target = new Date(year, month - 1, day);
  const diffDays = Math.ceil((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return 'overdue';
  if (diffDays <= 2) return 'soon';
  return 'normal';
}

export function subscribeWorkOrders(
  branchFilter: BranchName | null,
  onData: (orders: WorkOrder[]) => void,
  onError: (err: Error) => void
): () => void {
  const colRef = collection(db, WORK_ORDERS_COLLECTION);
  const q = branchFilter
    ? query(colRef, where('branch', '==', branchFilter), limit(500))
    : query(colRef, limit(500));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: WorkOrder[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          noSpk: String(d.noSpk ?? ''),
          namaSpk: String(d.namaSpk ?? ''),
          branch: d.branch as BranchName,
          targetQty: Number(d.targetQty ?? 1),
          jenisBordir: String(d.jenisBordir ?? ''),
          jarakBordir: String(d.jarakBordir ?? ''),
          deadline: String(d.deadline ?? ''),
          priority: d.priority === 'Urgent' ? 'Urgent' : 'Normal',
          dstStatus: d.dstStatus === 'Ready' ? 'Ready' : 'Belum Ready',
          kodeBenang: String(d.kodeBenang ?? ''),
          designImage: String(d.designImage ?? ''),
          activePoints: Array.isArray(d.activePoints) ? (d.activePoints as EmbroideryPoint[]) : [],
          progress: (d.progress ?? {}) as Partial<Record<EmbroideryPoint, number>>,
          progressPercent: Number(d.progressPercent ?? 0),
          status: d.status === 'completed' ? 'completed' : 'active',
          isHold: Boolean(d.isHold),
          holdReason: String(d.holdReason ?? ''),
          holdReportedBy: String(d.holdReportedBy ?? ''),
          createdBy: String(d.createdBy ?? 'Kepala Divisi'),
          createdAt: d.createdAt instanceof Timestamp ? d.createdAt : null,
          updatedAt: d.updatedAt instanceof Timestamp ? d.updatedAt : null,
          completedAt: d.completedAt instanceof Timestamp ? d.completedAt : null,
          embroideryFileCount: typeof d.embroideryFileCount === 'number' ? d.embroideryFileCount : 0,
        };
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, WORK_ORDERS_COLLECTION);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeActivityLogs(
  spkId: string,
  onData: (logs: ActivityLog[]) => void,
  onError: (err: Error) => void
): () => void {
  const path = `${WORK_ORDERS_COLLECTION}/${spkId}/logs`;
  const logsRef = collection(db, WORK_ORDERS_COLLECTION, spkId, 'logs');
  const q = query(logsRef, where('spkId', '==', spkId), limit(500));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: ActivityLog[] = snapshot.docs
        .map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            spkId: String(d.spkId ?? spkId),
            actorRole: String(d.actorRole ?? ''),
            actionType: (d.actionType ?? 'edited') as ActivityActionType,
            message: String(d.message ?? ''),
            createdAt: d.createdAt instanceof Timestamp ? d.createdAt : null,
          };
        })
        .sort((a, b) => {
          const aMs = a.createdAt ? a.createdAt.toMillis() : Date.now();
          const bMs = b.createdAt ? b.createdAt.toMillis() : Date.now();
          return bMs - aMs;
        });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function createWorkOrder(
  input: WorkOrderFormInput,
  actorRole: 'Kepala Divisi' | BranchName
): Promise<string> {
  const spkId = generateSafeId('spk');
  const logId = generateSafeId('log');
  const spkPath = `${WORK_ORDERS_COLLECTION}/${spkId}`;

  const targetQty = Math.max(
    VALIDATION_LIMITS.targetQtyMin,
    Math.min(VALIDATION_LIMITS.targetQtyMax, Math.round(Number(input.targetQty) || 1))
  );

  const validPoints = input.activePoints.filter((pt) => EMBROIDERY_POINTS.includes(pt));
  if (validPoints.length === 0) {
    throw new Error('Pilih minimal satu titik bordir aktif.');
  }

  const initialProgress = sanitizeProgressMap(validPoints, {}, targetQty);
  const noSpk = clampString(input.noSpk, VALIDATION_LIMITS.noSpkMax);
  const namaSpk = clampString(input.namaSpk, VALIDATION_LIMITS.namaSpkMax);
  const jenisBordir = clampString(input.jenisBordir, VALIDATION_LIMITS.jenisBordirMax);

  if (!noSpk || !namaSpk || !jenisBordir) {
    throw new Error('No. SPK, Nama SPK, dan Jenis Bordir wajib diisi.');
  }
  if (!VALIDATION_LIMITS.deadlinePattern.test(input.deadline)) {
    throw new Error('Format tanggal deadline tidak valid (YYYY-MM-DD).');
  }

  const batch = writeBatch(db);
  const spkRef = doc(db, WORK_ORDERS_COLLECTION, spkId);
  const logRef = doc(db, WORK_ORDERS_COLLECTION, spkId, 'logs', logId);

  batch.set(spkRef, {
    noSpk,
    namaSpk,
    branch: input.branch,
    targetQty,
    jenisBordir,
    jarakBordir: clampString(input.jarakBordir, VALIDATION_LIMITS.jarakBordirMax),
    deadline: input.deadline,
    priority: input.priority,
    dstStatus: input.dstStatus,
    kodeBenang: clampString(input.kodeBenang, VALIDATION_LIMITS.kodeBenangMax),
    designImage: String(input.designImage ?? '').trim().slice(0, VALIDATION_LIMITS.designImageMax),
    activePoints: validPoints,
    progress: initialProgress,
    progressPercent: 0,
    status: 'active',
    isHold: false,
    holdReason: '',
    holdReportedBy: '',
    createdBy: actorRole,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    completedAt: null,
  });

  batch.set(logRef, {
    spkId,
    actorRole,
    actionType: 'created',
    message: clampString(
      `SPK ${noSpk} dibuat untuk ${input.branch} (${targetQty} pcs, ${validPoints.length} titik bordir).`,
      VALIDATION_LIMITS.messageMax
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return spkId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, spkPath);
  }
}

export async function updateWorkOrder(
  existingOrder: WorkOrder,
  input: WorkOrderFormInput,
  actorRole: 'Kepala Divisi' | BranchName
): Promise<void> {
  const spkPath = `${WORK_ORDERS_COLLECTION}/${existingOrder.id}`;
  const targetQty = Math.max(
    VALIDATION_LIMITS.targetQtyMin,
    Math.min(VALIDATION_LIMITS.targetQtyMax, Math.round(Number(input.targetQty) || 1))
  );

  const validPoints = input.activePoints.filter((pt) => EMBROIDERY_POINTS.includes(pt));
  if (validPoints.length === 0) {
    throw new Error('Pilih minimal satu titik bordir aktif.');
  }

  const nextProgress = sanitizeProgressMap(validPoints, existingOrder.progress, targetQty);
  const progressPercent = calculateProgressPercent(validPoints, nextProgress, targetQty);
  const isNowCompleted = validPoints.every((pt) => (nextProgress[pt] ?? 0) >= targetQty);
  const nextStatus = isNowCompleted ? 'completed' : 'active';

  const branchChanged = existingOrder.branch !== input.branch;
  const reopened = existingOrder.status === 'completed' && nextStatus === 'active';

  const pointsChanged =
    existingOrder.activePoints.length !== validPoints.length ||
    existingOrder.activePoints.some((pt) => !validPoints.includes(pt));

  const changes: string[] = [];
  if (branchChanged) changes.push(`Cabang dipindah: ${existingOrder.branch} → ${input.branch}`);
  if (existingOrder.targetQty !== targetQty)
    changes.push(`Target Qty: ${existingOrder.targetQty} → ${targetQty} pcs`);
  if (existingOrder.deadline !== input.deadline)
    changes.push(`Deadline: ${existingOrder.deadline} → ${input.deadline}`);
  if (existingOrder.priority !== input.priority)
    changes.push(`Prioritas: ${existingOrder.priority} → ${input.priority}`);
  if (existingOrder.dstStatus !== input.dstStatus)
    changes.push(`File DST: ${existingOrder.dstStatus} → ${input.dstStatus}`);
  if (pointsChanged) changes.push(`Titik bordir aktif: ${validPoints.join(', ')}`);
  if (reopened) changes.push('SPK dibuka kembali menjadi Aktif');

  const logAction: ActivityActionType = branchChanged
    ? 'transferred'
    : reopened
      ? 'reopened'
      : 'edited';

  const logMessage =
    changes.length > 0
      ? changes.join(' · ')
      : `Detail SPK ${input.noSpk} diperbarui oleh ${actorRole}.`;

  const batch = writeBatch(db);
  const spkRef = doc(db, WORK_ORDERS_COLLECTION, existingOrder.id);
  const logRef = doc(db, WORK_ORDERS_COLLECTION, existingOrder.id, 'logs', generateSafeId('log'));

  batch.update(spkRef, {
    noSpk: clampString(input.noSpk, VALIDATION_LIMITS.noSpkMax),
    namaSpk: clampString(input.namaSpk, VALIDATION_LIMITS.namaSpkMax),
    branch: input.branch,
    targetQty,
    jenisBordir: clampString(input.jenisBordir, VALIDATION_LIMITS.jenisBordirMax),
    jarakBordir: clampString(input.jarakBordir, VALIDATION_LIMITS.jarakBordirMax),
    deadline: input.deadline,
    priority: input.priority,
    dstStatus: input.dstStatus,
    kodeBenang: clampString(input.kodeBenang, VALIDATION_LIMITS.kodeBenangMax),
    designImage: String(input.designImage ?? '').trim().slice(0, VALIDATION_LIMITS.designImageMax),
    activePoints: validPoints,
    progress: nextProgress,
    progressPercent,
    status: nextStatus,
    completedAt: isNowCompleted
      ? existingOrder.completedAt ?? serverTimestamp()
      : null,
    updatedAt: serverTimestamp(),
  });

  batch.set(logRef, {
    spkId: existingOrder.id,
    actorRole,
    actionType: logAction,
    message: clampString(logMessage, VALIDATION_LIMITS.messageMax),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, spkPath);
  }
}

export async function updatePointProgress(
  order: WorkOrder,
  point: EmbroideryPoint,
  nextCountRaw: number,
  actorRole: 'Kepala Divisi' | BranchName
): Promise<{ completedNow: boolean; nextPercent: number }> {
  const spkPath = `${WORK_ORDERS_COLLECTION}/${order.id}`;
  const prevCount = Math.round(Number(order.progress[point] ?? 0));
  const nextCount = Math.max(0, Math.min(order.targetQty, Math.round(Number(nextCountRaw) || 0)));

  if (prevCount === nextCount) {
    return { completedNow: false, nextPercent: order.progressPercent };
  }

  const nextProgress = sanitizeProgressMap(
    order.activePoints,
    { ...order.progress, [point]: nextCount },
    order.targetQty
  );

  const nextPercent = calculateProgressPercent(order.activePoints, nextProgress, order.targetQty);
  const allPointsDone = order.activePoints.every((pt) => (nextProgress[pt] ?? 0) >= order.targetQty);
  const completedNow = order.status !== 'completed' && allPointsDone;

  const batch = writeBatch(db);
  const spkRef = doc(db, WORK_ORDERS_COLLECTION, order.id);

  batch.update(spkRef, {
    progress: nextProgress,
    progressPercent: nextPercent,
    status: allPointsDone ? 'completed' : 'active',
    completedAt: allPointsDone ? serverTimestamp() : null,
    updatedAt: serverTimestamp(),
  });

  const progressLogRef = doc(
    db,
    WORK_ORDERS_COLLECTION,
    order.id,
    'logs',
    generateSafeId('log_prog')
  );
  const isFullPoint = nextCount === order.targetQty;
  const progressMsg = isFullPoint
    ? `Titik ${point} selesai penuh (${nextCount}/${order.targetQty} pcs) — Total ${nextPercent}%.`
    : `Titik ${point} diupdate: ${prevCount} → ${nextCount} / ${order.targetQty} pcs (${nextPercent}%).`;

  batch.set(progressLogRef, {
    spkId: order.id,
    actorRole,
    actionType: 'progress',
    message: clampString(progressMsg, VALIDATION_LIMITS.messageMax),
    createdAt: serverTimestamp(),
  });

  if (completedNow) {
    const completeLogRef = doc(
      db,
      WORK_ORDERS_COLLECTION,
      order.id,
      'logs',
      generateSafeId('log_done')
    );
    batch.set(completeLogRef, {
      spkId: order.id,
      actorRole,
      actionType: 'completed',
      message: clampString(
        `Seluruh titik bordir mencapai 100%. SPK ${order.noSpk} otomatis dipindahkan ke Arsip.`,
        VALIDATION_LIMITS.messageMax
      ),
      createdAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return { completedNow, nextPercent };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, spkPath);
  }
}

export async function reportWorkOrderHold(
  order: WorkOrder,
  reason: string,
  actorRole: 'Kepala Divisi' | BranchName
): Promise<void> {
  const spkPath = `${WORK_ORDERS_COLLECTION}/${order.id}`;
  const cleanReason = clampString(reason, VALIDATION_LIMITS.holdReasonMax);
  if (!cleanReason) {
    throw new Error('Tuliskan atau pilih alasan kendala terlebih dahulu.');
  }

  const batch = writeBatch(db);
  const spkRef = doc(db, WORK_ORDERS_COLLECTION, order.id);
  const logRef = doc(db, WORK_ORDERS_COLLECTION, order.id, 'logs', generateSafeId('log_hold'));

  batch.update(spkRef, {
    isHold: true,
    holdReason: cleanReason,
    holdReportedBy: actorRole,
    updatedAt: serverTimestamp(),
  });

  batch.set(logRef, {
    spkId: order.id,
    actorRole,
    actionType: 'hold',
    message: clampString(`Kendala / Hold dilaporkan: ${cleanReason}`, VALIDATION_LIMITS.messageMax),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, spkPath);
  }
}

export async function resolveWorkOrderHold(
  order: WorkOrder,
  actorRole: 'Kepala Divisi' | BranchName
): Promise<void> {
  const spkPath = `${WORK_ORDERS_COLLECTION}/${order.id}`;
  const previousReason = order.holdReason || 'Kendala sebelumnya';

  const batch = writeBatch(db);
  const spkRef = doc(db, WORK_ORDERS_COLLECTION, order.id);
  const logRef = doc(db, WORK_ORDERS_COLLECTION, order.id, 'logs', generateSafeId('log_res'));

  batch.update(spkRef, {
    isHold: false,
    holdReason: '',
    holdReportedBy: '',
    updatedAt: serverTimestamp(),
  });

  batch.set(logRef, {
    spkId: order.id,
    actorRole,
    actionType: 'resolved',
    message: clampString(
      `Kendala diselesaikan (${previousReason}). Produksi kembali normal.`,
      VALIDATION_LIMITS.messageMax
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, spkPath);
  }
}

export async function deleteWorkOrder(spkId: string): Promise<void> {
  const spkPath = `${WORK_ORDERS_COLLECTION}/${spkId}`;
  try {
    const logsRef = collection(db, WORK_ORDERS_COLLECTION, spkId, 'logs');
    const filesRef = collection(db, WORK_ORDERS_COLLECTION, spkId, 'embroideryFiles');
    const [logsSnap, filesSnap] = await Promise.all([
      getDocs(query(logsRef, where('spkId', '==', spkId), limit(500))),
      getDocs(query(filesRef, where('spkId', '==', spkId), limit(100))),
    ]);
    const batch = writeBatch(db);
    logsSnap.forEach((docSnap) => {
      batch.delete(docSnap.ref);
    });
    filesSnap.forEach((docSnap) => {
      batch.delete(docSnap.ref);
    });
    batch.delete(doc(db, WORK_ORDERS_COLLECTION, spkId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, spkPath);
  }
}

export async function seedSampleWorkOrders(): Promise<void> {
  const today = new Date();
  const addDays = (days: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  };

  const samples: Array<{
    input: WorkOrderFormInput;
    progress: Partial<Record<EmbroideryPoint, number>>;
    isHold?: boolean;
    holdReason?: string;
    holdReportedBy?: string;
    completed?: boolean;
  }> = [
    {
      input: {
        noSpk: 'SPK-2611-001',
        namaSpk: 'Kemeja PDH Koperasi Nusantara',
        branch: 'Bordir KTJ',
        targetQty: 120,
        jenisBordir: 'Bordir Komputer Standar',
        jarakBordir: 'Dada kiri 2cm atas saku, lengan kanan 6cm dari jahitan bahu',
        deadline: addDays(1),
        priority: 'Urgent',
        dstStatus: 'Ready',
        kodeBenang: 'Navy #402, Emas #118, Putih #001',
        designImage: '',
        activePoints: ['Dada Kiri', 'Dada Kanan', 'Lengan Kanan'],
      },
      progress: { 'Dada Kiri': 95, 'Dada Kanan': 80, 'Lengan Kanan': 40 },
    },
    {
      input: {
        noSpk: 'SPK-2611-002',
        namaSpk: 'Jaket Crew Event Jogja Run',
        branch: 'Bordir Sakura',
        targetQty: 80,
        jenisBordir: 'Bordir Timbul 3D + Punggung Besar',
        jarakBordir: 'Dada kiri 18cm dari bahu, badan belakang 10cm bawah kerah',
        deadline: addDays(2),
        priority: 'Urgent',
        dstStatus: 'Ready',
        kodeBenang: 'Merah Maroon #214, Abu Silver #508, Putih #001',
        designImage: '',
        activePoints: ['Dada Kiri', 'Badan Belakang'],
      },
      progress: { 'Dada Kiri': 50, 'Badan Belakang': 20 },
      isHold: true,
      holdReason: 'Benang habis (Merah Maroon #214 sedang dipesan)',
      holdReportedBy: 'Bordir Sakura',
    },
    {
      input: {
        noSpk: 'SPK-2611-003',
        namaSpk: 'Polo Shirt Karyawan Klinik Sehat',
        branch: 'Bordir Candi Abang',
        targetQty: 150,
        jenisBordir: 'Bordir Logo Halus (Benang Rayon)',
        jarakBordir: 'Dada kiri sejajar kancing ke-2, lengan kiri 3cm atas rib',
        deadline: addDays(5),
        priority: 'Normal',
        dstStatus: 'Belum Ready',
        kodeBenang: 'Tosca #612, Navy #402',
        designImage: '',
        activePoints: ['Dada Kiri', 'Lengan Kiri'],
      },
      progress: { 'Dada Kiri': 30, 'Lengan Kiri': 0 },
    },
    {
      input: {
        noSpk: 'SPK-2611-004',
        namaSpk: 'Rompi Lapangan Proyek Infrastruktur',
        branch: 'Bordir KTJ',
        targetQty: 60,
        jenisBordir: 'Bordir Tebal Canvas',
        jarakBordir: 'Dada kiri & badan belakang tengah simetris',
        deadline: addDays(-1),
        priority: 'Normal',
        dstStatus: 'Ready',
        kodeBenang: 'Kuning Stabilo #109, Hitam #900',
        designImage: '',
        activePoints: ['Dada Kiri', 'Badan Belakang'],
      },
      progress: { 'Dada Kiri': 60, 'Badan Belakang': 60 },
      completed: true,
    },
  ];

  const batch = writeBatch(db);

  for (const sample of samples) {
    const spkId = generateSafeId('spk_seed');
    const logId = generateSafeId('log_seed');
    const pct = calculateProgressPercent(
      sample.input.activePoints,
      sample.progress,
      sample.input.targetQty
    );

    const spkRef = doc(db, WORK_ORDERS_COLLECTION, spkId);
    const logRef = doc(db, WORK_ORDERS_COLLECTION, spkId, 'logs', logId);

    batch.set(spkRef, {
      noSpk: sample.input.noSpk,
      namaSpk: sample.input.namaSpk,
      branch: sample.input.branch,
      targetQty: sample.input.targetQty,
      jenisBordir: sample.input.jenisBordir,
      jarakBordir: sample.input.jarakBordir,
      deadline: sample.input.deadline,
      priority: sample.input.priority,
      dstStatus: sample.input.dstStatus,
      kodeBenang: sample.input.kodeBenang,
      designImage: sample.input.designImage,
      activePoints: sample.input.activePoints,
      progress: sample.progress,
      progressPercent: sample.completed ? 100 : pct,
      status: sample.completed ? 'completed' : 'active',
      isHold: Boolean(sample.isHold),
      holdReason: sample.holdReason ?? '',
      holdReportedBy: sample.holdReportedBy ?? '',
      createdBy: 'Kepala Divisi',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      completedAt: sample.completed ? serverTimestamp() : null,
    });

    batch.set(logRef, {
      spkId,
      actorRole: 'Kepala Divisi',
      actionType: sample.completed ? 'completed' : 'created',
      message: sample.completed
        ? `SPK ${sample.input.noSpk} selesai 100% dan tersimpan di Arsip.`
        : `SPK ${sample.input.noSpk} dibuat untuk ${sample.input.branch} (${sample.input.targetQty} pcs).`,
      createdAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, WORK_ORDERS_COLLECTION);
  }
}
