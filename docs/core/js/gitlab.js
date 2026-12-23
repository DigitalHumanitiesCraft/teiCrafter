// A store in a GitLab project over its REST interface (TC-COL-03), and the
// sign-in of a page with the GitLab account of a person: OAuth 2.0 with an
// authorization code and PKCE, which needs no secret and no server of its own.
//
// The documentation this rests on is named in knowledge/data.md. It says that
// an update takes the last known commit of a file, but not what happens when
// the file has changed since, so every refusal of a commit is followed by
// reading the branch again: "changed" is only said when the branch has moved.

import { base64Of, createRequests, each, jsonOf, problemOf, serverAddress, StoreError, textOf } from "./store.js";

/**
 * @param {{ address: string, project: string, branch: string, access: { token: (options?: { renew?: boolean }) => Promise<string> }, fetch?: typeof globalThis.fetch, limit?: number }} options
 *   `address` of the server, `project` its path such as group/name or its number
 * @returns {import("./store.js").Store & { person: () => Promise<{ id: string, name: string }> }}
 */
export function createGitLabStore({ address, project, branch, access, fetch, limit }) {
  const request = createRequests({ address: `${serverAddress(address)}/api/v4`, access, fetch, limit });
  const repository = `/projects/${encodeURIComponent(project)}/repository`;
  const file = (/** @type {string} */ path) => `${repository}/files/${encodeURIComponent(path)}`;
  const at = (/** @type {string} */ commit) => `?ref=${encodeURIComponent(commit)}`;

  const newest = async () => (await jsonOf(await request("GET", `${repository}/commits/${encodeURIComponent(branch)}?stats=false`))).id;
  /** @param {string[]} paths @param {string} commit */
  const texts = async (paths, commit) =>
    Object.fromEntries(await each(paths, async (path) => {
      const response = await request("GET", `${file(path)}/raw${at(commit)}`, { allow: [404] });
      return [path, response.status === 404 ? null : textOf(await response.arrayBuffer(), path)];
    }));

  /** Commits in the order children before parents, up to the first that is enough. @param {string} range @param {(entry: import("./store.js").Entry) => boolean} [enough] the oldest first */
  const commits = async (range, enough = () => false) => {
    /** @type {import("./store.js").Entry[]} */
    const out = [];
    for (let page = 1; ; page++) {
      const list = await jsonOf(await request("GET", `${repository}/commits?${new URLSearchParams({ ref_name: range, order: "topo", per_page: "100", page: String(page) })}`));
      for (const c of list) {
        out.push({ commit: c.id, parent: c.parent_ids?.[0] ?? "", message: String(c.message ?? "") });
        if (enough(out[out.length - 1])) return out.reverse();
      }
      if (list.length < 100) return out.reverse();
    }
  };

  return {
    async read(paths, commit) {
      const id = commit ?? (await newest());
      const files = await texts(paths, id);
      // A commit the server does not know answers like files that do not exist.
      if (commit && Object.values(files).includes(null)) await request("GET", `${repository}/commits/${encodeURIComponent(commit)}?stats=false`);
      return { commit: id, files };
    },

    history: (from, to) => commits(`${from}..${to}`),
    back: commits,

    async write({ expected, files, message, watch = Object.keys(files) }) {
      if ((await newest()) !== expected) throw new StoreError("changed");
      const actions = (await each(Object.entries(files), async ([path, text]) => {
        const known = await request("HEAD", file(path) + at(expected), { allow: [404] });
        const last = known.headers.get("x-gitlab-last-commit-id");
        const guard = last ? { last_commit_id: last } : {};
        if (text === null) return known.status === 404 ? null : { action: "delete", file_path: path, ...guard };
        return { action: known.status === 404 ? "create" : "update", file_path: path, content: base64Of(text, path), encoding: "base64", ...(known.status === 404 ? {} : guard) };
      })).filter(Boolean);
      if (!actions.length) return { commit: expected };
      const response = await request("POST", `${repository}/commits`, { body: { branch, commit_message: message, actions, stats: false }, allow: [400, 409, 422] });
      if (response.status !== 201) {
        if ((await newest()) !== expected) throw new StoreError("changed");
        throw response.ok ? new StoreError("refused", String(response.status)) : await problemOf(response);
      }
      const { id, parent_ids: parents } = await jsonOf(response);
      const parent = parents?.[0];
      if (!parent || parent === expected) return { commit: id };
      // The server looks at the last commit of each written file before it builds on the branch, so a commit can come between the two.
      const [before, between] = [await texts(watch, expected), await texts(watch, parent)];
      return watch.some((path) => before[path] !== between[path]) ? { commit: id, overtaken: { commit: parent, files: between } } : { commit: id };
    },

    async person() {
      const user = await jsonOf(await request("GET", "/user"));
      return { id: String(user.username), name: String(user.name ?? user.username) };
    },
  };
}

/** Random characters a verifier may hold (RFC 7636). @param {number} bytes */
const random = (bytes) => urlBase64(crypto.getRandomValues(new Uint8Array(bytes)));
/** @param {Uint8Array} bytes */
const urlBase64 = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

/** What the address of the sign-in shows of the verifier (RFC 7636, S256). @param {string} verifier */
export const challengeOf = async (verifier) => urlBase64(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));

