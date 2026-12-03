import { Timestamp } from 'firebase/firestore';

export type BranchName = 'Bordir KTJ' | 'Bordir Sakura' | 'Bordir Candi Abang';

export const ALL_BRANCHES: BranchName[] = [
  'Bordir KTJ',
  'Bordir Sakura',
  'Bordir Candi Abang',
];

export const PRESET_EMBROIDERY_POINTS = [
  'Dada Kanan',
  'Dada Kiri',
  'Badan Belakang',
  'Tangan Kanan',
  'Tangan Kiri',
  'Saku Kanan',
  'Saku Kiri',
] as const;

export type PresetEmbroideryPoint = (typeof PRESET_EMBROIDERY_POINTS)[number];

export type EmbroideryTaskStatus = 'pending' | 'in_progress' | 'completed';

export interface EmbroideryPointTask {
  id: string;
  name: string;
  targetQty: number;
  doneQty: number;
  status: EmbroideryTaskStatus;
}

export interface EmbroideryPointInput {
  id: string;
  name: string;
  targetQty: number;
  doneQty?: number;
}

export type PriorityLevel = 'Normal' | 'Urgent';
export type DstStatus = 'Ready' | 'Belum Ready';
export type SpkStatus = 'active' | 'completed';

export type UserRoleId = 'kepala_divisi' | 'ktj' | 'sakura' | 'candi_abang' | 'desainer';

export type ActorRoleName = 'Kepala Divisi' | BranchName | 'Desainer Bordir';

export interface RoleSession {
  id: UserRoleId;
  label: string;
  actorName: ActorRoleName;
  branch: BranchName | null;
  isHead: boolean;
  isDesigner: boolean;
}

export type ActivityActionType =
  | 'created'
  | 'edited'
  | 'transferred'
  | 'progress'
  | 'hold'
  | 'resolved'
  | 'completed'
  | 'reopened'
  | 'file_uploaded'
  | 'file_deleted'
  | 'drive_link_updated';

export interface EmbroideryFile {
  id: string;
  spkId: string;
  fileName: string;
  relativePath: string;
  folderName: string;
  fileSize: number;
  fileExt: string;
  contentType: string;
  downloadUrl: string;
  storagePath: string;
  version: number;
  uploadedBy: string;
  uploadedAt: Timestamp | null;
  notes: string;
}

export const DANGEROUS_FILE_EXTENSIONS = [
  '.exe',
  '.bat',
  '.cmd',
  '.com',
  '.msi',
  '.scr',
  '.js',
  '.mjs',
  '.cjs',
  '.sh',
  '.bash',
  '.ps1',
  '.vbs',
  '.jar',
  '.dll',
] as const;

export const IGNORED_SYSTEM_FILE_NAMES = [
  '.ds_store',
  'thumbs.db',
  'desktop.ini',
  'icon\r',
] as const;

export const MAX_EMBROIDERY_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB per file
export const MAX_FILES_PER_FOLDER_UPLOAD = 200; // Max 200 files per batch
export const FOLDER_UPLOAD_CONCURRENCY = 3; // 3 concurrent uploads

export interface WorkOrder {
  id: string;
  noSpk: string;
  namaSpk: string;
  branch: BranchName;
  targetQty: number;
  jenisBordir: string;
  jarakBordir: string;
  deadline: string; // YYYY-MM-DD
  priority: PriorityLevel;
  dstStatus: DstStatus;
  kodeBenang: string;
  designImage: string;
  points: EmbroideryPointTask[];
  /** Legacy fields kept optional for backward-compatible reading of older Firestore docs */
  activePoints?: string[];
  progress?: Record<string, number>;
  progressPercent: number;
  status: SpkStatus;
  isHold: boolean;
  holdReason: string;
  holdReportedBy: string;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
  completedAt?: Timestamp | null;
  embroideryFileCount?: number;
  /** Optional Google Drive folder link managed by Desainer Bordir */
  driveFolderUrl?: string;
  driveFolderUpdatedBy?: string;
  driveFolderUpdatedAt?: Timestamp | null;
}

export interface WorkOrderFormInput {
  noSpk: string;
  namaSpk: string;
  branch: BranchName;
  targetQty: number;
  jenisBordir: string;
  jarakBordir: string;
  deadline: string;
  priority: PriorityLevel;
  dstStatus: DstStatus;
  kodeBenang: string;
  designImage: string;
  points: EmbroideryPointInput[];
}

export interface ActivityLog {
  id: string;
  spkId: string;
  actorRole: string;
  actionType: ActivityActionType;
  message: string;
  createdAt: Timestamp | null;
}

export const HOLD_REASON_PRESETS = [
  'Benang habis',
  'Mesin trouble',
  'File DST error',
  'Bahan belum lengkap',
  'Menunggu konfirmasi desain',
] as const;

export const BRANCH_STYLES: Record<
  BranchName,
  {
    badge: string;
    softBg: string;
    border: string;
    activeRing: string;
    accentText: string;
    shortLabel: string;
  }
> = {
  'Bordir KTJ': {
    badge: 'bg-sky-100 text-sky-800',
    softBg: 'bg-sky-50/70',
    border: 'border-sky-200/80',
    activeRing: 'ring-2 ring-sky-400 border-sky-300',
    accentText: 'text-sky-700',
    shortLabel: 'KTJ',
  },
  'Bordir Sakura': {
    badge: 'bg-pink-100 text-pink-800',
    softBg: 'bg-pink-50/70',
    border: 'border-pink-200/80',
    activeRing: 'ring-2 ring-pink-400 border-pink-300',
    accentText: 'text-pink-700',
    shortLabel: 'Sakura',
  },
  'Bordir Candi Abang': {
    badge: 'bg-violet-100 text-violet-800',
    softBg: 'bg-violet-50/70',
    border: 'border-violet-200/80',
    activeRing: 'ring-2 ring-violet-400 border-violet-300',
    accentText: 'text-violet-700',
    shortLabel: 'Candi Abang',
  },
};

export const TASK_STATUS_STYLES: Record<
  EmbroideryTaskStatus,
  { label: string; badge: string }
> = {
  pending: {
    label: 'Belum Mulai',
    badge: 'bg-slate-100 text-slate-600',
  },
  in_progress: {
    label: 'Dikerjakan',
    badge: 'bg-sky-100 text-sky-800',
  },
  completed: {
    label: 'Selesai',
    badge: 'bg-emerald-100 text-emerald-800',
  },
};

// Synchronized verbatim with firebase-blueprint.json constraints
export const VALIDATION_LIMITS = {
  noSpkMax: 50,
  namaSpkMax: 120,
  jenisBordirMax: 80,
  jarakBordirMax: 160,
  kodeBenangMax: 250,
  designImageMax: 350000,
  holdReasonMax: 250,
  messageMax: 300,
  pointNameMax: 80,
  maxPointsPerSpk: 30,
  driveFolderUrlMax: 2000,
  targetQtyMin: 1,
  targetQtyMax: 1000000,
  deadlinePattern: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
} as const;
