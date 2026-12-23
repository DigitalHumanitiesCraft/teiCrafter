// Several files of the computer written as one step: all of them, or none.
// Every file is compared with the disk before the first byte is written, each
// is written as a save writes it (guardedWrite of js/files.js) and read back,
// and where one cannot be written the files written before it take their
// earlier bytes again. A file that cannot take them back is named, since it
// then holds another state than the others.

import { diskState, guardedWrite, mayWrite, sameBytes, SAVE_LIMIT, stateOnDisk, within } from "./files.js";
import { t } from "./labels.js";

/**
 * @typedef {{ name: string, handle: any, seen: string, before: Uint8Array, after: Uint8Array }} Rewrite
 *   a file with its state on disk as it was read, the bytes read and the bytes to write
 * @typedef {{ ok: true, states: Map<any, string> } | { ok: false, reason: string, states: Map<any, string>, left: Rewrite[] }} Written
 *   `states` gives the state on disk by the handle of each file that holds the new bytes, or after a
 *   failure of each that has its earlier bytes again; `left` holds the files whose state is not the earlier one
 */

const messageOf = (/** @type {unknown} */ err) => (err instanceof Error ? err.message : String(err));

/**
 * The bytes of a file and its state on disk with them.
 * @param {() => Promise<File>} open @param {number} [limit] in milliseconds
 */
export const bytesOf = (open, limit = SAVE_LIMIT) =>
  within(
    open().then(async (file) => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      return { bytes, seen: await diskState(file.lastModified, bytes) };
    }),
    limit,
    t("files.stepRead"),
  );

/**
 * @param {Rewrite[]} files in the order they are written @param {{ limit?: number }} [options] `limit` of each step on the disk in milliseconds
 * @returns {Promise<Written>} never rejects
 */
export async function writeTogether(files, { limit = SAVE_LIMIT } = {}) {
  /** @type {Map<any, string>} */
  const states = new Map();
  /** @param {string} reason @returns {Written} */
  const refused = (reason) => ({ ok: false, reason, states, left: [] });
  try {
    for (const f of files) if (!(await mayWrite(f.handle))) return refused(t("together.notAllowed", { name: f.name }));
    const changed = [];
    for (const f of files) if ((await within(stateOnDisk(f.handle), limit, t("files.stepRead"))) !== f.seen) changed.push(f.name);
    if (changed.length) return refused(t("together.changed", { names: changed.join(", ") }));
  } catch (err) {
    return refused(messageOf(err));
  }

  const guard = (/** @type {string} */ expected) => ({ expected: /** @type {string | number} */ (expected), stamp: stateOnDisk, confirm: async () => null, limit });
  let reason = "";
  /** The files whose bytes on disk may be the new ones. @type {Rewrite[]} */
  const touched = [];
  /** A file whose write gave no answer in time, so its bytes may still arrive. @type {Rewrite | null} */
  let late = null;
  for (const f of files) {
    try {
      const written = await guardedWrite(f.handle, f.after, guard(f.seen));
      if (!written) reason = t("together.changed", { names: f.name });
      else {
        touched.push(f);
        states.set(f.handle, await diskState(written.modified, f.after));
      }
    } catch (err) {
      reason = t("together.failed", { name: f.name, reason: messageOf(err) });
      // Also a write that is said to have failed is looked at below, since only the disk tells what it left.
      touched.push(f);
      if (/** @type {any} */ (err)?.unconfirmed || /** @type {any} */ (err)?.timedOut) late = f;
    }
    if (reason) break;
  }
  if (!reason) return { ok: true, states };

  /** @type {Rewrite[]} */
  const left = [];
  // All at once, so a disk that no longer answers is waited for once and not for every file.
  await Promise.all(touched.map(async (f) => {
    states.delete(f.handle);
    try {
      const { bytes: now, seen: state } = await bytesOf(() => f.handle.getFile(), limit);
      if (sameBytes(now, f.before) && f === late) left.push(f);
      else if (sameBytes(now, f.before)) states.set(f.handle, state);
      // Bytes that are neither the earlier nor the new ones are the work of another program and stay.
      else if (!sameBytes(now, f.after)) left.push(f);
      else {
        const back = await guardedWrite(f.handle, f.before, guard(state));
        if (back) states.set(f.handle, await diskState(back.modified, f.before));
        else left.push(f);
      }
    } catch {
      left.push(f);
    }
  }));
  return { ok: false, reason, states, left };
}
