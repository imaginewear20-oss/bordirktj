import { RoleSession, UserRoleId } from '../types/embroidery';

const SESSION_STORAGE_KEY = 'bordirtrack_role_session_v1';

interface RoleConfig extends RoleSession {
  pin: string;
  subtitle: string;
}

const ROLE_CONFIGS: RoleConfig[] = [
  {
    id: 'kepala_divisi',
    label: 'Kepala Divisi',
    actorName: 'Kepala Divisi',
    branch: null,
    isHead: true,
    isDesigner: false,
    pin: '1234',
    subtitle: 'Input SPK & pantau seluruh cabang',
  },
  {
    id: 'ktj',
    label: 'Cabang KTJ',
    actorName: 'Bordir KTJ',
    branch: 'Bordir KTJ',
    isHead: false,
    isDesigner: false,
    pin: '1111',
    subtitle: 'Operator produksi Bordir KTJ',
  },
  {
    id: 'sakura',
    label: 'Cabang Sakura',
    actorName: 'Bordir Sakura',
    branch: 'Bordir Sakura',
    isHead: false,
    isDesigner: false,
    pin: '2222',
    subtitle: 'Operator produksi Bordir Sakura',
  },
  {
    id: 'candi_abang',
    label: 'Cabang Candi Abang',
    actorName: 'Bordir Candi Abang',
    branch: 'Bordir Candi Abang',
    isHead: false,
    isDesigner: false,
    pin: '3333',
    subtitle: 'Operator produksi Bordir Candi Abang',
  },
  {
    id: 'desainer',
    label: 'Desainer Bordir',
    actorName: 'Desainer Bordir',
    branch: null,
    isHead: false,
    isDesigner: true,
    pin: '4444',
    subtitle: 'Kelola link Google Drive desain semua cabang',
  },
];

export const ROLE_OPTIONS = ROLE_CONFIGS.map(({ pin: _pin, ...publicInfo }) => publicInfo);

export function verifyRolePin(roleId: UserRoleId, pinInput: string): RoleSession | null {
  const matched = ROLE_CONFIGS.find((role) => role.id === roleId && role.pin === pinInput.trim());
  if (!matched) {
    return null;
  }
  const { pin: _pin, subtitle: _subtitle, ...session } = matched;
  return session;
}

export function saveRoleSession(session: RoleSession): void {
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota errors in private mode
  }
}

export function loadRoleSession(): RoleSession | null {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RoleSession>;
    const validRole = ROLE_CONFIGS.find((r) => r.id === parsed.id);
    if (!validRole) return null;
    const { pin: _pin, subtitle: _subtitle, ...session } = validRole;
    return session;
  } catch {
    return null;
  }
}

export function clearRoleSession(): void {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
