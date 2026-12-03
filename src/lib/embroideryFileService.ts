import JSZip from 'jszip';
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
  UploadTask,
} from 'firebase/storage';
import {
  DANGEROUS_FILE_EXTENSIONS,
  EmbroideryFile,
  FOLDER_UPLOAD_CONCURRENCY,
  IGNORED_SYSTEM_FILE_NAMES,
  MAX_EMBROIDERY_FILE_SIZE_BYTES,
  MAX_FILES_PER_FOLDER_UPLOAD,
  VALIDATION_LIMITS,
  WorkOrder,
} from '../types/embroidery';
import { db, handleFirestoreError, OperationType, storage } from './firebase';

const WORK_ORDERS_COLLECTION = 'workOrders';
const EMBROIDERY_FILES_SUBCOLLECTION = 'embroideryFiles';

export interface RawPickedFile {
  file: File;
  relativePath: string;
}

export interface ValidatedUploadItem {
  clientId: string;
  file: File;
  fileName: string;
  relativePath: string;
  fileExt: string;
  fileSize: number;
  contentType: string;
}

export interface RejectedUploadItem {
  fileName: string;
  relativePath: string;
  reason: string;
}

export interface PreparedFolderUpload {
  validFiles: ValidatedUploadItem[];
  rejectedFiles: RejectedUploadItem[];
  ignoredSystemFiles: string[];
  detectedFolderName: string;
  hasSubfolders: boolean;
  totalSize: number;
}

export type UploadItemStatus = 'queued' | 'uploading' | 'success' | 'error' | 'canceled';

export interface UploadItemProgress {
  clientId: string;
  fileName: string;
  relativePath: string;
  fileSize: number;
  status: UploadItemStatus;
  progress: number; // 0-100
  bytesTransferred: number;
  errorMessage?: string;
}

export type FolderUploadMode = 'new_version' | 'replace';

export interface FolderGroup {
  folderName: string;
  latestVersion: number;
  totalSize: number;
  files: EmbroideryFile[];
  subfolders: Array<{
    subfolderPath: string; // '' for root of folderName
    files: EmbroideryFile[];
  }>;
}

interface WebKitFileSystemEntry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath: string;
}

interface WebKitFileEntry extends WebKitFileSystemEntry {
  file: (success: (file: File) => void, error?: (err: DOMException) => void) => void;
}

interface WebKitDirectoryReader {
  readEntries: (
    success: (entries: WebKitFileSystemEntry[]) => void,
    error?: (err: DOMException) => void
  ) => void;
}

interface WebKitDirectoryEntry extends WebKitFileSystemEntry {
  createReader: () => WebKitDirectoryReader;
}

