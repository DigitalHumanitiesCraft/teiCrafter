// The own unfinished work, kept in the storage of the browser until it is
// handed in (TC-COL-04). A draft holds the texts and the state they were made
// from, so work can go on after a crash and be merged later. Two windows
// never write the same draft: a document is held by one window, and a save
// that does not know the stored revision is refused. Revisions of a document
// only rise, also over a removed draft, so an old window never meets its own
// number again. A draft belongs to one person and one place the files are
// handed in to, since several persons can use one browser.

const BASES = "bases";
const DRAFTS = "drafts";

/**
 * @typedef {{ commit: string, files: Record<string, string | null> }} State
 * @typedef {{ id: string, revision: number, savedAt: string, base: State, files: Record<string, string | null> }} Draft
 *   `files` are the texts as the person has them. `id` names the draft in every hand-in made from it, so one whose
 *   answer was lost is found again (handin.js)
 */

/**
 * @param {{ storageKey: string, person: string, place: string, indexedDB?: IDBFactory, locks?: LockManager }} options
 *   `storageKey` of the edition, which keeps the drafts of two editions on one address apart; `person` as the store
 *   names the account; `place` the server, the project and the branch in one string
 */
export function createDrafts({ storageKey, person, place, indexedDB = globalThis.indexedDB, locks = globalThis.navigator?.locks }) {
  if (!person || !place) throw new TypeError("createDrafts: no person or place");
  const keyOf = (/** @type {string} */ document) => JSON.stringify([place, person, document]);
  /** @type {Promise<IDBDatabase> | null} */
  let database = null;
  const open = () =>
    (database ??= new Promise((done, fail) => {
      const request = indexedDB.open(`${storageKey}-drafts`, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(BASES);
        request.result.createObjectStore(DRAFTS);
      };
      request.onsuccess = () => {
        // A later version of the editor in another window may need to change the database.
        request.result.onversionchange = () => {
          request.result.close();
          database = null;
        };
        done(request.result);
      };
      request.onerror = () => {
        database = null;
        fail(request.error);
      };
    }));

  /**
   * One transaction over both stores, done when it is on the disk.
   * @template T @param {IDBTransactionMode} mode @param {(bases: IDBObjectStore, drafts: IDBObjectStore, give: (value: T) => void, transaction: IDBTransaction) => void} work @returns {Promise<T>}
   */
  async function run(mode, work) {
    const db = await open();
    return new Promise((done, fail) => {
      const transaction = db.transaction([BASES, DRAFTS], mode, { durability: "strict" });
      /** @type {any} */
      let value;
      transaction.oncomplete = () => done(value);
      transaction.onabort = transaction.onerror = () => fail(transaction.error ?? new DOMException("", "AbortError"));
      work(transaction.objectStore(BASES), transaction.objectStore(DRAFTS), (v) => (value = v), transaction);
    });
  }

  return {
    /**
     * Holds a document for writing in this window until `release` is called
     * or the window closes, also by a crash. Null where another window holds it.
     * @param {string} document @returns {Promise<{ release: () => void } | null>}
     */
    hold(document) {
      return new Promise((done, fail) => {
        locks
          .request(`${storageKey}/${keyOf(document)}`, { ifAvailable: true }, (lock) => {
            if (!lock) return done(null);
            return new Promise((release) => done({ release: () => release(undefined) }));
          })
          .catch(fail);
      });
    },

    /** @param {string} document @returns {Promise<Draft | null>} */
    load: (document) =>
      run("readonly", (bases, drafts, give) => {
        const draft = drafts.get(keyOf(document));
        draft.onsuccess = () => {
          if (!draft.result || draft.result.removed) return give(null);
          const base = bases.get(keyOf(document));
          base.onsuccess = () => give({ id: draft.result.id, revision: draft.result.revision, savedAt: draft.result.savedAt, base: base.result, files: { ...base.result.files, ...draft.result.files } });
        };
      }),

    /**
     * Saves a draft on top of the revision this window knows, 0 where it knows none.
     * @param {string} document @param {{ base: State, files: Record<string, string | null> }} draft @param {number} revision
     * @returns {Promise<{ id: string, revision: number, saved: boolean }>} `saved` is false where the storage holds another revision, which stays as it is
     */
    save: (document, { base, files }, revision) =>
      run("readwrite", (bases, drafts, give) => {
        const stored = drafts.get(keyOf(document));
        stored.onsuccess = () => {
          const last = stored.result?.revision ?? 0;
          const there = stored.result && !stored.result.removed ? stored.result : null;
          if ((there ? last : 0) !== revision) return give({ id: there?.id ?? "", revision: there ? last : 0, saved: false });
          const id = there?.id ?? crypto.randomUUID();
          // A file of the same commit that was fetched later belongs to the state as well.
          const paths = Object.keys(base.files).sort();
          if (there?.commit !== base.commit || JSON.stringify(there.paths) !== JSON.stringify(paths)) bases.put({ commit: base.commit, files: base.files }, keyOf(document));
          // Only what differs from the state fetched is written each time, since a book is large.
          const own = Object.fromEntries(Object.entries(files).filter(([path, text]) => text !== base.files[path]));
          drafts.put({ id, document, person, place, revision: last + 1, savedAt: new Date().toISOString(), commit: base.commit, paths, files: own }, keyOf(document));
          give({ id, revision: last + 1, saved: true });
        };
      }),

    /** Removes a draft that was handed in or given up, unless the storage holds another revision. @param {string} document @param {number} revision @returns {Promise<boolean>} */
    remove: (document, revision) =>
      run("readwrite", (bases, drafts, give) => {
        const stored = drafts.get(keyOf(document));
        stored.onsuccess = () => {
          const there = stored.result && !stored.result.removed;
          if ((there ? stored.result.revision : 0) !== revision) return give(false);
          // The number stays, so the next draft goes on from it.
          if (there) drafts.put({ removed: true, revision }, keyOf(document));
          bases.delete(keyOf(document));
          give(true);
        };
      }),

    /** Every draft in this browser with its document and when it was saved, also those of other persons and places, so none is forgotten. @returns {Promise<{ document: string, person: string, place: string, savedAt: string, commit: string }[]>} */
    list: () =>
      run("readonly", (_bases, drafts, give) => {
        /** @type {{ document: string, person: string, place: string, savedAt: string, commit: string }[]} */
        const out = [];
        give(out);
        const cursor = drafts.openCursor();
        cursor.onsuccess = () => {
          if (!cursor.result) return;
          const { removed, document, person: who, place: where, savedAt, commit } = cursor.result.value;
          if (!removed) out.push({ document, person: who, place: where, savedAt, commit });
          cursor.result.continue();
        };
      }),
  };
}

/**
 * Saves a draft a moment after the last change and at the latest after a few
 * seconds of steady typing. `flush` saves at once, which a page does when it
 * is hidden. Saves follow one another, and the newest content is what counts.
 * @param {{ save: () => Promise<void>, failed: (error: unknown) => void, delay?: number, longest?: number }} options
 */
export function createAutosave({ save, failed, delay = 800, longest = 5000 }) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  let since = 0;
  let waiting = false;
  let chain = Promise.resolve();
  const flush = () => {
    clearTimeout(timer);
    since = 0;
    if (waiting) {
      waiting = false;
      chain = chain.then(save).catch((error) => {
        // The work is not safe yet, so the next flush tries again.
        waiting = true;
        failed(error);
      });
    }
    return chain;
  };
  return {
    changed() {
      waiting = true;
      since ||= Date.now();
      clearTimeout(timer);
      timer = setTimeout(flush, Math.max(0, Math.min(delay, since + longest - Date.now())));
    },
    flush,
    pending: () => waiting,
  };
}
