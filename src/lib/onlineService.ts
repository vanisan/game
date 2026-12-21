import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';

export const ALLOWED_EQ_KEYS = [
  'armor',
  'legs',
  'boots',
  'weapon',
  'helm',
  'cape',
  'hands',
  'shield',
] as const;

export const ALLOWED_CLASSES = new Set([
  'barb',
  'pala',
  'dancer',
  'rogue',
  'archer',
  'mage',
  'shaman',
  'priest',
]);

export interface PresencePayload {
  uid: string;
  name: string;
  cls: string;
  lvl: number;
  zone: number;
  x: number;
  y: number;
  dir: 'u' | 'd' | 's';
  flip: boolean;
  skin: number;
  hair: number;
  style: number;
  up: number;
  side: '' | 'hell' | 'heaven';
  eq: Record<string, string>;
  moving: boolean;
  swing: number;
  vx: number;
  vy: number;
}

export interface RemotePlayer extends PresencePayload {
  updatedAtMs: number;
}

export interface ChatMsg {
  id: string;
  uid: string;
  name: string;
  cls: string;
  lvl: number;
  zone: number;
  channel: 'world' | 'zone';
  text: string;
  createdAtMs: number;
}

function deepSanitize<T>(val: T): T {
  if (val === undefined || typeof val === 'function' || typeof val === 'symbol') {
    return null as unknown as T;
  }
  if (val === null || typeof val === 'boolean' || typeof val === 'string') {
    return val;
  }
  if (typeof val === 'number') {
    return (Number.isFinite(val) ? val : 0) as unknown as T;
  }
  if (Array.isArray(val)) {
    return val.map((item) => deepSanitize(item)) as unknown as T;
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
      out[k] = deepSanitize(v);
    }
    return out as T;
  }
  return null as unknown as T;
}

function sanitizeEq(eq: Record<string, unknown> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!eq || typeof eq !== 'object') return out;
  for (const k of ALLOWED_EQ_KEYS) {
    const v = eq[k];
    if (typeof v === 'string' && v.length > 0 && v.length <= 40) {
      out[k] = v;
    }
  }
  return out;
}

function clampNum(n: unknown, min: number, max: number, fallback = min): number {
  const v = typeof n === 'number' && Number.isFinite(n) ? n : fallback;
  return Math.max(min, Math.min(max, v));
}

function toMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'object' && 'toMillis' in (ts as Timestamp)) {
    return (ts as Timestamp).toMillis();
  }
  if (typeof ts === 'number') return ts;
  return 0;
}

