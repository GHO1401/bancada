// Persistência: IndexedDB, com localStorage como reserva e memória como último caso.

const DB_NAME = 'bancada';
const PREFIX = 'bancada:';
const BACKEND_FLAG = `${PREFIX}backend`;
const MAX_VERSIONS = 30;
const MAX_VERSION_CHARS = 6_000_000;
const MIN_VERSIONS = 5;

export class ConflictError extends Error {
  constructor() {
    super('O projeto foi alterado em outra aba.');
    this.name = 'ConflictError';
  }
}

export class MissingError extends Error {
  constructor() {
    super('O projeto foi excluído em outra aba.');
    this.name = 'MissingError';
  }
}

export function uid() {
  return crypto.randomUUID?.()
    ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export const isQuotaError = (error) =>
  error?.name === 'QuotaExceededError' || /quota/i.test(error?.message ?? '');

/* ---------- Backends ---------- */

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    const timer = setTimeout(() => reject(new Error('O banco de dados não respondeu.')), 8000);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('projects', { keyPath: 'id' });
      db.createObjectStore('versions', { keyPath: 'id' }).createIndex('projectId', 'projectId');
    };
    request.onsuccess = () => { clearTimeout(timer); resolve(request.result); };
    request.onerror = () => { clearTimeout(timer); reject(request.error); };
  });
}

async function indexedDbBackend() {
  let connection = null;

  async function database() {
    if (!connection) {
      connection = await openDatabase();
      connection.onclose = () => { connection = null; };
      connection.onversionchange = () => { connection.close(); connection = null; };
    }
    return connection;
  }

  // Resolve apenas quando a transação termina, ou seja, quando os dados foram gravados.
  async function transaction(store, mode, work) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode, { durability: 'strict' });
      let result;
      let failure;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure ?? tx.error ?? new Error('A gravação foi cancelada.'));
      const abort = (error) => { failure = error; tx.abort(); };
      work(tx.objectStore(store), (value) => { result = value; }, abort);
    });
  }

  const read = (store, make) => transaction(store, 'readonly', (os, done) => {
    const request = make(os);
    request.onsuccess = () => done(request.result);
  });

  await database();

  return {
    kind: 'indexeddb',
    get: (store, id) => read(store, (os) => os.get(id)),
    all: (store) => read(store, (os) => os.getAll()),
    byProject: (projectId) => read('versions', (os) => os.index('projectId').getAll(projectId)),
    put: (store, value) => transaction(store, 'readwrite', (os) => { os.put(value); }),
    remove: (store, id) => transaction(store, 'readwrite', (os) => { os.delete(id); }),
    // Leitura e escrita atômicas: é o que impede uma aba de sobrescrever a outra.
    mutate: (store, id, change) => transaction(store, 'readwrite', (os, done, abort) => {
      const request = os.get(id);
      request.onsuccess = () => {
        try {
          const next = change(request.result);
          if (next) os.put(next);
          done(next);
        } catch (error) {
          abort(error);
        }
      };
    }),
  };
}

function localStorageBackend() {
  const key = (store, id) => `${PREFIX}${store}:${id}`;
  const probe = `${PREFIX}probe`;
  localStorage.setItem(probe, '1');
  localStorage.removeItem(probe);

  const get = async (store, id) => {
    const raw = localStorage.getItem(key(store, id));
    return raw ? JSON.parse(raw) : undefined;
  };
  const put = async (store, value) => {
    localStorage.setItem(key(store, value.id), JSON.stringify(value));
  };
  const all = async (store) => Object.keys(localStorage)
    .filter((name) => name.startsWith(key(store, '')))
    .map((name) => JSON.parse(localStorage.getItem(name)));

  return {
    kind: 'localstorage',
    get,
    put,
    all,
    byProject: async (projectId) => (await all('versions')).filter((v) => v.projectId === projectId),
    remove: async (store, id) => localStorage.removeItem(key(store, id)),
    mutate: async (store, id, change) => {
      const next = change(await get(store, id));
      if (next) await put(store, next);
      return next;
    },
  };
}

function memoryBackend() {
  const stores = { projects: new Map(), versions: new Map() };
  const copy = (value) => (value === undefined ? value : { ...value });
  return {
    kind: 'memory',
    get: async (store, id) => copy(stores[store].get(id)),
    put: async (store, value) => { stores[store].set(value.id, copy(value)); },
    all: async (store) => [...stores[store].values()].map(copy),
    byProject: async (projectId) => [...stores.versions.values()].filter((v) => v.projectId === projectId),
    remove: async (store, id) => { stores[store].delete(id); },
    mutate: async (store, id, change) => {
      const next = change(copy(stores[store].get(id)));
      if (next) stores[store].set(id, copy(next));
      return next;
    },
  };
}

function readFlag() {
  try { return localStorage.getItem(BACKEND_FLAG); } catch { return null; }
}

function writeFlag(value) {
  try { localStorage.setItem(BACKEND_FLAG, value); } catch { /* sem localStorage */ }
}

async function pickBackend() {
  const previous = readFlag();
  if (previous !== 'localstorage') {
    try {
      const backend = await indexedDbBackend();
      writeFlag('indexeddb');
      return backend;
    } catch (error) {
      // Se já havia projetos no IndexedDB, abrir um armazenamento vazio pareceria perda de dados.
      if (previous === 'indexeddb') throw error;
    }
  }
  try {
    const backend = localStorageBackend();
    writeFlag('localstorage');
    return backend;
  } catch {
    return memoryBackend();
  }
}

