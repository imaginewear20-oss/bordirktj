import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import {
  ALLOWED_EMBROIDERY_FILE_EXTENSIONS,
  EmbroideryFile,
  MAX_EMBROIDERY_FILE_SIZE_BYTES,
  VALIDATION_LIMITS,
  WorkOrder,
} from '../types/embroidery';
import { db, handleFirestoreError, OperationType, storage } from './firebase';

const WORK_ORDERS_COLLECTION = 'workOrders';
const EMBROIDERY_FILES_SUBCOLLECTION = 'embroideryFiles';

function generateSafeId(prefix: string): string {
  const randomPart = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${randomPart}`;
}

function clampString(val: string, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

export function getFileExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  if (idx === -1) return '';
  return fileName.slice(idx).toLowerCase();
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function validateEmbroideryFile(file: File): { valid: true; ext: string } | { valid: false; error: string } {
  const ext = getFileExtension(file.name);
  const allowed = ALLOWED_EMBROIDERY_FILE_EXTENSIONS as readonly string[];
  if (!ext || !allowed.includes(ext)) {
    return {
      valid: false,
      error: `Format file tidak didukung. Gunakan: ${ALLOWED_EMBROIDERY_FILE_EXTENSIONS.join(', ')}.`,
    };
  }
  if (file.size <= 0) {
    return { valid: false, error: 'File kosong dan tidak dapat diunggah.' };
  }
  if (file.size > MAX_EMBROIDERY_FILE_SIZE_BYTES) {
    return {
      valid: false,
      error: `Ukuran file melebihi batas maksimal 10 MB (${formatFileSize(file.size)}).`,
    };
  }
  return { valid: true, ext };
}

function mapStorageError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('storage/unauthorized')) {
    return 'Akses unggah ke Firebase Storage ditolak. Pastikan Storage Rules telah dikonfigurasi.';
  }
  if (raw.includes('storage/canceled')) {
    return 'Unggahan dibatalkan.';
  }
  if (raw.includes('storage/quota-exceeded')) {
    return 'Kuota penyimpanan Firebase Storage telah penuh.';
  }
  if (raw.includes('storage/retry-limit-exceeded')) {
    return 'Koneksi terputus saat mengunggah file. Silakan coba lagi.';
  }
  return `Gagal mengunggah file ke Storage: ${raw}`;
}

export function subscribeEmbroideryFiles(
  spkId: string,
  onData: (files: EmbroideryFile[]) => void,
  onError: (err: Error) => void
): () => void {
  const path = `${WORK_ORDERS_COLLECTION}/${spkId}/${EMBROIDERY_FILES_SUBCOLLECTION}`;
  const filesRef = collection(db, WORK_ORDERS_COLLECTION, spkId, EMBROIDERY_FILES_SUBCOLLECTION);
  const q = query(filesRef, where('spkId', '==', spkId), limit(100));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: EmbroideryFile[] = snapshot.docs
        .map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            spkId: String(d.spkId ?? spkId),
            fileName: String(d.fileName ?? ''),
            fileSize: Number(d.fileSize ?? 0),
            fileExt: String(d.fileExt ?? ''),
            downloadUrl: String(d.downloadUrl ?? ''),
            storagePath: String(d.storagePath ?? ''),
            version: Number(d.version ?? 1),
            uploadedBy: String(d.uploadedBy ?? 'Desainer Bordir'),
            uploadedAt: d.uploadedAt instanceof Timestamp ? d.uploadedAt : null,
            notes: String(d.notes ?? ''),
          };
        })
        .sort((a, b) => b.version - a.version);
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

export async function uploadEmbroideryFile(params: {
  order: WorkOrder;
  file: File;
  existingFiles: EmbroideryFile[];
  notes?: string;
  onProgress?: (percent: number) => void;
}): Promise<EmbroideryFile> {
  const { order, file, existingFiles, notes = '', onProgress } = params;
  const validation = validateEmbroideryFile(file);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  const maxVersion = existingFiles.reduce((max, f) => Math.max(max, f.version), 0);
  const nextVersion = maxVersion + 1;
  const isReplacement = existingFiles.length > 0;
  const safeFileName = clampString(file.name.replace(/[^\w.\-() ]+/g, '_'), 180) || `file${validation.ext}`;
  const storagePath = `embroidery-files/${order.id}/v${nextVersion}_${Date.now()}_${safeFileName}`;
  const storageRef = ref(storage, storagePath);

  let downloadUrl = '';
  try {
    downloadUrl = await new Promise<string>((resolve, reject) => {
      const uploadTask = uploadBytesResumable(storageRef, file, {
        contentType: file.type || 'application/octet-stream',
        customMetadata: {
          spkId: order.id,
          noSpk: order.noSpk,
          version: String(nextVersion),
          uploadedBy: 'Desainer Bordir',
        },
      });

      uploadTask.on(
        'state_changed',
        (snapshot) => {
          if (snapshot.totalBytes > 0 && onProgress) {
            const pct = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
            onProgress(pct);
          }
        },
        (error) => reject(error),
        async () => {
          try {
            const url = await getDownloadURL(uploadTask.snapshot.ref);
            resolve(url);
          } catch (urlErr) {
            reject(urlErr);
          }
        }
      );
    });
  } catch (storageErr) {
    throw new Error(mapStorageError(storageErr));
  }

  const fileId = generateSafeId('efile');
  const logId = generateSafeId('log_file');
  const nextFileCount = existingFiles.length + 1;
  const cleanNotes = clampString(notes, 250);
  const filePath = `${WORK_ORDERS_COLLECTION}/${order.id}/${EMBROIDERY_FILES_SUBCOLLECTION}/${fileId}`;

  const batch = writeBatch(db);
  const fileDocRef = doc(db, WORK_ORDERS_COLLECTION, order.id, EMBROIDERY_FILES_SUBCOLLECTION, fileId);
  const spkDocRef = doc(db, WORK_ORDERS_COLLECTION, order.id);
  const logDocRef = doc(db, WORK_ORDERS_COLLECTION, order.id, 'logs', logId);

  batch.set(fileDocRef, {
    spkId: order.id,
    fileName: clampString(file.name, 200),
    fileSize: Math.round(file.size),
    fileExt: validation.ext,
    downloadUrl: downloadUrl.slice(0, 2000),
    storagePath: storagePath.slice(0, 400),
    version: nextVersion,
    uploadedBy: 'Desainer Bordir',
    uploadedAt: serverTimestamp(),
    notes: cleanNotes,
  });

  batch.update(spkDocRef, {
    embroideryFileCount: nextFileCount,
    updatedAt: serverTimestamp(),
  });

  const actionVerb = isReplacement ? `File bordir diganti ke versi v${nextVersion}` : `File bordir v${nextVersion} diunggah`;
  const noteSuffix = cleanNotes ? ` — Catatan: ${cleanNotes}` : '';
  batch.set(logDocRef, {
    spkId: order.id,
    actorRole: 'Desainer Bordir',
    actionType: 'file_uploaded',
    message: clampString(
      `${actionVerb}: ${file.name} (${formatFileSize(file.size)})${noteSuffix}`,
      VALIDATION_LIMITS.messageMax
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    // Roll back orphaned Storage blob if Firestore commit fails
    try {
      await deleteObject(storageRef);
    } catch {
      // Ignore cleanup error
    }
    handleFirestoreError(error, OperationType.CREATE, filePath);
  }

  return {
    id: fileId,
    spkId: order.id,
    fileName: clampString(file.name, 200),
    fileSize: Math.round(file.size),
    fileExt: validation.ext,
    downloadUrl,
    storagePath,
    version: nextVersion,
    uploadedBy: 'Desainer Bordir',
    uploadedAt: null,
    notes: cleanNotes,
  };
}

export async function deleteEmbroideryFile(params: {
  order: WorkOrder;
  fileDoc: EmbroideryFile;
  remainingCount: number;
}): Promise<void> {
  const { order, fileDoc, remainingCount } = params;

  if (fileDoc.storagePath) {
    try {
      await deleteObject(ref(storage, fileDoc.storagePath));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('storage/object-not-found')) {
        throw new Error(mapStorageError(err));
      }
    }
  }

  const filePath = `${WORK_ORDERS_COLLECTION}/${order.id}/${EMBROIDERY_FILES_SUBCOLLECTION}/${fileDoc.id}`;
  const batch = writeBatch(db);
  const fileDocRef = doc(
    db,
    WORK_ORDERS_COLLECTION,
    order.id,
    EMBROIDERY_FILES_SUBCOLLECTION,
    fileDoc.id
  );
  const spkDocRef = doc(db, WORK_ORDERS_COLLECTION, order.id);
  const logDocRef = doc(db, WORK_ORDERS_COLLECTION, order.id, 'logs', generateSafeId('log_fdel'));

  batch.delete(fileDocRef);
  batch.update(spkDocRef, {
    embroideryFileCount: Math.max(0, remainingCount),
    updatedAt: serverTimestamp(),
  });
  batch.set(logDocRef, {
    spkId: order.id,
    actorRole: 'Desainer Bordir',
    actionType: 'file_deleted',
    message: clampString(
      `File bordir v${fileDoc.version} dihapus: ${fileDoc.fileName}`,
      VALIDATION_LIMITS.messageMax
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, filePath);
  }
}
