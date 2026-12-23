// What a worker that keeps a copy of the open document still has to be told
// (js/check-worker.js): the edits since it was last sent something, so a
// keystroke hands it the edit and not the text.

/** Extracts document-A edits as Array<[fromA, toA, insert]> from a CodeMirror ChangeSet. @param {any} changeSet */
function serializeChanges(changeSet) {
  /** @type {[number, number, string][]} */
  const out = [];
  changeSet.iterChanges((/** @type {number} */ fromA, /** @type {number} */ toA, /** @type {number} */ _fromB, /** @type {number} */ _toB, /** @type {any} */ inserted) => {
    out.push([fromA, toA, inserted.toString()]);
  });
  return out;
}

/** Tracks the version and un-sent ChangeSet deltas for one worker's copy of the open document. */
export function createDocSync() {
  let synced = false;
  let sentVersion = -1;
  let currentVersion = 0;
  /** @type {any} */
  let pending = null;
  return {
    get synced() {
      return synced;
    },
    get version() {
      return currentVersion;
    },
    reset() {
      currentVersion++;
      synced = false;
      sentVersion = -1;
      pending = null;
    },
    /** @param {any} changes */
    edit(changes) {
      currentVersion++;
      if (synced) pending = pending ? pending.compose(changes) : changes;
    },
    invalidate() {
      synced = false;
      sentVersion = -1;
      pending = null;
    },
    takeOpen() {
      const version = currentVersion;
      synced = true;
      sentVersion = version;
      pending = null;
      return version;
    },
    takeEdit() {
      if (!pending || currentVersion === sentVersion) return { fromVersion: sentVersion, version: currentVersion, changes: null };
      const fromVersion = sentVersion;
      const version = currentVersion;
      const changes = serializeChanges(pending);
      sentVersion = version;
      pending = null;
      return { fromVersion, version, changes };
    },
  };
}

/** @typedef {{ state: any, changes: any }} Reading a state of the document that is read, with the edits made since */

/**
 * The comments of the open document as the worker reads them in its own copy,
 * which gets the edits since the last time, or the whole text once where it
 * has none. The first reading is of the text as it was opened, also where
 * the person has edited it by then or an earlier try failed.
 * @param {{
 *   ask: (message: any, key?: string) => Promise<any>,
 *   where: (state: any) => { entries: any, missing: string },
 *   request: () => Record<string, any>,
 * }} options `ask` gives null without an answer, `where` the text of the
 *   companion that holds the comments, null where none does, and `request`
 *   what the worker needs beside the texts
 */
export function createCommentReader({ ask, where, request }) {
  const copy = createDocSync();
  /** The companion of the comments the worker holds. @type {any} */
  let sentEntries = null;
  /** The opened text until it is read. @type {Reading | null} */
  let first = null;
  /** The reading that runs. @type {Reading | null} */
  let asking = null;
  /** Whether a file was edited before the opened text was read. */
  let behind = false;

  /** @param {Reading} from @param {boolean} [again] @returns {Promise<any>} */
  async function readCopy(from, again = false) {
    let version;
    if (copy.synced) {
      const edit = copy.takeEdit();
      version = edit.version;
      if (edit.changes) void ask({ kind: "edit", ...edit });
    } else {
      version = copy.takeOpen();
      void ask({ kind: "open", version, text: from.state.doc.toString() });
      if (from.changes) copy.edit(from.changes);
      sentEntries = null;
    }
    const { entries, missing } = where(from.state);
    if (entries && entries !== sentEntries) void ask({ kind: "entries", entries: entries.toString() });
    sentEntries = entries ?? sentEntries;
    const answer = await ask({ kind: "comments", version, kept: !!entries, request: { missing, ...request() } }, "comments");
    if (asking !== from || (answer && !answer.stale)) return answer;
    // The worker was replaced since, so it has no copy.
    copy.invalidate();
    return again ? null : readCopy(from, true);
  }

  return {
    /** Another document opened. @param {any} state @returns {() => boolean} whether nothing has asked for its first reading yet */
    opened(state) {
      const mine = { state, changes: null };
      // The copy may hold unsent edits of the document before, which do not fit this one.
      copy.reset();
      asking = first = mine;
      behind = false;
      return () => asking === mine;
    },
    /** @param {any} changes an edit of the document, or null for one of a companion alone */
    edit(changes) {
      behind ||= !!first;
      if (!changes) return;
      copy.edit(changes);
      for (const reading of new Set([first, asking])) if (reading) reading.changes = reading.changes ? reading.changes.compose(changes) : changes;
    },
    /**
     * Reads the opened text, or once that was read the text of `state`.
     * @param {any} state
     * @returns {Promise<{ answer: any, changes: any, behind: boolean } | null>}
     *   the answer, null without one, the edits since the text it speaks of,
     *   and whether these wait for a reading of their own; null where a later
     *   reading or another document took its place
     */
    async read(state) {
      // The copy may hold later edits already, which the opened text is without.
      if (first) copy.reset();
      const mine = (asking = first ? { ...first } : { state, changes: null });
      const answer = await readCopy(mine);
      if (asking !== mine) return null;
      asking = null;
      const late = behind;
      if (answer) {
        first = null;
        behind = false;
      }
      return { answer, changes: mine.changes, behind: late };
    },
  };
}
