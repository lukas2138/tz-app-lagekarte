// Posteingang: Übergaben von verbundenen Geräten, bis sie übernommen oder verworfen sind.
// Übernommen aus tz-app-einsatztagebuch. Nichts verlässt das Gerät.

import type { QuelleApp } from './kopplung';

export interface Post {
  /** SHA-256 der PDF – dieselbe PDF liegt nur einmal im Posteingang */
  h: string;
  quelle: QuelleApp;
  /** z. B. „Memo Nr. 3“ */
  titel: string;
  /** Name des Geräts, von dem die Übergabe kam */
  geraet: string;
  /** Eingang (ISO) */
  zeit: string;
  pdf: Blob;
}

const STORE = 'post';
let dbVersprechen: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  dbVersprechen ??= new Promise((ok, fehler) => {
    const r = indexedDB.open('tz-lagekarte-post', 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'h' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => {
      dbVersprechen = null;
      fehler(r.error);
    };
  });
  return dbVersprechen;
}

async function anfrage<T>(modus: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await db();
  return new Promise<T>((ok, fehler) => {
    const t = d.transaction(STORE, modus);
    const r = f(t.objectStore(STORE));
    t.oncomplete = () => ok(r.result as T);
    t.onerror = () => fehler(t.error);
    t.onabort = () => fehler(t.error ?? new Error('Speichern abgebrochen (Speicher voll?)'));
  });
}

/** älteste zuerst */
export async function alle(): Promise<Post[]> {
  return (await anfrage<Post[]>('readonly', (s) => s.getAll())).sort((a, b) => a.zeit.localeCompare(b.zeit));
}
export async function hole(h: string): Promise<Post | null> {
  return (await anfrage<Post | undefined>('readonly', (s) => s.get(h))) ?? null;
}
export const ablegen = (p: Post): Promise<void> => anfrage<unknown>('readwrite', (s) => s.put(p)).then(() => undefined);
export const entfernen = (h: string): Promise<void> => anfrage<unknown>('readwrite', (s) => s.delete(h)).then(() => undefined);
