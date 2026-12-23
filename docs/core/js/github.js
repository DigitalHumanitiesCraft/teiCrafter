// A store in a GitHub repository over its REST interface (TC-COL-03). GitHub
// offers no sign-in to a page without a server, so the access is a key the
// person types (createKey in store.js). Several files become one commit
// through a blob each, a tree, a commit on top of the state read and a move of
// the branch that is refused unless it leads forward, so nobody's commit can
// be passed over. The documentation lists 409 and 422 for a refused move
// without saying when which comes, so the branch is read again before
// "changed" is said. knowledge/data.md names the documentation.

import { base64Of, createRequests, each, jsonOf, problemOf, StoreError, textOf } from "./store.js";

const RAW = "application/vnd.github.raw+json";
const JSON_TYPE = "application/vnd.github+json";

/**
 * @param {{ repository: string, branch: string, access: { token: (options?: { renew?: boolean }) => Promise<string> }, address?: string, fetch?: typeof globalThis.fetch, limit?: number }} options `repository` as owner/name
 * @returns {import("./store.js").Store & { person: () => Promise<{ id: string, name: string }> }}
 */
export function createGitHubStore({ repository, branch, access, address = "https://api.github.com", fetch, limit }) {
  const request = createRequests({ address, access, fetch, limit });
  const encoded = (/** @type {string} */ path) => path.split("/").map(encodeURIComponent).join("/");
  const root = `/repos/${encoded(repository)}`;
  const json = async (/** @type {string} */ method, /** @type {string} */ path, /** @type {any} */ body = undefined) => jsonOf(await request(method, root + path, { body, accept: JSON_TYPE }));
  const newest = async () => (await json("GET", `/git/ref/heads/${encoded(branch)}`)).object.sha;

  const entry = (/** @type {any} */ c) => ({ commit: c.sha, parent: c.parents?.[0]?.sha ?? "", message: String(c.commit?.message ?? "") });

  return {
    async read(paths, commit) {
      const id = commit ?? (await newest());
      const files = await each(paths, async (path) => {
        const response = await request("GET", `${root}/contents/${encoded(path)}?ref=${encodeURIComponent(id)}`, { accept: RAW, allow: [404] });
        return [path, response.status === 404 ? null : textOf(await response.arrayBuffer(), path)];
      });
      // A commit the server does not know answers like files that do not exist.
      if (commit && files.some(([, text]) => text === null)) await json("GET", `/git/commits/${encodeURIComponent(commit)}`);
      return { commit: id, files: Object.fromEntries(files) };
    },

    async history(from, to) {
      /** @type {import("./store.js").Entry[]} */
      const out = [];
      for (let page = 1; ; page++) {
        const { commits } = await json("GET", `/compare/${encodeURIComponent(from)}...${encodeURIComponent(to)}?per_page=100&page=${page}`);
        out.push(...commits.map(entry));
        if (commits.length < 100) return out;
      }
    },

    async back(commit, enough) {
      /** @type {import("./store.js").Entry[]} */
      const out = [];
      for (let page = 1; ; page++) {
        const list = await json("GET", `/commits?sha=${encodeURIComponent(commit)}&per_page=100&page=${page}`);
        for (const c of list) {
          out.push(entry(c));
          if (enough(out[out.length - 1])) return out.reverse();
        }
        if (list.length < 100) return out.reverse();
      }
    },

    async write({ expected, files, message }) {
      if ((await newest()) !== expected) throw new StoreError("changed");
      const base = (await json("GET", `/git/commits/${expected}`)).tree.sha;
      const tree = await each(Object.entries(files), async ([path, text]) => ({
        path,
        mode: "100644",
        type: "blob",
        sha: text === null ? null : (await json("POST", "/git/blobs", { content: base64Of(text, path), encoding: "base64" })).sha,
      }));
      const { sha } = await json("POST", "/git/trees", { base_tree: base, tree });
      const commit = (await json("POST", "/git/commits", { message, tree: sha, parents: [expected] })).sha;
      const moved = await request("PATCH", `${root}/git/refs/heads/${encoded(branch)}`, { body: { sha: commit, force: false }, accept: JSON_TYPE, allow: [409, 422] });
      if (moved.ok) return { commit };
      const now = await newest();
      if (now === commit) return { commit };
      if (now !== expected) throw new StoreError("changed");
      throw await problemOf(moved);
    },

    async person() {
      const user = await jsonOf(await request("GET", "/user", { accept: JSON_TYPE }));
      return { id: String(user.login), name: String(user.name ?? user.login) };
    },
  };
}
