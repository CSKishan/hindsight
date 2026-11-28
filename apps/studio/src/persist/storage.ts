/**
 * Browser storage for the autosave (SPEC §15): project.json in IndexedDB, and binary files (logo,
 * images, voiceover, fonts, original script and timing files) in the Origin Private File System,
 * falling back to IndexedDB where OPFS isn't available.
 */
const DB = 'hindsight';
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('project')) db.createObjectStore('project');
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB is unavailable'));
  });
}

let dbPromise: Promise<IDBDatabase> | null = null;
const db = () => (dbPromise ??= openDb());

function tx<T>(
  store: 'project' | 'files',
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  return db().then(
    (d) =>
      new Promise<T | undefined>((resolve, reject) => {
        const t = d.transaction(store, mode);
        const req = run(t.objectStore(store));
        t.oncomplete = () => resolve(req ? req.result : undefined);
        t.onerror = () => reject(t.error ?? new Error('IndexedDB write failed'));
        t.onabort = () => reject(t.error ?? new Error('IndexedDB write aborted'));
      }),
  );
}

export const readProjectJson = () =>
  tx<string>('project', 'readonly', (s) => s.get('current') as IDBRequest<string>);
export const writeProjectJson = (json: string) =>
  tx('project', 'readwrite', (s) => {
    s.put(json, 'current');
  });

/** A flat key → Blob store. */
export interface FileStore {
  kind: 'opfs' | 'indexeddb';
  get(key: string): Promise<Blob | undefined>;
  put(key: string, data: Blob): Promise<void>;
  keys(): Promise<string[]>;
  remove(key: string): Promise<void>;
}

const DIR = 'hindsight-autosave';
const safe = (key: string) => key.replace(/[^\w.-]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
const unsafe = (name: string) =>
  name.replace(/%([0-9a-f]+)/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));

async function opfsStore(): Promise<FileStore | null> {
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(DIR, { create: true });
    // Probe that writable files work here (some browsers only allow sync handles in workers).
    const probe = await dir.getFileHandle('.probe', { create: true });
    if (typeof probe.createWritable !== 'function') return null;
    return {
      kind: 'opfs',
      async get(key) {
        try {
          return await (await dir.getFileHandle(safe(key))).getFile();
        } catch {
          return undefined;
        }
      },
      async put(key, data) {
        const w = await (await dir.getFileHandle(safe(key), { create: true })).createWritable();
        await w.write(data);
        await w.close();
      },
      async keys() {
        const out: string[] = [];
        for await (const name of (dir as unknown as { keys(): AsyncIterable<string> }).keys())
          if (name !== '.probe') out.push(unsafe(name));
        return out;
      },
      async remove(key) {
        await dir.removeEntry(safe(key)).catch(() => undefined);
      },
    };
  } catch {
    return null;
  }
}

const idbStore: FileStore = {
  kind: 'indexeddb',
  get: (key) => tx<Blob>('files', 'readonly', (s) => s.get(key) as IDBRequest<Blob>),
  put: async (key, data) => {
    await tx('files', 'readwrite', (s) => {
      s.put(data, key);
    });
  },
  keys: async () =>
    ((await tx<IDBValidKey[]>('files', 'readonly', (s) => s.getAllKeys())) ?? []).map(String),
  remove: async (key) => {
    await tx('files', 'readwrite', (s) => {
      s.delete(key);
    });
  },
};

let storePromise: Promise<FileStore> | null = null;
export const fileStore = () => (storePromise ??= opfsStore().then((s) => s ?? idbStore));

/** Removes the autosave entirely (New project). */
export async function clearAutosave(): Promise<void> {
  await tx('project', 'readwrite', (s) => {
    s.delete('current');
  });
  const fs = await fileStore();
  for (const k of await fs.keys()) await fs.remove(k);
}