function generateSafeId(prefix: string): string {
  const randomPart = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${randomPart}`;
}

function clampString(val: string, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

export function getFileExtension(fileName: string): string {
  const base = fileName.split('/').pop() ?? fileName;
  const idx = base.lastIndexOf('.');
  if (idx <= 0) return '';
  return base.slice(idx).toLowerCase();
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function sanitizePathSegment(segment: string, fallback = 'item'): string {
  const cleaned = segment
    .replace(/[\\]+/g, '/')
    .replace(/\.\./g, '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[^\w.\-() ]+/g, '_')
    .trim();
  return cleaned.slice(0, 120) || fallback;
}

export function sanitizeRelativePath(rawPath: string): string {
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = normalized
    .split('/')
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && p !== '.' && p !== '..');
  return parts.map((p) => sanitizePathSegment(p, 'file')).join('/');
}

export function isIgnoredSystemFile(relativePath: string): boolean {
  const normalized = relativePath.replace(/\\/g, '/');
  const segments = normalized.split('/').filter(Boolean);
  if (segments.some((seg) => seg === '__MACOSX')) return true;
  const fileName = (segments[segments.length - 1] ?? '').toLowerCase();
  if (!fileName) return true;
  if (fileName.startsWith('._')) return true;
  return (IGNORED_SYSTEM_FILE_NAMES as readonly string[]).includes(fileName);
}

export function detectFolderPickerSupport(): {
  supported: boolean;
  isLikelyMobile: boolean;
} {
  if (typeof document === 'undefined' || typeof navigator === 'undefined') {
    return { supported: true, isLikelyMobile: false };
  }
  const input = document.createElement('input');
  const hasAttr = 'webkitdirectory' in input;
  const ua = navigator.userAgent || '';
  const isLikelyMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  return {
    supported: hasAttr && !isLikelyMobile,
    isLikelyMobile,
  };
}

/**
 * Extracts files from a standard <input type="file"> or <input webkitdirectory multiple> FileList.
 */
export function extractFilesFromFileList(fileList: FileList | File[]): RawPickedFile[] {
  const list = Array.from(fileList);
  return list.map((file) => {
    const webkitRel = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
    const rawRel = webkitRel && webkitRel.trim().length > 0 ? webkitRel : file.name;
    return {
      file,
      relativePath: rawRel.replace(/\\/g, '/').replace(/^\/+/, ''),
    };
  });
}

async function readAllDirectoryEntries(
  dirEntry: WebKitDirectoryEntry
): Promise<WebKitFileSystemEntry[]> {
  const reader = dirEntry.createReader();
  const allEntries: WebKitFileSystemEntry[] = [];

  const readBatch = (): Promise<WebKitFileSystemEntry[]> =>
    new Promise((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });

  // Chrome's readEntries returns up to 100 entries per call; loop until empty
  while (true) {
    const batch = await readBatch();
    if (!batch || batch.length === 0) break;
    allEntries.push(...batch);
  }
  return allEntries;
}

async function traverseEntry(
  entry: WebKitFileSystemEntry,
  parentPrefix: string,
  collector: RawPickedFile[]
): Promise<void> {
  if (entry.isFile) {
    const fileEntry = entry as WebKitFileEntry;
    const file = await new Promise<File>((resolve, reject) => {
      fileEntry.file(resolve, reject);
    });
    const rel = parentPrefix ? `${parentPrefix}/${entry.name}` : entry.name;
    collector.push({ file, relativePath: rel });
    return;
  }

  if (entry.isDirectory) {
    const dirEntry = entry as WebKitDirectoryEntry;
    const nextPrefix = parentPrefix ? `${parentPrefix}/${entry.name}` : entry.name;
    const children = await readAllDirectoryEntries(dirEntry);
    for (const child of children) {
      await traverseEntry(child, nextPrefix, collector);
    }
  }
}

/**
 * Recursively extracts files & nested folders from a drag-and-drop DataTransfer event
 * using DataTransferItem.webkitGetAsEntry().
 */
export async function extractFilesFromDataTransfer(
  dataTransfer: DataTransfer
): Promise<RawPickedFile[]> {
  const items = dataTransfer.items ? Array.from(dataTransfer.items) : [];
  const entries: WebKitFileSystemEntry[] = [];

  for (const item of items) {
    if (item.kind !== 'file') continue;
    const withWebkit = item as DataTransferItem & {
      webkitGetAsEntry?: () => WebKitFileSystemEntry | null;
    };
    if (typeof withWebkit.webkitGetAsEntry === 'function') {
      const entry = withWebkit.webkitGetAsEntry();
      if (entry) {
        entries.push(entry);
      }
    }
  }

  if (entries.length > 0) {
    const collector: RawPickedFile[] = [];
    for (const entry of entries) {
      await traverseEntry(entry, '', collector);
    }
    return collector;
  }

  // Fallback for browsers without webkitGetAsEntry
  if (dataTransfer.files && dataTransfer.files.length > 0) {
    return extractFilesFromFileList(dataTransfer.files);
  }

  return [];
}

/**
 * Validates raw picked files (ignores system files, rejects dangerous extensions,
 * rejects empty or >10MB files, caps at 200 files) and infers folder name.
 */
export function prepareFolderUpload(rawItems: RawPickedFile[]): PreparedFolderUpload {
  const validFiles: ValidatedUploadItem[] = [];
  const rejectedFiles: RejectedUploadItem[] = [];
  const ignoredSystemFiles: string[] = [];

  const topSegments = new Set<string>();
  let hasSubfolders = false;

  for (const item of rawItems) {
    const cleanRel = sanitizeRelativePath(item.relativePath || item.file.name);
    if (!cleanRel) continue;

    if (isIgnoredSystemFile(cleanRel)) {
      ignoredSystemFiles.push(cleanRel);
      continue;
    }

    const segments = cleanRel.split('/');
    const fileName = segments[segments.length - 1] || sanitizePathSegment(item.file.name, 'file');
    const fileExt = getFileExtension(fileName);

    if (segments.length > 1) {
      topSegments.add(segments[0]);
      if (segments.length > 2) {
        hasSubfolders = true;
      }
    }

    if ((DANGEROUS_FILE_EXTENSIONS as readonly string[]).includes(fileExt)) {
      rejectedFiles.push({
        fileName,
        relativePath: cleanRel,
        reason: `Tipe file berbahaya tidak diizinkan (${fileExt}).`,
      });
      continue;
    }

    if (item.file.size <= 0) {
      rejectedFiles.push({
        fileName,
        relativePath: cleanRel,
        reason: 'File kosong (0 byte).',
      });
      continue;
    }

    if (item.file.size > MAX_EMBROIDERY_FILE_SIZE_BYTES) {
      rejectedFiles.push({
        fileName,
        relativePath: cleanRel,
        reason: `Melebihi batas 10 MB (${formatFileSize(item.file.size)}).`,
      });
      continue;
    }

    if (validFiles.length >= MAX_FILES_PER_FOLDER_UPLOAD) {
      rejectedFiles.push({
        fileName,
        relativePath: cleanRel,
        reason: `Melebihi batas maksimal ${MAX_FILES_PER_FOLDER_UPLOAD} file per unggahan.`,
      });
      continue;
    }

    validFiles.push({
      clientId: generateSafeId('up'),
      file: item.file,
      fileName: clampString(fileName, 200),
      relativePath: clampString(cleanRel, 400),
      fileExt: clampString(fileExt, 20),
      fileSize: Math.round(item.file.size),
      contentType: clampString(item.file.type || 'application/octet-stream', 120),
    });
  }

  const todayStamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const detectedFolderName =
    topSegments.size === 1
      ? Array.from(topSegments)[0]
      : topSegments.size > 1
        ? `Folder_${todayStamp}`
        : `Desain_${todayStamp}`;

  const totalSize = validFiles.reduce((acc, f) => acc + f.fileSize, 0);

  return {
    validFiles,
    rejectedFiles,
    ignoredSystemFiles,
    detectedFolderName: clampString(sanitizePathSegment(detectedFolderName, 'Desain'), 100),
    hasSubfolders,
    totalSize,
  };
}

function mapStorageError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('storage/unauthorized')) {
    return 'Akses Firebase Storage ditolak. Pastikan Storage Rules untuk folder designs/ sudah aktif.';
  }
  if (raw.includes('storage/canceled')) {
    return 'Unggahan dibatalkan.';
  }
  if (raw.includes('storage/quota-exceeded')) {
    return 'Kuota penyimpanan Firebase Storage telah penuh.';
  }
  if (raw.includes('storage/retry-limit-exceeded')) {
    return 'Koneksi terputus saat mengunggah. Silakan ulangi file ini.';
  }
  return `Gagal unggah: ${raw}`;
}

export function subscribeEmbroideryFiles(
  spkId: string,
  onData: (files: EmbroideryFile[]) => void,
  onError: (err: Error) => void
): () => void {
  const path = `${WORK_ORDERS_COLLECTION}/${spkId}/${EMBROIDERY_FILES_SUBCOLLECTION}`;
  const filesRef = collection(db, WORK_ORDERS_COLLECTION, spkId, EMBROIDERY_FILES_SUBCOLLECTION);
  const q = query(filesRef, where('spkId', '==', spkId), limit(500));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: EmbroideryFile[] = snapshot.docs
        .map((docSnap) => {
          const d = docSnap.data();
          const fileName = String(d.fileName ?? '');
          const relativePath = String(d.relativePath ?? '') || fileName;
          const inferredFolder = relativePath.includes('/')
            ? relativePath.split('/')[0]
            : 'Umum';
          return {
            id: docSnap.id,
            spkId: String(d.spkId ?? spkId),
            fileName,
            relativePath,
            folderName: String(d.folderName ?? '') || inferredFolder,
            fileSize: Number(d.fileSize ?? 0),
            fileExt: String(d.fileExt ?? ''),
            contentType: String(d.contentType ?? 'application/octet-stream'),
            downloadUrl: String(d.downloadUrl ?? ''),
            storagePath: String(d.storagePath ?? ''),
            version: Number(d.version ?? 1),
            uploadedBy: String(d.uploadedBy ?? 'Desainer Bordir'),
            uploadedAt: d.uploadedAt instanceof Timestamp ? d.uploadedAt : null,
            notes: String(d.notes ?? ''),
          };
        })
        .sort((a, b) => {
          if (b.version !== a.version) return b.version - a.version;
          return a.relativePath.localeCompare(b.relativePath);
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

/**
 * Groups EmbroideryFile records by root folderName and then by subfolder path
 * for clean folder-tree rendering in both DesignerPage and SpkCard.
 */
export function groupFilesByFolder(files: EmbroideryFile[]): FolderGroup[] {
  const byFolder = new Map<string, EmbroideryFile[]>();

  for (const file of files) {
    const folder = file.folderName || 'Umum';
    const arr = byFolder.get(folder) ?? [];
    arr.push(file);
    byFolder.set(folder, arr);
  }

  const groups: FolderGroup[] = [];

  for (const [folderName, folderFiles] of byFolder.entries()) {
    const latestVersion = folderFiles.reduce((max, f) => Math.max(max, f.version), 1);
    const totalSize = folderFiles.reduce((sum, f) => sum + f.fileSize, 0);

    const subMap = new Map<string, EmbroideryFile[]>();
    for (const f of folderFiles) {
      let innerPath = f.relativePath || f.fileName;
      if (innerPath.startsWith(`${folderName}/`)) {
        innerPath = innerPath.slice(folderName.length + 1);
      }
      const parts = innerPath.split('/');
      const subfolderPath = parts.length > 1 ? parts.slice(0, -1).join('/') : '';
      const subArr = subMap.get(subfolderPath) ?? [];
      subArr.push(f);
      subMap.set(subfolderPath, subArr);
    }

    const subfolders = Array.from(subMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([subfolderPath, subFiles]) => ({
        subfolderPath,
        files: subFiles.sort((a, b) => {
          if (b.version !== a.version) return b.version - a.version;
          return a.fileName.localeCompare(b.fileName);
        }),
      }));

    groups.push({
      folderName,
      latestVersion,
      totalSize,
      files: folderFiles,
      subfolders,
    });
  }

  return groups.sort((a, b) => {
    if (b.latestVersion !== a.latestVersion) return b.latestVersion - a.latestVersion;
    return a.folderName.localeCompare(b.folderName);
  });
}

export interface BatchUploadController {
  cancel: () => void;
  promise: Promise<{
    succeededCount: number;
    failedCount: number;
    canceledCount: number;
    version: number;
    folderName: string;
  }>;
}

/**
 * Uploads a batch of validated files with max concurrency (default 3),
 * preserves subfolder relative paths under designs/{spkId}/{namaFolder}/{pathRelatif},
 * supports cancellation and single-file retry, optional full replacement, and logs summary.
 */
export function startDesignFolderUpload(params: {
  order: WorkOrder;
  items: ValidatedUploadItem[];
  folderName: string;
  existingFiles: EmbroideryFile[];
  mode: FolderUploadMode;
  versionOverride?: number;
  notes?: string;
  skipReplaceCleanup?: boolean;
  onItemUpdate: (update: UploadItemProgress) => void;
}): BatchUploadController {
  const {
    order,
    items,
    folderName,
    existingFiles,
    mode,
    versionOverride,
    notes = '',
    skipReplaceCleanup = false,
    onItemUpdate,
  } = params;

  const cleanFolderName = clampString(sanitizePathSegment(folderName, 'Desain'), 100);
  const cleanNotes = clampString(notes, 250);
  const maxVersion = existingFiles.reduce((max, f) => Math.max(max, f.version), 0);
  const targetVersion =
    versionOverride ?? (mode === 'replace' ? Math.max(1, maxVersion) : maxVersion + 1);

  let isCanceled = false;
  const activeTasks = new Set<UploadTask>();

  const cancel = () => {
    isCanceled = true;
    for (const task of activeTasks) {
      try {
        task.cancel();
      } catch {
        // Ignore already completed task
      }
    }
  };

  const promise = (async () => {
    let existingCountAfterReplace = existingFiles.length;

    // If replacing all existing files and this is the initial run (not a failed-only retry),
    // remove old Storage blobs & Firestore metadata first so the folder stays clean.
    if (mode === 'replace' && !skipReplaceCleanup && existingFiles.length > 0) {
      await deleteFilesInternal(order.id, existingFiles);
      existingCountAfterReplace = 0;
    }

    const uploadedDocs: Array<{
      id: string;
      fileName: string;
      relativePath: string;
      folderName: string;
      fileSize: number;
      fileExt: string;
      contentType: string;
      downloadUrl: string;
      storagePath: string;
    }> = [];

    let failedCount = 0;
    let canceledCount = 0;
    let cursor = 0;

    const uploadSingle = async (item: ValidatedUploadItem) => {
      if (isCanceled) {
        canceledCount += 1;
        onItemUpdate({
          clientId: item.clientId,
          fileName: item.fileName,
          relativePath: item.relativePath,
          fileSize: item.fileSize,
          status: 'canceled',
          progress: 0,
          bytesTransferred: 0,
          errorMessage: 'Dibatalkan oleh pengguna.',
        });
        return;
      }

      onItemUpdate({
        clientId: item.clientId,
        fileName: item.fileName,
        relativePath: item.relativePath,
        fileSize: item.fileSize,
        status: 'uploading',
        progress: 0,
        bytesTransferred: 0,
      });

      // Compute clean inner path relative to cleanFolderName to avoid duplicating folderName/folderName/...
      const normalizedRel = sanitizeRelativePath(item.relativePath);
      const innerRel = normalizedRel.startsWith(`${cleanFolderName}/`)
        ? normalizedRel.slice(cleanFolderName.length + 1)
        : normalizedRel;
      const storedRelPath = clampString(`${cleanFolderName}/${innerRel}`, 400);

      // Keep versioned folder segment in Storage when adding a new version over same folder name
      const storageFolderSegment =
        mode === 'new_version' && targetVersion > 1
          ? `${cleanFolderName}_v${targetVersion}`
          : cleanFolderName;
      const storagePath = clampString(
        `designs/${order.id}/${storageFolderSegment}/${innerRel}`,
        400
      );

      const storageRef = ref(storage, storagePath);

      try {
        const downloadUrl = await new Promise<string>((resolve, reject) => {
          const task = uploadBytesResumable(storageRef, item.file, {
            contentType: item.contentType || 'application/octet-stream',
            customMetadata: {
              spkId: order.id,
              noSpk: order.noSpk,
              folderName: cleanFolderName,
              relativePath: storedRelPath,
              version: String(targetVersion),
              uploadedBy: 'Desainer Bordir',
            },
          });
          activeTasks.add(task);

          task.on(
            'state_changed',
            (snapshot) => {
              const pct =
                snapshot.totalBytes > 0
                  ? Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)
                  : 0;
              onItemUpdate({
                clientId: item.clientId,
                fileName: item.fileName,
                relativePath: item.relativePath,
                fileSize: item.fileSize,
                status: 'uploading',
                progress: pct,
                bytesTransferred: snapshot.bytesTransferred,
              });
            },
            (err) => {
              activeTasks.delete(task);
              reject(err);
            },
            async () => {
              activeTasks.delete(task);
              try {
                const url = await getDownloadURL(task.snapshot.ref);
                resolve(url);
              } catch (urlErr) {
                reject(urlErr);
              }
            }
          );
        });

        uploadedDocs.push({
          id: generateSafeId('efile'),
          fileName: item.fileName,
          relativePath: storedRelPath,
          folderName: cleanFolderName,
          fileSize: item.fileSize,
          fileExt: item.fileExt,
          contentType: item.contentType,
          downloadUrl: downloadUrl.slice(0, 2000),
          storagePath,
        });

        onItemUpdate({
          clientId: item.clientId,
          fileName: item.fileName,
          relativePath: item.relativePath,
          fileSize: item.fileSize,
          status: 'success',
          progress: 100,
          bytesTransferred: item.fileSize,
        });
      } catch (err) {
        const rawMsg = err instanceof Error ? err.message : String(err);
        if (isCanceled || rawMsg.includes('storage/canceled')) {
          canceledCount += 1;
          onItemUpdate({
            clientId: item.clientId,
            fileName: item.fileName,
            relativePath: item.relativePath,
            fileSize: item.fileSize,
            status: 'canceled',
            progress: 0,
            bytesTransferred: 0,
            errorMessage: 'Unggahan dibatalkan.',
          });
        } else {
          failedCount += 1;
          onItemUpdate({
            clientId: item.clientId,
            fileName: item.fileName,
            relativePath: item.relativePath,
            fileSize: item.fileSize,
            status: 'error',
            progress: 0,
            bytesTransferred: 0,
            errorMessage: mapStorageError(err),
          });
        }
      }
    };

    const workers: Promise<void>[] = [];
    const workerCount = Math.min(FOLDER_UPLOAD_CONCURRENCY, items.length);

    for (let w = 0; w < workerCount; w++) {
      workers.push(
        (async () => {
          while (true) {
            const idx = cursor++;
            if (idx >= items.length) break;
            await uploadSingle(items[idx]);
          }
        })()
      );
    }

    await Promise.all(workers);

    // Commit Firestore metadata in safe batch chunks (max 400 writes per batch)
    if (uploadedDocs.length > 0) {
      const CHUNK_SIZE = 350;
      const uploadedBytes = uploadedDocs.reduce((sum, d) => sum + d.fileSize, 0);
      const nextTotalCount = existingCountAfterReplace + uploadedDocs.length;

      for (let i = 0; i < uploadedDocs.length; i += CHUNK_SIZE) {
        const slice = uploadedDocs.slice(i, i + CHUNK_SIZE);
        const isLastChunk = i + CHUNK_SIZE >= uploadedDocs.length;
        const batch = writeBatch(db);

        for (const meta of slice) {
          const fileDocRef = doc(
            db,
            WORK_ORDERS_COLLECTION,
            order.id,
            EMBROIDERY_FILES_SUBCOLLECTION,
            meta.id
          );
          batch.set(fileDocRef, {
            spkId: order.id,
            fileName: meta.fileName,
            relativePath: meta.relativePath,
            folderName: meta.folderName,
            fileSize: meta.fileSize,
            fileExt: meta.fileExt,
            contentType: meta.contentType,
            downloadUrl: meta.downloadUrl,
            storagePath: meta.storagePath,
            version: targetVersion,
            uploadedBy: 'Desainer Bordir',
            uploadedAt: serverTimestamp(),
            notes: cleanNotes,
          });
        }

        if (isLastChunk) {
          const spkDocRef = doc(db, WORK_ORDERS_COLLECTION, order.id);
          batch.update(spkDocRef, {
            embroideryFileCount: nextTotalCount,
            updatedAt: serverTimestamp(),
          });

          const logDocRef = doc(
            db,
            WORK_ORDERS_COLLECTION,
            order.id,
            'logs',
            generateSafeId('log_fup')
          );
          const modeVerb =
            mode === 'replace' && !skipReplaceCleanup
              ? `Folder "${cleanFolderName}" menggantikan file lama`
              : `Folder "${cleanFolderName}" diunggah (v${targetVersion})`;
          const noteSuffix = cleanNotes ? ` — ${cleanNotes}` : '';
          batch.set(logDocRef, {
            spkId: order.id,
            actorRole: 'Desainer Bordir',
            actionType: 'file_uploaded',
            message: clampString(
              `${modeVerb}: ${uploadedDocs.length} file (${formatFileSize(uploadedBytes)})${noteSuffix}`,
              VALIDATION_LIMITS.messageMax
            ),
            createdAt: serverTimestamp(),
          });
        }

        try {
          await batch.commit();
        } catch (error) {
          handleFirestoreError(
            error,
            OperationType.CREATE,
            `${WORK_ORDERS_COLLECTION}/${order.id}/${EMBROIDERY_FILES_SUBCOLLECTION}`
          );
        }
      }
    }

    return {
      succeededCount: uploadedDocs.length,
      failedCount,
      canceledCount,
      version: targetVersion,
      folderName: cleanFolderName,
    };
  })();

  return { cancel, promise };
}

async function deleteFilesInternal(spkId: string, targets: EmbroideryFile[]): Promise<void> {
  // Delete Storage blobs in parallel chunks (ignore object-not-found)
  const STORAGE_CONCURRENCY = 5;
  let idx = 0;
  const storageWorkers = Array.from(
    { length: Math.min(STORAGE_CONCURRENCY, targets.length) },
    async () => {
      while (true) {
        const current = idx++;
        if (current >= targets.length) break;
        const target = targets[current];
        if (!target.storagePath) continue;
        try {
          await deleteObject(ref(storage, target.storagePath));
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (!msg.includes('storage/object-not-found')) {
            throw new Error(mapStorageError(err));
          }
        }
      }
    }
  );
  await Promise.all(storageWorkers);

  // Delete Firestore metadata docs in chunks
  const CHUNK_SIZE = 400;
  for (let i = 0; i < targets.length; i += CHUNK_SIZE) {
    const slice = targets.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const fileDoc of slice) {
      batch.delete(
        doc(db, WORK_ORDERS_COLLECTION, spkId, EMBROIDERY_FILES_SUBCOLLECTION, fileDoc.id)
      );
    }
    await batch.commit();
  }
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
      `File desain dihapus: ${fileDoc.relativePath || fileDoc.fileName} (folder ${fileDoc.folderName}, v${fileDoc.version})`,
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

export async function deleteEmbroideryFolder(params: {
  order: WorkOrder;
  folderName: string;
  folderFiles: EmbroideryFile[];
  remainingCount: number;
}): Promise<void> {
  const { order, folderName, folderFiles, remainingCount } = params;
  if (folderFiles.length === 0) return;

  const folderPath = `${WORK_ORDERS_COLLECTION}/${order.id}/${EMBROIDERY_FILES_SUBCOLLECTION}`;
  try {
    await deleteFilesInternal(order.id, folderFiles);

    const batch = writeBatch(db);
    const spkDocRef = doc(db, WORK_ORDERS_COLLECTION, order.id);
    const logDocRef = doc(
      db,
      WORK_ORDERS_COLLECTION,
      order.id,
      'logs',
      generateSafeId('log_fold_del')
    );

    batch.update(spkDocRef, {
      embroideryFileCount: Math.max(0, remainingCount),
      updatedAt: serverTimestamp(),
    });
    batch.set(logDocRef, {
      spkId: order.id,
      actorRole: 'Desainer Bordir',
      actionType: 'file_deleted',
      message: clampString(
        `Folder desain "${folderName}" dihapus (${folderFiles.length} file).`,
        VALIDATION_LIMITS.messageMax
      ),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, folderPath);
  }
}

export interface ZipProgressState {
  phase: 'downloading' | 'zipping';
  current: number;
  total: number;
  percent: number;
}

/**
 * Downloads all files for an SPK and packages them into a single ZIP archive
 * preserving full folder/subfolder structure on the client using JSZip.
 */
export async function downloadSpkFilesAsZip(params: {
  order: WorkOrder;
  files: EmbroideryFile[];
  onProgress?: (state: ZipProgressState) => void;
}): Promise<{ includedCount: number; failedFiles: string[] }> {
  const { order, files, onProgress } = params;
  if (files.length === 0) {
    throw new Error('Belum ada file desain untuk diunduh.');
  }

  const zip = new JSZip();
  const failedFiles: string[] = [];
  const usedPaths = new Set<string>();
  let includedCount = 0;

  // Fetch files sequentially/small parallel batches to avoid overwhelming mobile browsers
  const FETCH_CONCURRENCY = 3;
  let completedFetches = 0;
  let cursor = 0;

  const fetchOne = async (file: EmbroideryFile) => {
    try {
      const response = await fetch(file.downloadUrl);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const blob = await response.blob();

      // Build unique ZIP path preserving folder/subfolder structure
      let zipPath = sanitizeRelativePath(file.relativePath || `${file.folderName}/${file.fileName}`);
      if (!zipPath) zipPath = file.fileName;
      if (usedPaths.has(zipPath)) {
        const dotIdx = zipPath.lastIndexOf('.');
        const suffix = `_v${file.version}_${file.id.slice(-4)}`;
        zipPath =
          dotIdx > 0
            ? `${zipPath.slice(0, dotIdx)}${suffix}${zipPath.slice(dotIdx)}`
            : `${zipPath}${suffix}`;
      }
      usedPaths.add(zipPath);
      zip.file(zipPath, blob);
      includedCount += 1;
    } catch {
      failedFiles.push(file.relativePath || file.fileName);
    } finally {
      completedFetches += 1;
      onProgress?.({
        phase: 'downloading',
        current: completedFetches,
        total: files.length,
        percent: Math.round((completedFetches / files.length) * 70),
      });
    }
  };

  const workers = Array.from({ length: Math.min(FETCH_CONCURRENCY, files.length) }, async () => {
    while (true) {
      const i = cursor++;
      if (i >= files.length) break;
      await fetchOne(files[i]);
    }
  });
  await Promise.all(workers);

  if (includedCount === 0) {
    throw new Error(
      'Gagal mengunduh file dari Firebase Storage (periksa koneksi atau konfigurasi CORS bucket).'
    );
  }

  const zipBlob = await zip.generateAsync(
    { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } },
    (metadata) => {
      onProgress?.({
        phase: 'zipping',
        current: includedCount,
        total: files.length,
        percent: 70 + Math.round((metadata.percent / 100) * 30),
      });
    }
  );

  const safeSpkCode = sanitizePathSegment(order.noSpk || order.id, 'SPK');
  const url = URL.createObjectURL(zipBlob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${safeSpkCode}-desain-bordir.zip`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);

  return { includedCount, failedFiles };
}
