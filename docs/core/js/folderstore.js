// A store in a folder that several persons reach, for trials and where no
// server can be used (TC-COL-03). The files lie in the folder as usual, and
// beside them a folder with every state handed in, so a state can be read
// again as the merge needs it. What another program changes in the files
// becomes a state of its own.
//
// A browser cannot create a file only if it is absent, so two computers in
// the same moment are kept apart by a lock file that is read back and kept
// fresh while its owner works. A computer that slept can lose the lock
// without knowing, so whoever writes looks at the lock again right before
// each file is replaced. What counts as handed in is one small file per state
// that names the state after it (`next`), written once and followed from the
// head, so a late write of the head cannot hide a state. A drive of the
// network fits. A folder a cloud service copies back and forth does not.

import { bytesOf, StoreError, textOf } from "./store.js";

const HISTORY = "teicrafter-history";
/** How long a lock file may stand unchanged before its owner counts as gone. */
const STALE = 30000;

/** The lock went to somebody else while this window was working. */
class Lost extends Error {}

/**
 * @typedef {{ own: () => Promise<void> }} Lock `own` throws Lost where the lock file names somebody else
 * @typedef {{ commit: string, parent: string | null, at: string, by: string, message: string, files: Record<string, string | null> }} Saved `files` maps each path to the checksum of its content
 * @param {{ folder: FileSystemDirectoryHandle, person: string, locks?: LockManager | null, wait?: number, stale?: number }} options `wait` is the pause in milliseconds before the lock file is read back
 * @returns {import("./store.js").Store & { person: () => Promise<{ id: string, name: string }> }}
 */