/**
 * The sign-in. `start` gives the address to go to, `finish` reads the address
 * the browser came back to and exchanges the code, and `token` gives a valid
 * token to the store. The tokens live in this object and, so a reload does not
 * sign the person out, in the storage of the session, which the browser
 * empties when the tab closes. They never go into an address, a file or a log.
 * Every edition at the same address reads that storage, so what lies there
 * names its server, client and editor and counts for no other.
 * @param {{ address: string, client: string, redirect: string, scope?: string, session: Pick<Storage, "getItem" | "setItem" | "removeItem">, fetch?: typeof globalThis.fetch, now?: () => number, limit?: number }} options
 *   `client` is the application ID the server gave, `redirect` the address of the editor as registered there
 */
export function createSignIn({ address, client, redirect, scope = "api", session, fetch = globalThis.fetch.bind(globalThis), now = Date.now, limit = 30000 }) {
  const root = serverAddress(address);
  const PENDING = "gitlab-sign-in";
  const TOKENS = "gitlab-tokens";
  const bound = JSON.stringify([root, client, redirect]);
  /** @type {{ access: string, refresh: string, until: number } | null} */
  let tokens = stored(TOKENS);
  /** @type {Promise<void> | null} */
  let renewing = null;
  /** Counts the times the person signed out, so an answer from before is not taken for a new sign-in. */
  let ended = 0;

  /** @param {string} name */
  function stored(name) {
    try {
      const kept = JSON.parse(session.getItem(name) ?? "null");
      return kept?.bound === bound ? kept : null;
    } catch {
      return null;
    }
  }
  const forget = () => {
    tokens = null;
    session.removeItem(TOKENS);
  };

  /** @param {string} path @param {Record<string, string>} fields */
  async function post(path, fields) {
    try {
      return await fetch(`${root}${path}`, { method: "POST", body: new URLSearchParams(fields), cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(limit) });
    } catch {
      throw new StoreError("offline");
    }
  }

  /** Ends a token at the server, as far as it is reached. @param {string} token */
  const revoke = async (token) => void (await post("/oauth/revoke", { client_id: client, token }).catch(() => {}));

  /** @param {Record<string, string>} fields */
  async function exchange(fields) {
    const before = ended;
    const response = await post("/oauth/token", { client_id: client, redirect_uri: redirect, ...fields });
    if (!response.ok) {
      // A server with a fault says nothing about the sign-in, so it is kept.
      if (response.status >= 500 || response.status === 429) throw await problemOf(response);
      if (before === ended) forget();
      throw new StoreError("signIn");
    }
    const answer = await jsonOf(response);
    if (before !== ended) {
      // The person signed out meanwhile, so what came back is ended as well.
      if (typeof answer.access_token === "string") await revoke(answer.access_token);
      throw new StoreError("signIn");
    }
    if (typeof answer.access_token !== "string") throw new StoreError("signIn");
    tokens = { access: answer.access_token, refresh: String(answer.refresh_token ?? ""), until: now() + (Number(answer.expires_in) || 7200) * 1000 };
    session.setItem(TOKENS, JSON.stringify({ ...tokens, bound }));
  }

  return {
    signedIn: () => tokens !== null,

    /** The address of the server where the person signs in. @returns {Promise<string>} */
    async start() {
      const verifier = random(48);
      const state = random(24);
      session.setItem(PENDING, JSON.stringify({ verifier, state, bound }));
      return `${root}/oauth/authorize?${new URLSearchParams({ client_id: client, redirect_uri: redirect, response_type: "code", state, scope, code_challenge: await challengeOf(verifier), code_challenge_method: "S256" })}`;
    },

    /**
     * Completes a sign-in. The caller replaces the address of the page by
     * `address`, which no longer holds the code.
     * @param {string} here the address of the page
     * @returns {Promise<{ done: boolean, address: string }>} `done` is false where the address holds no answer of a sign-in
     */
    async finish(here) {
      const url = new URL(here);
      const { code, state, error } = Object.fromEntries(url.searchParams);
      const pending = stored(PENDING);
      if (state === undefined || (code === undefined && error === undefined)) return { done: false, address: here };
      for (const name of ["code", "state", "error", "error_description", "iss"]) url.searchParams.delete(name);
      session.removeItem(PENDING);
      // An answer to a sign-in this tab did not begin could belong to somebody else's account.
      if (!pending || state !== pending.state) throw Object.assign(new StoreError("signIn", "state"), { address: url.href });
      if (code === undefined) throw Object.assign(new StoreError("signIn", error), { address: url.href });
      await exchange({ grant_type: "authorization_code", code, code_verifier: pending.verifier });
      return { done: true, address: url.href };
    },

    /** @param {{ renew?: boolean }} [options] @returns {Promise<string>} */
    async token({ renew = false } = {}) {
      if (!tokens) throw new StoreError("signIn");
      if (renew || now() > tokens.until - 60000) {
        const { refresh } = tokens;
        if (!refresh) {
          forget();
          throw new StoreError("signIn");
        }
        // A refresh token serves once, so requests at the same time share one renewal.
        if (!renewing) {
          const own = exchange({ grant_type: "refresh_token", refresh_token: refresh }).finally(() => {
            if (renewing === own) renewing = null;
          });
          renewing = own;
        }
        await renewing;
      }
      if (!tokens) throw new StoreError("signIn");
      return tokens.access;
    },

    /** Signs out here and at the server, as far as it is reached. */
    async end() {
      const token = tokens?.access;
      ended++;
      renewing = null;
      forget();
      session.removeItem(PENDING);
      if (token) await revoke(token);
    },
  };
}
