// A folder in memory with the part of the File System Access API the folder
// store uses. The store runs on a real one in the browser cases.

/** @param {Record<string, string | Buffer>} content */
export function memoryFolder(content) {
  /** @type {Map<string, Buffer>} */
  const files = new Map(Object.entries(content).map(([path, x]) => [path, Buffer.from(x)]));
  const missing = () => Object.assign(new Error("missing"), { name: "NotFoundError" });
  const folder = {
    handle: /** @type {any} */ (null),
    /** Called before a file is written, so a test can break off there. @type {(path: string) => void} */
    before: () => {},
    get: (/** @type {string} */ path) => files.get(path)?.toString() ?? null,
    put: (/** @type {string} */ path, /** @type {string | null} */ text) => void (text === null ? files.delete(path) : files.set(path, Buffer.from(text))),
  };
  /** @param {string} prefix @returns {any} */
  const directory = (prefix) => ({
    kind: "directory",
    name: prefix.split("/").at(-2) ?? "folder",
    async getDirectoryHandle(/** @type {string} */ name, { create = false } = {}) {
      if (!create && ![...files.keys()].some((path) => path.startsWith(`${prefix}${name}/`))) throw missing();
      return directory(`${prefix}${name}/`);
    },
    async getFileHandle(/** @type {string} */ name, { create = false } = {}) {
      const path = prefix + name;
      if (!files.has(path)) {
        if (!create) throw missing();
        files.set(path, Buffer.alloc(0));
      }
      return {
        async getFile() {
          const bytes = files.get(path);
          if (!bytes) throw missing();
          return { arrayBuffer: async () => new Uint8Array(bytes).buffer };
        },
        async createWritable() {
          folder.before(path);
          /** @type {Buffer[]} */
          const parts = [];
          return { write: async (/** @type {Uint8Array} */ x) => void parts.push(Buffer.from(x)), close: async () => void files.set(path, Buffer.concat(parts)) };
        },
      };
    },
    async removeEntry(/** @type {string} */ name) {
      if (!files.delete(prefix + name)) throw missing();
    },
  });
  folder.handle = directory("");
  return folder;
}