export function createFolderStore({ folder, person, locks = globalThis.navigator?.locks, wait = 150, stale = STALE }) {
  /** @param {string} path @param {boolean} [create] @returns {Promise<FileSystemFileHandle | null>} */
  async function handle(path, create = false) {
    const parts = path.split("/");
    if (parts.some((p) => !p || p === "." || p === "..")) throw new StoreError("refused", path);
    try {
      let at = folder;
      for (const part of parts.slice(0, -1)) at = await at.getDirectoryHandle(part, { create });
      return await at.getFileHandle(/** @type {string} */ (parts.at(-1)), { create });
    } catch (e) {
      if (!create && /** @type {any} */ (e)?.name === "NotFoundError") return null;
      throw problem(e, path);
    }
  }
  /** @param {string} path @returns {Promise<string | null>} */
  async function get(path) {
    const file = await handle(path);
    if (!file) return null;
    try {
      return textOf(await (await file.getFile()).arrayBuffer(), path);
    } catch (e) {
      throw problem(e, path);
    }
  }
  /** @param {string} path @param {string} text @param {() => Promise<void>} [guard] asked right before the file is replaced, and keeps it from that by throwing */
  async function put(path, text, guard) {
    const bytes = bytesOf(text, path);
    const file = /** @type {FileSystemFileHandle} */ (await handle(path, true));
    try {
      const out = await file.createWritable();
      await out.write(bytes);
      try {
        await guard?.();
      } catch (e) {
        await out.abort?.().catch(() => {});
        throw e;
      }
      await out.close();
    } catch (e) {
      throw problem(e, path);
    }
  }
  /** @param {string} path @param {() => Promise<void>} [guard] */
  async function remove(path, guard) {
    const parts = path.split("/");
    try {
      let at = folder;
      for (const part of parts.slice(0, -1)) at = await at.getDirectoryHandle(part);
      await guard?.();
      await at.removeEntry(/** @type {string} */ (parts.at(-1)));
    } catch (e) {
      if (/** @type {any} */ (e)?.name !== "NotFoundError") throw problem(e, path);
    }
  }
  const json = async (/** @type {string} */ path) => {
    const text = await get(path);
    try {
      // A file is created empty before it is filled, so an empty one is a write that broke off.
      return text ? JSON.parse(text) : null;
    } catch {
      throw new StoreError("refused", path);
    }
  };
  const saved = async (/** @type {string} */ commit) => {
    const found = /^[\w-]+$/.test(commit) ? await json(`${HISTORY}/commits/${commit}.json`) : null;
    if (!found) throw new StoreError("missing", commit);
    return /** @type {Saved} */ (found);
  };
  /** A text of a state. One that is missing or damaged is said and never taken for a file that was removed. @param {string | null | undefined} want @param {string} path */
  const content = async (want, path) => {
    if (!want) return null;
    const text = await get(`${HISTORY}/objects/${want}`);
    if (text === null || (await sum(text, path)) !== want) throw new StoreError("missing", path);
    return text;
  };
  const after = async (/** @type {string | null} */ commit) => (await json(`${HISTORY}/next/${commit ?? "first"}.json`))?.commit ?? null;

  /** Runs a task while nobody else writes. @template T @param {(lock: Lock) => Promise<T>} task @returns {Promise<T>} */
  async function alone(task) {
    const inside = async () => {
      const path = `${HISTORY}/lock.json`;
      const own = crypto.randomUUID();
      const pause = () => new Promise((done) => setTimeout(done, wait));
      /** The lock file. It is replaced again and again, and a browser refuses to read a file that was replaced just then. */
      const look = async () => {
        for (let k = 0; ; k++) {
          try {
            return await get(path);
          } catch (e) {
            if (k === 4) throw e;
            await pause();
          }
        }
      };
      const mine = async () => {
        if (!(await look())?.includes(own)) throw new Lost();
      };
      const line = (/** @type {number} */ beat) => JSON.stringify({ own, by: person, beat });
      let seen = "";
      let since = Date.now();
      for (;;) {
        const there = await look();
        if (there && there !== seen) {
          seen = there;
          since = Date.now();
        }
        if (!there || Date.now() - since > stale) {
          await put(path, line(0));
          await pause();
          if ((await look()) === line(0)) break;
        } else await pause();
      }
      // The lock is written again all the time, so slow work is not taken for a computer that is gone.
      let beat = 0;
      let beating = Promise.resolve();
      const timer = setInterval(() => {
        beating = beating.then(() => put(path, line(++beat), mine)).catch(() => {});
      }, stale / 3);
      try {
        return await task({ own: mine });
      } finally {
        clearInterval(timer);
        await beating;
        await remove(path, mine).catch((e) => {
          if (!(e instanceof Lost)) throw e;
        });
      }
    };
    return locks ? locks.request(`${HISTORY}/${folder.name}`, inside) : inside();
  }

  /** Adds a state. From the moment `next` of its parent names it, it is handed in, and whoever comes next completes what is left to write. @param {Lock} lock @param {Saved | null} parent @param {Record<string, string | null>} texts @param {string} message @param {string} by @param {boolean} inPlace whether the files already hold the texts @param {string} [id] */
  async function commit(lock, parent, texts, message, by, inPlace, id = crypto.randomUUID()) {
    /** @type {Record<string, string | null>} */
    const files = { ...parent?.files };
    for (const [path, text] of Object.entries(texts)) {
      files[path] = text === null ? null : await sum(text, path);
      const object = `${HISTORY}/objects/${files[path]}`;
      if (text !== null && (await get(object)) !== text) await put(object, text);
    }
    /** @type {Saved} */
    const state = { commit: id, parent: parent?.commit ?? null, at: new Date().toISOString(), by, message, files };
    await put(`${HISTORY}/commits/${state.commit}.json`, `${JSON.stringify(state, null, 2)}\n`);
    const free = async () => {
      await lock.own();
      if (await after(state.parent)) throw new Lost();
    };
    await put(`${HISTORY}/next/${state.parent ?? "first"}.json`, JSON.stringify({ commit: state.commit }), free);
    // Where the computer slept in just that write, somebody else may have handed in on the same state. The head is the next file, and the lock is looked at before it is replaced.
    await put(`${HISTORY}/head.json`, JSON.stringify({ commit: state.commit, open: !inPlace }), lock.own);
    if (inPlace) return state;
    for (const [path, text] of Object.entries(texts)) await (text === null ? remove(path, lock.own) : put(path, text, lock.own));
    await put(`${HISTORY}/head.json`, JSON.stringify({ commit: state.commit, open: false }), lock.own);
    return state;
  }

  /** The newest state with the texts of some files, after an interrupted write is completed and changes from outside are taken in. @param {Lock} lock @param {string[]} paths @param {Record<string, string | null>} [late] texts a write that lost the lock may have left in the files @returns {Promise<{ state: Saved, files: Record<string, string | null> }>} */
  async function newest(lock, paths, late = {}) {
    const head = await json(`${HISTORY}/head.json`);
    let state = head ? await saved(head.commit) : null;
    let open = !!head?.open || Object.keys(late).length > 0;
    /** What a file can hold while a write is not complete, by its path. @type {Map<string, Set<string | null>>} */
    const before = new Map();
    const could = (/** @type {Record<string, string | null>} */ files, /** @type {string[]} */ list) => {
      for (const path of list) before.set(path, (before.get(path) ?? new Set()).add(files[path] ?? null));
    };
    if (state && open) {
      const then = state.parent ? (await saved(state.parent)).files : {};
      could(then, Object.keys(state.files));
    }
    for (let next = await after(state?.commit ?? null); next; next = await after(next)) {
      const following = await saved(next);
      could(state?.files ?? {}, Object.keys(following.files));
      // The files of the very first state are where they came from.
      open ||= state !== null;
      state = following;
    }
    for (const [path, text] of Object.entries(late)) could({ [path]: text === null ? null : await sum(text, path) }, [path]);
    if (open && state) {
      for (const [path, want] of Object.entries(state.files)) {
        const there = await get(path);
        const now = there === null ? null : await sum(there, path);
        if (now === want || !before.get(path)?.has(now)) continue;
        const text = await content(want, path);
        await (text === null ? remove(path, lock.own) : put(path, text, lock.own));
      }
    }
    if (state && (open || head?.commit !== state.commit)) await put(`${HISTORY}/head.json`, JSON.stringify({ commit: state.commit, open: false }), lock.own);
    /** @type {Record<string, string | null>} */
    const files = {};
    /** @type {Record<string, string | null>} */
    const outside = {};
    for (const path of new Set([...paths, ...Object.keys(state?.files ?? {})])) {
      const text = await get(path);
      if (paths.includes(path)) files[path] = text;
      if ((text === null ? null : await sum(text, path)) !== (state?.files[path] ?? null)) outside[path] = text;
    }
    if (!state || Object.keys(outside).length) state = await commit(lock, state, outside, "", "", true);
    return { state, files };
  }

  /** Reads the newest state, from the start again where the lock was lost on the way. @param {string[]} paths @param {Record<string, string | null>} [late] @returns {ReturnType<typeof newest>} */
  async function current(paths, late) {
    for (let k = 0; k < 5; k++) {
      try {
        return await alone((lock) => newest(lock, paths, late));
      } catch (e) {
        if (!(e instanceof Lost)) throw e;
      }
    }
    throw new StoreError("busy", "", 10);
  }

  const entry = (/** @type {Saved} */ s) => ({ commit: s.commit, parent: s.parent ?? "", message: s.message });

  /** The states from the one after `from` to `to`, the oldest first. @param {string} from @param {string} to @returns {Promise<Saved[]>} */
  async function chain(from, to) {
    const out = [];
    for (let at = to; at !== from; ) {
      const state = await saved(at);
      out.unshift(state);
      if (!state.parent) throw new StoreError("missing", from);
      at = state.parent;
    }
    return out;
  }

  return {
    async read(paths, at) {
      if (at !== undefined) {
        const state = await saved(at);
        return { commit: at, files: Object.fromEntries(await Promise.all(paths.map(async (path) => [path, await content(state.files[path], path)]))) };
      }
      const { state, files } = await current(paths);
      return { commit: state.commit, files };
    },
    history: async (from, to) => (await chain(from, to)).map(entry),
    async back(commit, enough) {
      const out = [];
      for (let at = /** @type {string | null} */ (commit); at; at = out[0].parent) {
        out.unshift(entry(await saved(at)));
        if (enough(out[0])) break;
      }
      return out;
    },
    async write({ expected, files, message }) {
      const mark = crypto.randomUUID();
      try {
        return await alone(async (lock) => {
          const { state } = await newest(lock, Object.keys(files));
          if (state.commit !== expected) throw new StoreError("changed");
          return { commit: (await commit(lock, state, files, message, person, false, mark)).commit };
        });
      } catch (e) {
        if (!(e instanceof Lost)) throw e;
      }
      // Somebody else took the lock for left behind. Whether the state was handed in before is read from the folder.
      const { state } = await current(Object.keys(files), files);
      const own = state.commit === expected ? undefined : (await chain(expected, state.commit)).find((s) => s.commit === mark);
      if (!own) throw new StoreError("changed");
      return { commit: own.commit };
    },
    person: async () => ({ id: person, name: person }),
  };
}

/** @param {string} text @param {string} path */
async function sum(text, path) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", /** @type {BufferSource} */ (bytesOf(text, path)))), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** A refusal of the browser as an answer of the store. @param {any} e @param {string} path */
function problem(e, path) {
  if (e instanceof StoreError || e instanceof Lost) return e;
  if (e?.name === "NotAllowedError" || e?.name === "SecurityError" || e?.name === "NoModificationAllowedError") return new StoreError("forbidden", path);
  if (e?.name === "QuotaExceededError") return new StoreError("tooLarge", path);
  if (e?.name === "NotFoundError") return new StoreError("missing", path);
  return new StoreError("unavailable", path);
}
