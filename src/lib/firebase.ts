import { initializeApp } from 'firebase/app';
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  updateProfile,
  sendPasswordResetEmail,
  signOut,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDocFromServer,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const LOGIN_EMAIL_DOMAIN = 'aspen-valley.game';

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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function normalizeLoginToEmail(rawId: string): { email: string; displayName: string; isRealEmail: boolean } {
  const trimmed = rawId.trim();
  if (trimmed.includes('@')) {
    return {
      email: trimmed.toLowerCase(),
      displayName: trimmed.split('@')[0].slice(0, 20) || 'Игрок',
      isRealEmail: true,
    };
  }
  const safeId = trimmed.toLowerCase().replace(/[^a-z0-9._-]/g, '');
  return {
    email: `${safeId}@${LOGIN_EMAIL_DOMAIN}`,
    displayName: trimmed.slice(0, 20) || 'Игрок',
    isRealEmail: false,
  };
}

export function validateLoginId(rawId: string): string | null {
  const trimmed = rawId.trim();
  if (!trimmed) return 'Введите логин (ID).';
  if (trimmed.includes('@')) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return 'Введите корректный email или логин.';
    return null;
  }
  if (trimmed.length < 3) return 'Логин должен быть не короче 3 символов.';
  if (!/^[a-zA-Z0-9._-]+$/.test(trimmed)) {
    return 'Используйте в логине латинские буквы, цифры, «.», «_» или «-».';
  }
  return null;
}

export function formatAuthError(error: unknown): string {
  const code = (error as { code?: string } | null)?.code || '';
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Вход по логину и паролю ещё не включён в Firebase Console (Authentication → Sign-in method → Email/Password).';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
      return 'Неверный логин или пароль.';
    case 'auth/user-not-found':
      return 'Аккаунт не найден. Нажмите «Новый аккаунт», чтобы зарегистрироваться.';
    case 'auth/email-already-in-use':
      return 'Такой логин уже занят.';
    case 'auth/weak-password':
      return 'Пароль должен быть не короче 6 символов.';
    case 'auth/invalid-email':
      return 'Некорректный формат логина или email.';
    case 'auth/too-many-requests':
      return 'Слишком много попыток. Подождите немного и повторите.';
    case 'auth/network-request-failed':
      return 'Нет связи с сервером. Проверьте интернет.';
    default:
      return 'Ошибка подключения к серверу. Попробуйте ещё раз.';
  }
}

export async function signInWithLogin(rawId: string, password: string): Promise<User> {
  const { email } = normalizeLoginToEmail(rawId);
  const res = await signInWithEmailAndPassword(auth, email, password);
  return res.user;
}

export async function registerWithLogin(rawId: string, password: string): Promise<User> {
  const { email, displayName } = normalizeLoginToEmail(rawId);
  const res = await createUserWithEmailAndPassword(auth, email, password);
  await updateProfile(res.user, { displayName });
  return res.user;
}

export async function resetPasswordForEmail(rawEmail: string): Promise<void> {
  await sendPasswordResetEmail(auth, rawEmail.trim().toLowerCase());
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export { onAuthStateChanged, type User };
