import { initializeApp } from 'firebase/app';
import { getAuth, onAuthStateChanged, signInAnonymously, User } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import appletFirebaseConfig from '../../firebase-applet-config.json';

// Allow optional Vite env overrides for Vercel deployments while defaulting to firebase-applet-config.json
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || appletFirebaseConfig.apiKey,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || appletFirebaseConfig.authDomain,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || appletFirebaseConfig.projectId,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || appletFirebaseConfig.storageBucket,
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || appletFirebaseConfig.messagingSenderId,
  appId: import.meta.env.VITE_FIREBASE_APP_ID || appletFirebaseConfig.appId,
};

const rawDatabaseId = (
  import.meta.env.VITE_FIREBASE_DATABASE_ID ||
  appletFirebaseConfig.firestoreDatabaseId ||
  ''
).trim();
const firestoreDatabaseId =
  rawDatabaseId && rawDatabaseId !== '(default)' ? rawDatabaseId : '';

export const activeFirebaseProjectId = firebaseConfig.projectId;
export const activeFirestoreDatabaseId = firestoreDatabaseId || '(default)';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = firestoreDatabaseId
  ? getFirestore(app, firestoreDatabaseId)
  : getFirestore(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export interface MappedFirebaseAuthError {
  code: string;
  title: string;
  message: string;
  isProviderDisabled: boolean;
}

export function mapFirebaseAuthError(error: unknown): MappedFirebaseAuthError {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const rawMessage = error instanceof Error ? error.message : String(error);

  if (
    code === 'auth/admin-restricted-operation' ||
    code === 'auth/operation-not-allowed' ||
    rawMessage.includes('admin-restricted-operation') ||
    rawMessage.includes('operation-not-allowed')
  ) {
    return {
      code: code || 'auth/operation-not-allowed',
      title: 'Anonymous Authentication Belum Aktif',
      message: `Login anonim belum diaktifkan di Firebase Console untuk project "${activeFirebaseProjectId}". Aktifkan di Firebase Console → Authentication → Sign-in method → Anonymous → Enable, lalu klik "Coba Hubungkan Ulang".`,
      isProviderDisabled: true,
    };
  }

  if (code === 'auth/network-request-failed' || rawMessage.includes('network-request-failed')) {
    return {
      code: 'auth/network-request-failed',
      title: 'Koneksi Jaringan Terputus',
      message:
        'Gagal menghubungi server autentikasi Firebase. Periksa koneksi internet Anda lalu coba lagi.',
      isProviderDisabled: false,
    };
  }

  if (code === 'auth/too-many-requests') {
    return {
      code: 'auth/too-many-requests',
      title: 'Terlalu Banyak Percobaan',
      message:
        'Permintaan autentikasi dibatasi sementara oleh Firebase. Tunggu beberapa saat lalu coba lagi.',
      isProviderDisabled: false,
    };
  }

  return {
    code: code || 'auth/unknown',
    title: 'Gagal Menghubungkan Sesi Firebase',
    message: `Autentikasi Firebase gagal (${code || 'unknown'}): ${rawMessage}`,
    isProviderDisabled: false,
  };
}

let hasTestedConnection = false;
let pendingAnonSignIn: Promise<User> | null = null;

async function testConnection() {
  if (hasTestedConnection) return;
  hasTestedConnection = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

/**
 * Ensures an anonymous Firebase Auth session exists (reusing any persisted user
 * detected by onAuthStateChanged first) before Firestore/Storage operations run.
 */
export async function ensureAnonymousAuth(): Promise<User> {
  if (auth.currentUser) {
    void testConnection();
    return auth.currentUser;
  }

  if (!pendingAnonSignIn) {
    pendingAnonSignIn = new Promise<User>((resolve, reject) => {
      const unsubscribe = onAuthStateChanged(
        auth,
        (existingUser) => {
          unsubscribe();
          if (existingUser) {
            void testConnection();
            resolve(existingUser);
            return;
          }

          signInAnonymously(auth)
            .then((credential) => {
              void testConnection();
              resolve(credential.user);
            })
            .catch((err) => {
              reject(err);
            });
        },
        (err) => {
          unsubscribe();
          reject(err);
        }
      );
    }).finally(() => {
      pendingAnonSignIn = null;
    });
  }

  return pendingAnonSignIn;
}

/**
 * Guards every Firestore/Storage read/write call so no operation runs before
 * Firebase Auth is signed in.
 */
export async function requireAuthReady(): Promise<User> {
  try {
    return await ensureAnonymousAuth();
  } catch (err) {
    const mapped = mapFirebaseAuthError(err);
    throw new Error(mapped.message);
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const user = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: user?.uid ?? null,
      email: user?.email ?? null,
      emailVerified: user?.emailVerified ?? null,
      isAnonymous: user?.isAnonymous ?? null,
      tenantId: user?.tenantId ?? null,
      providerInfo:
        user?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