/* ---------- Repositório ---------- */

export async function createRepository() {
  const backend = await pickBackend();

  async function listVersions(projectId) {
    const versions = await backend.byProject(projectId);
    return versions.sort((a, b) => b.createdAt - a.createdAt);
  }

  async function prune(projectId) {
    const versions = await listVersions(projectId);
    const size = (v) => v.html.length + v.css.length;
    let total = versions.reduce((sum, v) => sum + size(v), 0);
    while (versions.length > MIN_VERSIONS && (versions.length > MAX_VERSIONS || total > MAX_VERSION_CHARS)) {
      // Descarta primeiro as automáticas mais antigas; as manuais só quando não há outra opção.
      let index = versions.length - 1;
      while (index >= MIN_VERSIONS && versions[index].manual) index -= 1;
      if (index < MIN_VERSIONS) index = versions.length - 1;
      const [old] = versions.splice(index, 1);
      total -= size(old);
      await backend.remove('versions', old.id);
    }
  }

  async function freeSpace(projectId) {
    const versions = await listVersions(projectId);
    const removable = versions.slice(MIN_VERSIONS);
    for (const version of removable) await backend.remove('versions', version.id);
    return removable.length > 0;
  }

  return {
    kind: backend.kind,
    listVersions,

    async listProjects() {
      const projects = await backend.all('projects');
      return projects.sort((a, b) => b.updatedAt - a.updatedAt);
    },

    getProject: (id) => backend.get('projects', id),

    async createProject({ name, html = '', css = '', createdAt, updatedAt }) {
      const now = Date.now();
      const project = {
        id: uid(), name, html, css, rev: 1,
        createdAt: createdAt ?? now,
        updatedAt: updatedAt ?? now,
      };
      await backend.put('projects', project);
      return project;
    },

    async saveContent(id, { html, css }, baseRev) {
      const write = () => backend.mutate('projects', id, (current) => {
        if (!current) throw new MissingError();
        if (current.rev !== baseRev) throw new ConflictError();
        return { ...current, html, css, rev: current.rev + 1, updatedAt: Date.now() };
      });
      try {
        return await write();
      } catch (error) {
        // Sem espaço: o código atual vale mais que versões antigas.
        if (isQuotaError(error) && await freeSpace(id)) return write();
        throw error;
      }
    },

    renameProject: (id, name) => backend.mutate('projects', id, (current) => {
      if (!current) throw new MissingError();
      return { ...current, name };
    }),

    async deleteProject(id) {
      for (const version of await backend.byProject(id)) await backend.remove('versions', version.id);
      await backend.remove('projects', id);
    },

    async addVersion(projectId, { html, css }, reason, { manual = false, createdAt } = {}) {
      if (!html && !css) return null;
      const [latest] = await listVersions(projectId);
      if (createdAt === undefined && latest && latest.html === html && latest.css === css) {
        if (manual && !latest.manual) {
          const relabeled = { ...latest, reason, manual: true };
          await backend.put('versions', relabeled);
          return relabeled;
        }
        return latest;
      }
      const version = {
        id: uid(), projectId, html, css, reason, manual,
        createdAt: createdAt ?? Math.max(Date.now(), (latest?.createdAt ?? 0) + 1),
      };
      await backend.put('versions', version);
      await prune(projectId);
      return version;
    },

    async usage() {
      if (backend.kind === 'localstorage') {
        const used = Object.keys(localStorage)
          .reduce((sum, name) => sum + name.length + localStorage.getItem(name).length, 0);
        const quota = 5_000_000;
        return { used, quota, ratio: used / quota };
      }
      if (backend.kind === 'memory' || !navigator.storage?.estimate) return null;
      const { usage = 0, quota = 0 } = await navigator.storage.estimate();
      return { used: usage, quota, ratio: quota ? usage / quota : 0 };
    },
  };
}

/* ---------- Rascunhos de emergência ----------
   Gravação síncrona usada quando a aba está fechando ou o salvamento falha. */

export const drafts = {
  key: (projectId, tabId) => `${PREFIX}draft:${projectId}:${tabId}`,

  write(projectId, tabId, data) {
    try {
      localStorage.setItem(this.key(projectId, tabId), JSON.stringify(data));
      return true;
    } catch {
      return false;
    }
  },

  list(projectId) {
    try {
      const start = `${PREFIX}draft:${projectId}:`;
      return Object.keys(localStorage)
        .filter((name) => name.startsWith(start))
        .map((name) => {
          try { return { ...JSON.parse(localStorage.getItem(name)), key: name }; } catch { return null; }
        })
        .filter((draft) => draft && typeof draft.html === 'string' && typeof draft.css === 'string')
        .sort((a, b) => b.ts - a.ts);
    } catch {
      return [];
    }
  },

  remove(key) {
    try { localStorage.removeItem(key); } catch { /* nada a remover */ }
  },

  clear(projectId, tabId) {
    this.remove(this.key(projectId, tabId));
  },

  clearProject(projectId) {
    for (const draft of this.list(projectId)) this.remove(draft.key);
  },
};