/* ===== Cloud Saves (/users/{uid}) ===== */
export async function loadCloudSlots(uid: string): Promise<(Record<string, unknown> | null)[] | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    if (!Array.isArray(data.slots)) return null;
    return [0, 1, 2].map((i) => {
      const s = data.slots[i];
      return s && typeof s === 'object' && !Array.isArray(s) ? (s as Record<string, unknown>) : null;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveCloudSlots(
  uid: string,
  displayName: string,
  slots: (Record<string, unknown> | null)[],
): Promise<void> {
  const path = `users/${uid}`;
  const cleanSlots = [0, 1, 2].map((i) => {
    const s = slots[i];
    if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
    return deepSanitize(s);
  });
  try {
    await setDoc(doc(db, 'users', uid), {
      ownerId: uid,
      displayName: (displayName || 'Игрок').slice(0, 60),
      slots: cleanSlots,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/* ===== Live Presence (/presence/{uid}) ===== */
export async function writePresence(p: PresencePayload): Promise<void> {
  const path = `presence/${p.uid}`;
  const safeCls = ALLOWED_CLASSES.has(p.cls) ? p.cls : 'barb';
  const safeDir = p.dir === 'u' || p.dir === 's' ? p.dir : 'd';
  const safeSide = p.side === 'hell' || p.side === 'heaven' ? p.side : '';
  const safeName = (p.name || 'Герой').trim().slice(0, 20) || 'Герой';
  try {
    await setDoc(doc(db, 'presence', p.uid), {
      uid: p.uid,
      name: safeName,
      cls: safeCls,
      lvl: Math.round(clampNum(p.lvl, 1, 60, 1)),
      zone: Math.round(clampNum(p.zone, 0, 30, 0)),
      x: Math.round(clampNum(p.x, 0, 4000, 0) * 10) / 10,
      y: Math.round(clampNum(p.y, 0, 4000, 0) * 10) / 10,
      dir: safeDir,
      flip: !!p.flip,
      skin: Math.round(clampNum(p.skin, 0, 10, 0)),
      hair: Math.round(clampNum(p.hair, 0, 16, 0)),
      style: Math.round(clampNum(p.style, 0, 10, 0)),
      up: Math.round(clampNum(p.up, 0, 15, 0)),
      side: safeSide,
      eq: sanitizeEq(p.eq),
      moving: !!p.moving,
      swing: Math.round(clampNum(p.swing, 0, 1000000, 0)),
      vx: Math.round(clampNum(p.vx, -200, 200, 0) * 10) / 10,
      vy: Math.round(clampNum(p.vy, -200, 200, 0) * 10) / 10,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function clearPresence(uid: string): Promise<void> {
  const path = `presence/${uid}`;
  try {
    await deleteDoc(doc(db, 'presence', uid));
  } catch {
    // Non-fatal if already removed or offline
  }
}

export function subscribeZonePresence(
  zone: number,
  myUid: string,
  onPlayers: (players: RemotePlayer[]) => void,
): Unsubscribe {
  const path = 'presence';
  const safeZone = Math.round(clampNum(zone, 0, 30, 0));
  const q = query(
    collection(db, path),
    where('zone', '==', safeZone),
    limit(30),
  );
  return onSnapshot(
    q,
    (snap) => {
      const now = Date.now();
      const list: RemotePlayer[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        if (!d || d.uid === myUid) return;
        const updatedAtMs = toMs(d.updatedAt);
        // Hide players inactive for more than 45 seconds
        if (updatedAtMs > 0 && now - updatedAtMs > 45000) return;
        list.push({
          uid: String(d.uid),
          name: String(d.name || 'Герой').slice(0, 20),
          cls: ALLOWED_CLASSES.has(d.cls) ? d.cls : 'barb',
          lvl: clampNum(d.lvl, 1, 60, 1),
          zone: clampNum(d.zone, 0, 30, 0),
          x: clampNum(d.x, 0, 4000, 0),
          y: clampNum(d.y, 0, 4000, 0),
          dir: d.dir === 'u' || d.dir === 's' ? d.dir : 'd',
          flip: !!d.flip,
          skin: clampNum(d.skin, 0, 10, 0),
          hair: clampNum(d.hair, 0, 16, 0),
          style: clampNum(d.style, 0, 10, 0),
          up: clampNum(d.up, 0, 15, 0),
          side: d.side === 'hell' || d.side === 'heaven' ? d.side : '',
          eq: sanitizeEq(d.eq),
          moving: !!d.moving,
          swing: clampNum(d.swing, 0, 1000000, 0),
          vx: clampNum(d.vx, -200, 200, 0),
          vy: clampNum(d.vy, -200, 200, 0),
          updatedAtMs: updatedAtMs || now,
        });
      });
      onPlayers(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

/* ===== Real-time Chat (/chat/{msgId}) ===== */
const CHAT_EPOCH = new Date('2025-01-01T00:00:00Z');

export function subscribeChat(onMessages: (msgs: ChatMsg[]) => void): Unsubscribe {
  const path = 'chat';
  const q = query(
    collection(db, path),
    where('createdAt', '>', CHAT_EPOCH),
    orderBy('createdAt', 'desc'),
    limit(40),
  );
  return onSnapshot(
    q,
    (snap) => {
      const msgs: ChatMsg[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        msgs.push({
          id: docSnap.id,
          uid: String(d.uid || ''),
          name: String(d.name || 'Герой').slice(0, 20),
          cls: ALLOWED_CLASSES.has(d.cls) ? d.cls : 'barb',
          lvl: clampNum(d.lvl, 1, 60, 1),
          zone: clampNum(d.zone, 0, 30, 0),
          channel: d.channel === 'zone' ? 'zone' : 'world',
          text: String(d.text || '').slice(0, 200),
          createdAtMs: toMs(d.createdAt) || Date.now(),
        });
      });
      msgs.reverse();
      onMessages(msgs);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function sendChatMessage(input: {
  uid: string;
  name: string;
  cls: string;
  lvl: number;
  zone: number;
  channel: 'world' | 'zone';
  text: string;
}): Promise<void> {
  const text = input.text.trim().slice(0, 200);
  if (!text) return;
  const path = 'chat';
  try {
    await addDoc(collection(db, path), {
      uid: input.uid,
      name: (input.name || 'Герой').trim().slice(0, 20) || 'Герой',
      cls: ALLOWED_CLASSES.has(input.cls) ? input.cls : 'barb',
      lvl: Math.round(clampNum(input.lvl, 1, 60, 1)),
      zone: Math.round(clampNum(input.zone, 0, 30, 0)),
      channel: input.channel === 'zone' ? 'zone' : 'world',
      text,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
