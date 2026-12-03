import { onAuthStateChanged } from 'firebase/auth';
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
  EmbroideryPointInput,
  EmbroideryPointTask,
  EmbroideryTaskStatus,
  PRESET_EMBROIDERY_POINTS,
  PresetEmbroideryPoint,
  VALIDATION_LIMITS,
  WorkOrder,
  WorkOrderFormInput,
} from '../types/embroidery';
import { auth, db, handleFirestoreError, OperationType, requireAuthReady } from './firebase';

const WORK_ORDERS_COLLECTION = 'workOrders';

function generateSafeId(prefix: string): string {
  const randomPart = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${randomPart}`;
}

export function generatePointTaskId(): string {
  return generateSafeId('pt');
}

function clampString(val: string, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function clampTargetQty(val: unknown, fallback = 1): number {
  const num = Math.round(Number(val));
  if (!Number.isFinite(num) || num < VALIDATION_LIMITS.targetQtyMin) {
    return Math.max(
      VALIDATION_LIMITS.targetQtyMin,
      Math.min(VALIDATION_LIMITS.targetQtyMax, Math.round(fallback) || 1)
    );
  }
  return Math.min(VALIDATION_LIMITS.targetQtyMax, num);
}

function makeLegacyPointId(name: string, index: number): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return `legacy_${slug || `pt_${index}`}`;
}

export function normalizePointNameKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function findCanonicalPresetPoint(name: string): PresetEmbroideryPoint | null {
  const key = normalizePointNameKey(name);
  if (!key) return null;
  const matched = PRESET_EMBROIDERY_POINTS.find((pt) => normalizePointNameKey(pt) === key);
  return matched ?? null;
}

export function computeTaskStatus(doneQty: number, targetQty: number): EmbroideryTaskStatus {
  if (targetQty > 0 && doneQty >= targetQty) return 'completed';
  if (doneQty > 0) return 'in_progress';
  return 'pending';
}

/**
 * Backward-compatibility helper:
 * Reads dynamic `points` array when present on Firestore docs, or converts legacy
 * `activePoints` + `progress` fields into EmbroideryPointTask[] on the fly without
 * deleting or mutating old Firestore data.
 */
export function normalizeWorkOrderPoints(
  rawData: Record<string, unknown>,
  fallbackTargetQty: number
): EmbroideryPointTask[] {
  const safeSpkTarget = clampTargetQty(fallbackTargetQty, 1);

  if (Array.isArray(rawData.points) && rawData.points.length > 0) {
    const normalized: EmbroideryPointTask[] = [];
    const seenIds = new Set<string>();

    rawData.points.forEach((item, idx) => {
      if (!item || typeof item !== 'object') return;
      const obj = item as Record<string, unknown>;
      const name = clampString(String(obj.name ?? ''), VALIDATION_LIMITS.pointNameMax);
      if (!name) return;

      const rawId = typeof obj.id === 'string' && /^[a-zA-Z0-9_-]+$/.test(obj.id)
        ? obj.id.slice(0, 128)
        : makeLegacyPointId(name, idx);
      const id = seenIds.has(rawId) ? `${rawId}_${idx}` : rawId;
      seenIds.add(id);

      const targetQty = clampTargetQty(obj.targetQty, safeSpkTarget);
      const rawDone = Math.round(Number(obj.doneQty ?? 0));
      const doneQty = Number.isFinite(rawDone) ? Math.max(0, Math.min(targetQty, rawDone)) : 0;

      normalized.push({
        id,
        name,
        targetQty,
        doneQty,
        status: computeTaskStatus(doneQty, targetQty),
      });
    });

    if (normalized.length > 0) {
      return normalized;
    }
  }

  // Fallback for legacy SPK documents storing activePoints[] + progress{}
  const legacyActivePoints = Array.isArray(rawData.activePoints)
    ? (rawData.activePoints as unknown[]).filter((pt): pt is string => typeof pt === 'string' && pt.trim().length > 0)
    : [];
  const legacyProgress =
    rawData.progress && typeof rawData.progress === 'object'
      ? (rawData.progress as Record<string, unknown>)
      : {};

  const seenNames = new Set<string>();
  const converted: EmbroideryPointTask[] = [];

  legacyActivePoints.forEach((rawName, idx) => {
    const name = clampString(rawName, VALIDATION_LIMITS.pointNameMax);
    const key = normalizePointNameKey(name);
    if (!name || seenNames.has(key)) return;
    seenNames.add(key);

    const rawDone = Math.round(Number(legacyProgress[rawName] ?? legacyProgress[name] ?? 0));
    const doneQty = Number.isFinite(rawDone) ? Math.max(0, Math.min(safeSpkTarget, rawDone)) : 0;

    converted.push({
      id: makeLegacyPointId(name, idx),
      name,
      targetQty: safeSpkTarget,
      doneQty,
      status: computeTaskStatus(doneQty, safeSpkTarget),
    });
  });

  return converted;
}

export function validateAndSanitizePointInputs(
  rawPoints: EmbroideryPointInput[],
  fallbackTargetQty: number,
  existingPoints?: EmbroideryPointTask[]
): EmbroideryPointTask[] {
  if (!Array.isArray(rawPoints) || rawPoints.length === 0) {
    throw new Error('Tambahkan minimal satu titik bordir.');
  }
  if (rawPoints.length > VALIDATION_LIMITS.maxPointsPerSpk) {
    throw new Error(`Maksimal ${VALIDATION_LIMITS.maxPointsPerSpk} titik bordir per SPK.`);
  }

  const existingById = new Map<string, EmbroideryPointTask>();
  if (existingPoints) {
    for (const pt of existingPoints) {
      existingById.set(pt.id, pt);
    }
  }

  const seenNameKeys = new Set<string>();
  const seenIds = new Set<string>();
  const sanitized: EmbroideryPointTask[] = [];

  for (const item of rawPoints) {
    const trimmed = clampString(item.name, VALIDATION_LIMITS.pointNameMax);
    if (!trimmed) {
      throw new Error('Nama titik bordir tidak boleh kosong.');
    }

    const canonicalPreset = findCanonicalPresetPoint(trimmed);
    const name = canonicalPreset ?? trimmed;
    const nameKey = normalizePointNameKey(name);
    if (seenNameKeys.has(nameKey)) {
      throw new Error(`Nama titik bordir "${name}" sudah ada. Gunakan nama titik yang berbeda.`);
    }
    seenNameKeys.add(nameKey);

    const parsedTarget = Math.round(Number(item.targetQty));
    if (
      !Number.isFinite(parsedTarget) ||
      parsedTarget < VALIDATION_LIMITS.targetQtyMin ||
      parsedTarget > VALIDATION_LIMITS.targetQtyMax
    ) {
      throw new Error(`Target qty untuk titik "${name}" minimal 1 pcs.`);
    }

    const safeTarget = clampTargetQty(parsedTarget, fallbackTargetQty);
    const candidateId =
      typeof item.id === 'string' && /^[a-zA-Z0-9_-]+$/.test(item.id) && !seenIds.has(item.id)
        ? item.id.slice(0, 128)
        : generatePointTaskId();
    seenIds.add(candidateId);

    const prevTask = existingById.get(candidateId);
    const rawDone = prevTask ? prevTask.doneQty : Math.round(Number(item.doneQty ?? 0));
    const safeDone = Number.isFinite(rawDone) ? Math.max(0, Math.min(safeTarget, rawDone)) : 0;

    sanitized.push({
      id: candidateId,
      name,
      targetQty: safeTarget,
      doneQty: safeDone,
      status: computeTaskStatus(safeDone, safeTarget),
    });
  }

  return sanitized;
}

export function areAllPointsCompleted(points: EmbroideryPointTask[]): boolean {
  return points.length > 0 && points.every((pt) => pt.targetQty > 0 && pt.doneQty >= pt.targetQty);
}

export function calculateProgressPercent(points: EmbroideryPointTask[]): number {
  if (!points.length) return 0;

  let totalDone = 0;
  let totalTarget = 0;

  for (const pt of points) {
    const target = Math.max(1, Math.round(Number(pt.targetQty) || 1));
    const done = Math.min(target, Math.max(0, Math.round(Number(pt.doneQty) || 0)));
    totalDone += done;
    totalTarget += target;
  }

  if (totalTarget <= 0) return 0;
  if (areAllPointsCompleted(points)) {
    return 100;
  }

  const pct = (totalDone / totalTarget) * 100;
  return Math.min(99, Math.max(0, Math.round(pct)));
}

export function calculateRemainingPcs(
  order: Pick<WorkOrder, 'targetQty' | 'progressPercent' | 'status'>
): number {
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

  let unsubscribeSnapshot: (() => void) | null = null;

  const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }

    if (!user) {
      return;
    }

    unsubscribeSnapshot = onSnapshot(
      q,
      (snapshot) => {
        const items: WorkOrder[] = snapshot.docs.map((docSnap) => {
          const d = docSnap.data();
          const targetQty = clampTargetQty(d.targetQty, 1);
          const points = normalizeWorkOrderPoints(d, targetQty);
          const computedPercent =
            points.length > 0 ? calculateProgressPercent(points) : Number(d.progressPercent ?? 0);

          return {
            id: docSnap.id,
            noSpk: String(d.noSpk ?? ''),
            namaSpk: String(d.namaSpk ?? ''),
            branch: d.branch as BranchName,
            targetQty,
            jenisBordir: String(d.jenisBordir ?? ''),
            jarakBordir: String(d.jarakBordir ?? ''),
            deadline: String(d.deadline ?? ''),
            priority: d.priority === 'Urgent' ? 'Urgent' : 'Normal',
            dstStatus: d.dstStatus === 'Ready' ? 'Ready' : 'Belum Ready',
            kodeBenang: String(d.kodeBenang ?? ''),
            designImage: String(d.designImage ?? ''),
            points,
            activePoints: Array.isArray(d.activePoints) ? (d.activePoints as string[]) : undefined,
            progress:
              d.progress && typeof d.progress === 'object'
                ? (d.progress as Record<string, number>)
                : undefined,
            progressPercent:
              typeof d.progressPercent === 'number' ? d.progressPercent : computedPercent,
            status: d.status === 'completed' ? 'completed' : 'active',
            isHold: Boolean(d.isHold),
            holdReason: String(d.holdReason ?? ''),
            holdReportedBy: String(d.holdReportedBy ?? ''),
            createdBy: String(d.createdBy ?? 'Kepala Divisi'),
            createdAt: d.createdAt instanceof Timestamp ? d.createdAt : null,
            updatedAt: d.updatedAt instanceof Timestamp ? d.updatedAt : null,
            completedAt: d.completedAt instanceof Timestamp ? d.completedAt : null,
            embroideryFileCount:
              typeof d.embroideryFileCount === 'number' ? d.embroideryFileCount : 0,
            driveFolderUrl: typeof d.driveFolderUrl === 'string' ? d.driveFolderUrl : '',
            driveFolderUpdatedBy:
              typeof d.driveFolderUpdatedBy === 'string' ? d.driveFolderUpdatedBy : '',
            driveFolderUpdatedAt:
              d.driveFolderUpdatedAt instanceof Timestamp ? d.driveFolderUpdatedAt : null,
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
  });

  return () => {
    unsubscribeAuth();
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }
  };
}

export function subscribeActivityLogs(
  spkId: string,
  onData: (logs: ActivityLog[]) => void,
  onError: (err: Error) => void
): () => void {
  const path = `${WORK_ORDERS_COLLECTION}/${spkId}/logs`;
  const logsRef = collection(db, WORK_ORDERS_COLLECTION, spkId, 'logs');
  const q = query(logsRef, where('spkId', '==', spkId), limit(500));

  let unsubscribeSnapshot: (() => void) | null = null;

  const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }

    if (!user) {
      return;
    }

    unsubscribeSnapshot = onSnapshot(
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
  });

  return () => {
    unsubscribeAuth();
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }
  };
}

export async function createWorkOrder(
  input: WorkOrderFormInput,
  actorRole: 'Kepala Divisi' | BranchName
): Promise<string> {
  await requireAuthReady();
  const spkId = generateSafeId('spk');
  const logId = generateSafeId('log');
  const spkPath = `${WORK_ORDERS_COLLECTION}/${spkId}`;

  const targetQty = clampTargetQty(input.targetQty, 1);
  const points = validateAndSanitizePointInputs(input.points, targetQty);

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
    points,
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
      `SPK ${noSpk} dibuat untuk ${input.branch} (${targetQty} pcs · ${points.length} titik: ${points.map((p) => p.name).join(', ')}).`,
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
  await requireAuthReady();
  const spkPath = `${WORK_ORDERS_COLLECTION}/${existingOrder.id}`;
  const targetQty = clampTargetQty(input.targetQty, 1);

  const nextPoints = validateAndSanitizePointInputs(
    input.points,
    targetQty,
    existingOrder.points
  );

  const progressPercent = calculateProgressPercent(nextPoints);
  const isNowCompleted = areAllPointsCompleted(nextPoints);
  const nextStatus = isNowCompleted ? 'completed' : 'active';

  const branchChanged = existingOrder.branch !== input.branch;
  const reopened = existingOrder.status === 'completed' && nextStatus === 'active';

  const prevById = new Map(existingOrder.points.map((p) => [p.id, p]));
  const nextById = new Map(nextPoints.map((p) => [p.id, p]));

  const addedNames = nextPoints.filter((p) => !prevById.has(p.id)).map((p) => p.name);
  const removedNames = existingOrder.points.filter((p) => !nextById.has(p.id)).map((p) => p.name);
  const renamedPairs = nextPoints
    .filter((p) => {
      const prev = prevById.get(p.id);
      return prev && prev.name !== p.name;
    })
    .map((p) => `${prevById.get(p.id)!.name} → ${p.name}`);
  const targetChangedPoints = nextPoints
    .filter((p) => {
      const prev = prevById.get(p.id);
      return prev && prev.targetQty !== p.targetQty;
    })
    .map((p) => `${p.name} (${p.targetQty} pcs)`);

  const changes: string[] = [];
  if (branchChanged) changes.push(`Cabang dipindah: ${existingOrder.branch} → ${input.branch}`);
  if (existingOrder.targetQty !== targetQty)
    changes.push(`Target Qty SPK: ${existingOrder.targetQty} → ${targetQty} pcs`);
  if (existingOrder.deadline !== input.deadline)
    changes.push(`Deadline: ${existingOrder.deadline} → ${input.deadline}`);
  if (existingOrder.priority !== input.priority)
    changes.push(`Prioritas: ${existingOrder.priority} → ${input.priority}`);
  if (existingOrder.dstStatus !== input.dstStatus)
    changes.push(`File DST: ${existingOrder.dstStatus} → ${input.dstStatus}`);
  if (addedNames.length > 0) changes.push(`Titik ditambah: ${addedNames.join(', ')}`);
  if (removedNames.length > 0) changes.push(`Titik dihapus: ${removedNames.join(', ')}`);
  if (renamedPairs.length > 0) changes.push(`Titik diganti nama: ${renamedPairs.join(', ')}`);
  if (targetChangedPoints.length > 0)
    changes.push(`Target titik diubah: ${targetChangedPoints.join(', ')}`);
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

  // Note: legacy activePoints/progress fields (if present on old docs) are intentionally
  // preserved untouched in Firestore to ensure zero data loss.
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
    points: nextPoints,
    progressPercent,
    status: nextStatus,
    completedAt: isNowCompleted ? existingOrder.completedAt ?? serverTimestamp() : null,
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
  pointId: string,
  nextCountRaw: number,
  actorRole: 'Kepala Divisi' | BranchName
): Promise<{
  completedNow: boolean;
  nextPercent: number;
  pointName: string;
  pointTargetQty: number;
  nextCount: number;
}> {
  await requireAuthReady();
  const spkPath = `${WORK_ORDERS_COLLECTION}/${order.id}`;
  const targetTask = order.points.find((pt) => pt.id === pointId);
  if (!targetTask) {
    throw new Error('Task titik bordir tidak ditemukan pada SPK ini.');
  }

  const prevCount = Math.round(Number(targetTask.doneQty ?? 0));
  const nextCount = Math.max(
    0,
    Math.min(targetTask.targetQty, Math.round(Number(nextCountRaw) || 0))
  );

  if (prevCount === nextCount) {
    return {
      completedNow: false,
      nextPercent: order.progressPercent,
      pointName: targetTask.name,
      pointTargetQty: targetTask.targetQty,
      nextCount,
    };
  }

  const nextPoints: EmbroideryPointTask[] = order.points.map((pt) => {
    if (pt.id !== pointId) {
      return {
        ...pt,
        status: computeTaskStatus(pt.doneQty, pt.targetQty),
      };
    }
    return {
      ...pt,
      doneQty: nextCount,
      status: computeTaskStatus(nextCount, pt.targetQty),
    };
  });

  const nextPercent = calculateProgressPercent(nextPoints);
  const allPointsDone = areAllPointsCompleted(nextPoints);
  const completedNow = order.status !== 'completed' && allPointsDone;

  const batch = writeBatch(db);
  const spkRef = doc(db, WORK_ORDERS_COLLECTION, order.id);

  batch.update(spkRef, {
    points: nextPoints,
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
  const isFullPoint = nextCount === targetTask.targetQty;
  const progressMsg = isFullPoint
    ? `Titik ${targetTask.name} selesai penuh (${nextCount}/${targetTask.targetQty} pcs) — Total ${nextPercent}%.`
    : `Titik ${targetTask.name} diupdate: ${prevCount} → ${nextCount} / ${targetTask.targetQty} pcs (${nextPercent}%).`;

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
    return {
      completedNow,
      nextPercent,
      pointName: targetTask.name,
      pointTargetQty: targetTask.targetQty,
      nextCount,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, spkPath);
  }
}

export async function reportWorkOrderHold(
  order: WorkOrder,
  reason: string,
  actorRole: 'Kepala Divisi' | BranchName
): Promise<void> {
  await requireAuthReady();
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
  await requireAuthReady();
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

export function validateGoogleDriveUrl(
  rawUrl: string
): { valid: true; normalizedUrl: string } | { valid: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: true, normalizedUrl: '' };
  }
  if (trimmed.length > VALIDATION_LIMITS.driveFolderUrlMax) {
    return { valid: false, error: 'URL terlalu panjang (maksimal 2000 karakter).' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      error: 'Format URL tidak valid. Pastikan diawali https://drive.google.com/...',
    };
  }
  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      error: 'URL harus diawali dengan https:// (misalnya https://drive.google.com/...).',
    };
  }
  const host = parsed.hostname.toLowerCase();
  const isGoogleDrive =
    host === 'drive.google.com' ||
    host === 'docs.google.com' ||
    host.endsWith('.drive.google.com');
  if (!isGoogleDrive) {
    return {
      valid: false,
      error: 'Link harus berasal dari drive.google.com atau docs.google.com.',
    };
  }
  return { valid: true, normalizedUrl: parsed.toString() };
}

export async function updateWorkOrderDriveLink(
  order: WorkOrder,
  rawUrl: string,
  actorRole: 'Desainer Bordir' = 'Desainer Bordir'
): Promise<string> {
  await requireAuthReady();
  const spkPath = `${WORK_ORDERS_COLLECTION}/${order.id}`;
  const check = validateGoogleDriveUrl(rawUrl);
  if (!check.valid) {
    throw new Error(check.error);
  }

  const nextUrl = check.normalizedUrl;
  const prevUrl = (order.driveFolderUrl ?? '').trim();
  if (nextUrl === prevUrl) {
    return nextUrl;
  }

  const batch = writeBatch(db);
  const spkRef = doc(db, WORK_ORDERS_COLLECTION, order.id);
  const logRef = doc(db, WORK_ORDERS_COLLECTION, order.id, 'logs', generateSafeId('log_drv'));

  batch.update(spkRef, {
    driveFolderUrl: nextUrl,
    driveFolderUpdatedBy: nextUrl ? actorRole : '',
    driveFolderUpdatedAt: nextUrl ? serverTimestamp() : null,
    updatedAt: serverTimestamp(),
  });

  const actionMessage = !nextUrl
    ? `Link folder Google Drive untuk SPK ${order.noSpk} dihapus.`
    : prevUrl
      ? `Link folder Google Drive untuk SPK ${order.noSpk} diperbarui.`
      : `Link folder Google Drive untuk SPK ${order.noSpk} ditambahkan.`;

  batch.set(logRef, {
    spkId: order.id,
    actorRole,
    actionType: 'drive_link_updated',
    message: clampString(actionMessage, VALIDATION_LIMITS.messageMax),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return nextUrl;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, spkPath);
  }
}

export async function deleteWorkOrder(spkId: string): Promise<void> {
  await requireAuthReady();
  const spkPath = `${WORK_ORDERS_COLLECTION}/${spkId}`;
  try {
    const logsRef = collection(db, WORK_ORDERS_COLLECTION, spkId, 'logs');
    const logsSnap = await getDocs(query(logsRef, where('spkId', '==', spkId), limit(500)));
    const batch = writeBatch(db);
    logsSnap.forEach((docSnap) => {
      batch.delete(docSnap.ref);
    });
    batch.delete(doc(db, WORK_ORDERS_COLLECTION, spkId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, spkPath);
  }
}

export async function seedSampleWorkOrders(): Promise<void> {
  await requireAuthReady();
  const today = new Date();
  const addDays = (days: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  };

  const makeTask = (name: string, targetQty: number, doneQty: number): EmbroideryPointTask => ({
    id: generatePointTaskId(),
    name,
    targetQty,
    doneQty,
    status: computeTaskStatus(doneQty, targetQty),
  });

  const samples: Array<{
    noSpk: string;
    namaSpk: string;
    branch: BranchName;
    targetQty: number;
    jenisBordir: string;
    jarakBordir: string;
    deadline: string;
    priority: 'Normal' | 'Urgent';
    dstStatus: 'Ready' | 'Belum Ready';
    kodeBenang: string;
    designImage: string;
    points: EmbroideryPointTask[];
    isHold?: boolean;
    holdReason?: string;
    holdReportedBy?: string;
    completed?: boolean;
  }> = [
    {
      noSpk: 'SPK-2611-001',
      namaSpk: 'Kemeja PDH Koperasi Nusantara',
      branch: 'Bordir KTJ',
      targetQty: 120,
      jenisBordir: 'Bordir Komputer Standar',
      jarakBordir: 'Dada kiri 2cm atas saku, ban lengan kanan 6cm dari bahu',
      deadline: addDays(1),
      priority: 'Urgent',
      dstStatus: 'Ready',
      kodeBenang: 'Navy #402, Emas #118, Putih #001',
      designImage: '',
      points: [
        makeTask('Dada Kiri', 120, 95),
        makeTask('Saku', 120, 80),
        makeTask('Ban Lengan Kanan', 120, 40),
      ],
    },
    {
      noSpk: 'SPK-2611-002',
      namaSpk: 'Jaket Crew Event Jogja Run',
      branch: 'Bordir Sakura',
      targetQty: 80,
      jenisBordir: 'Bordir Timbul 3D + Punggung Besar',
      jarakBordir: 'Dada kiri 18cm dari bahu, punggung 10cm bawah kerah',
      deadline: addDays(2),
      priority: 'Urgent',
      dstStatus: 'Ready',
      kodeBenang: 'Merah Maroon #214, Abu Silver #508, Putih #001',
      designImage: '',
      points: [makeTask('Dada Kiri', 80, 50), makeTask('Punggung', 80, 20)],
      isHold: true,
      holdReason: 'Benang habis (Merah Maroon #214 sedang dipesan)',
      holdReportedBy: 'Bordir Sakura',
    },
    {
      noSpk: 'SPK-2611-003',
      namaSpk: 'Polo Shirt Karyawan Klinik Sehat',
      branch: 'Bordir Candi Abang',
      targetQty: 150,
      jenisBordir: 'Bordir Logo Halus (Benang Rayon)',
      jarakBordir: 'Dada kiri sejajar kancing ke-2, ban lengan kiri 3cm atas rib',
      deadline: addDays(5),
      priority: 'Normal',
      dstStatus: 'Belum Ready',
      kodeBenang: 'Tosca #612, Navy #402',
      designImage: '',
      points: [makeTask('Dada Kiri', 150, 30), makeTask('Ban Lengan Kiri', 150, 0)],
    },
    {
      noSpk: 'SPK-2611-004',
      namaSpk: 'Rompi Lapangan Proyek Infrastruktur',
      branch: 'Bordir KTJ',
      targetQty: 60,
      jenisBordir: 'Bordir Tebal Canvas',
      jarakBordir: 'Dada kiri & punggung tengah simetris',
      deadline: addDays(-1),
      priority: 'Normal',
      dstStatus: 'Ready',
      kodeBenang: 'Kuning Stabilo #109, Hitam #900',
      designImage: '',
      points: [makeTask('Dada Kiri', 60, 60), makeTask('Punggung', 60, 60)],
      completed: true,
    },
  ];

  const batch = writeBatch(db);

  for (const sample of samples) {
    const spkId = generateSafeId('spk_seed');
    const logId = generateSafeId('log_seed');
    const pct = calculateProgressPercent(sample.points);

    const spkRef = doc(db, WORK_ORDERS_COLLECTION, spkId);
    const logRef = doc(db, WORK_ORDERS_COLLECTION, spkId, 'logs', logId);

    batch.set(spkRef, {
      noSpk: sample.noSpk,
      namaSpk: sample.namaSpk,
      branch: sample.branch,
      targetQty: sample.targetQty,
      jenisBordir: sample.jenisBordir,
      jarakBordir: sample.jarakBordir,
      deadline: sample.deadline,
      priority: sample.priority,
      dstStatus: sample.dstStatus,
      kodeBenang: sample.kodeBenang,
      designImage: sample.designImage,
      points: sample.points,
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
        ? `SPK ${sample.noSpk} selesai 100% dan tersimpan di Arsip.`
        : `SPK ${sample.noSpk} dibuat untuk ${sample.branch} (${sample.targetQty} pcs).`,
      createdAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, WORK_ORDERS_COLLECTION);
  }
}
