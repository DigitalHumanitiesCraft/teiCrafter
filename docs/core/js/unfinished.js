// Whether a step that writes several files (js/together.js) was broken off by
// the end of the browser, which no code can answer in that moment. The step
// leaves a mark in the storage of the browser before its first byte: which
// entry of a register takes which name, and for every file the checksum of
// its bytes before and after. A folder opened later is held against the
// marks. Some files with the bytes after beside others with the bytes before
// are a step half done, in whatever folder of this computer they lie.

import { diskState } from "./files.js";
import { bytesOf } from "./together.js";

/**
 * @typedef {import("./registerchange.js").Name} Name
 * @typedef {{ register: string, name: string, from: Name, to: Name | null }} Step the entry with its name for the person, and the name it takes
 * @typedef {Step & { id: string, seen?: boolean, files: { path: string, before: string, after: string }[] }} Mark
 */

/** How many marks are kept. One goes only with the end of its step or for newer ones, since another copy of the folder says nothing about the one half done. */
const KEPT = 20;
const KEY = "unfinished";

/** The checksum in a state on disk (diskState of js/files.js). @param {string} state */
const checksum = (state) => state.split(" ")[1];

/** @param {{ get: (key: string) => string | null, set: (key: string, value: string) => void }} prefs the storage of the browser */
export function createUnfinished({ get, set }) {
  /** @returns {Mark[]} */
  const marks = () => {
    try {
      const all = JSON.parse(get(KEY) ?? "[]");
      return Array.isArray(all) ? all : [];
    } catch {
      return [];
    }
  };
  /** @param {string} id */
  const end = (id) => set(KEY, JSON.stringify(marks().filter((m) => m.id !== id)));

  return {
    /**
     * Leaves the mark of a step that is about to write.
     * @param {Step} step @param {import("./together.js").Rewrite[]} files named by their path below the folder
     * @returns {Promise<string>} what ends the mark, "" where the browser keeps none
     */
    async begin(step, files) {
      const id = crypto.randomUUID();
      const states = await Promise.all(files.map(async (f) => ({ path: f.name, before: checksum(f.seen), after: checksum(await diskState(0, f.after)) })));
      set(KEY, JSON.stringify([...marks(), { id, ...step, files: states }].slice(-KEPT)));
      return marks().some((m) => m.id === id) ? id : "";
    },
    end,
    /**
     * The steps half done in a folder. Once a step was found so, a file
     * changed since counts as done, until none has its bytes before.
     * @param {import("./folder.js").Folder} folder
     * @returns {Promise<(Step & { done: number, all: number, last: boolean })[]>} `last` says that the file written last is changed already
     */
    async left(folder) {
      const out = [];
      for (const { id, files, seen, ...step } of marks()) {
        let done = 0;
        let open = 0;
        let last = false;
        for (const { path, before, after } of files) {
          const now = await folder.get(path).then((f) => (f ? bytesOf(f.file) : null)).catch(() => null);
          if (!now) continue;
          if (checksum(now.seen) === before) open++;
          else if (seen || checksum(now.seen) === after) done++;
          last = path === files.at(-1)?.path && checksum(now.seen) === after;
        }
        if (!done || !open) continue;
        out.push({ ...step, done, all: files.length, last });
        set(KEY, JSON.stringify(marks().map((m) => (m.id === id ? { ...m, seen: true } : m))));
      }
      return out;
    },
  };
}
