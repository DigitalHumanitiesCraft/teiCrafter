// The place the files of a team lie in (TC-COL-03), behind one interface for
// a folder, GitLab and GitHub. A store reads several files as they were at
// one commit and writes several files as one commit, and it refuses to write
// when the state it was given is no longer the newest one. This module holds
// what the stores share: the answers a person can act on, the bytes of a text
// and the request to a server. Nothing here writes to a log, and no answer
// holds a token.

/**
 * @typedef {"changed" | "signIn" | "offline" | "forbidden" | "missing" | "tooLarge" | "busy" | "unavailable" | "encoding" | "overtaken" | "refused"} StoreProblem
 *   changed: somebody handed in since the state was read; signIn: nobody is signed in or the sign-in has expired;
 *   offline: the server was not reached, and a write may or may not have arrived; forbidden: the account lacks the
 *   right; missing: no such project, branch or file, or no right to see it; tooLarge: the server refuses the size;
 *   busy: too many requests, `wait` says for how many seconds; unavailable: the server has a fault; encoding: a file
 *   is not UTF-8; overtaken: the work of others at the commit in `detail` lies under what was written, and a third
 *   hand-in kept it from being brought back, so a person has to; refused: any other refusal, with the words of the server in `detail`
 * @typedef {{ commit: string, files: Record<string, string | null> }} State the texts at a commit, null for a file that does not exist
 * @typedef {{ commit: string, parent: string, message: string }} Entry a commit with the one it was built on and its whole message
 * @typedef {{
 *   read: (paths: string[], commit?: string) => Promise<State>,
 *   history: (from: string, to: string) => Promise<Entry[]>,
 *   back: (commit: string, enough: (entry: Entry) => boolean) => Promise<Entry[]>,
 *   write: (request: { expected: string, files: Record<string, string | null>, message: string, watch?: string[] }) => Promise<{ commit: string, overtaken?: State }>,
 * }} Store
 *   `read` without a commit reads the newest state. `history` gives the commits that `to` holds and `from` does not, the
 *   oldest first, so a hand-in whose answer was lost can be found. `back` goes from `commit`, itself included, back to the
 *   first one that is `enough`, or to the beginning, and gives these commits the oldest first as well. `write` puts all files into one commit on top of `expected` and
 *   fails with "changed" when that is no longer the newest one. `overtaken` is a state that came between although the
 *   server did not refuse, with the files of `watch`; the caller has to bring it back in.
 */

export class StoreError extends Error {
  /** @param {StoreProblem} kind @param {string} [detail] @param {number} [wait] seconds */
  constructor(kind, detail = "", wait = 0) {
    super(detail ? `${kind}: ${detail}` : kind);
    this.name = "StoreError";
    this.kind = kind;
    this.detail = detail;
    this.wait = wait;
  }
}

/** The text of a file, its byte order mark included, so writing gives the same bytes. @param {ArrayBuffer | Uint8Array} bytes @param {string} path */
export function textOf(bytes, path) {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new StoreError("encoding", path);
  }
}

/** The bytes of a text. A lone surrogate has no UTF-8 form and would be replaced silently. @param {string} text @param {string} path */
export function bytesOf(text, path) {
  if (!text.isWellFormed()) throw new StoreError("encoding", path);
  return new TextEncoder().encode(text);
}

/** @param {string} text @param {string} path */
export function base64Of(text, path) {
  const bytes = bytesOf(text, path);
  const parts = [];
  for (let i = 0; i < bytes.length; i += 0x6000) parts.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 0x6000))));
  return parts.join("");
}

/** Whether an address may receive a token: encrypted, or on this computer. @param {string} address @returns {string} without a slash at its end */
export function serverAddress(address) {
  const url = new URL(address);
  const here = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname) || url.hostname.endsWith(".localhost");
  if (url.protocol !== "https:" && !(url.protocol === "http:" && here)) throw new StoreError("refused", "https");
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

/** Runs a task for each item, a few at a time, in the order of the items. @template T, R @param {T[]} items @param {(item: T) => Promise<R>} task @returns {Promise<R[]>} */
export async function each(items, task) {
  /** @type {R[]} */
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await task(items[i]);
    }
  }));
  return out;
}

/**
 * Requests to the REST interface of a server on behalf of a signed-in person.
 * The answer never comes from the cache of the browser, since a branch read
 * from there could be an old one, and no cookie is sent.
 * @param {{ address: string, access: { token: (options?: { renew?: boolean }) => Promise<string> }, fetch?: typeof globalThis.fetch, limit?: number, headers?: Record<string, string> }} options `limit` is the time limit of a request in milliseconds
 */
export function createRequests({ address, access, fetch = globalThis.fetch.bind(globalThis), limit = 120000, headers = {} }) {
  const root = serverAddress(address);
  /**
   * @param {string} method @param {string} path
   * @param {{ body?: any, accept?: string, allow?: number[] }} [options] `allow` are refusals the caller reads itself
   * @returns {Promise<Response>}
   */
  return async function request(method, path, { body, accept, allow = [] } = {}) {
    const send = async (/** @type {boolean} */ renew) => {
      const token = await access.token({ renew });
      try {
        const response = await fetch(root + path, {
          method,
          cache: "no-store",
          credentials: "omit",
          referrerPolicy: "no-referrer",
          signal: AbortSignal.timeout(limit),
          headers: { ...headers, Authorization: `Bearer ${token}`, ...(accept ? { Accept: accept } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        // The connection can break in the middle of an answer as well, so the answer is read to its end here.
        const bytes = await response.arrayBuffer();
        return new Response(bytes.byteLength ? bytes : null, { status: response.status, statusText: response.statusText, headers: response.headers });
      } catch {
        // The reason of the browser may name the address and says nothing a person can act on.
        throw new StoreError("offline");
      }
    };
    let response = await send(false);
    if (response.status === 401) response = await send(true);
    if (response.ok || allow.includes(response.status)) return response;
    throw await problemOf(response);
  };
}

/** The data in an answer. A page of a gateway in place of the server's answer says nothing about what the server did. @param {Response} response @returns {Promise<any>} */
export async function jsonOf(response) {
  try {
    return await response.json();
  } catch {
    throw new StoreError("unavailable", String(response.status));
  }
}

/** The refusal of a server as an answer a person can act on. @param {Response} response */
export async function problemOf(response) {
  const { status } = response;
  const detail = await messageOf(response);
  const wait = Number(response.headers.get("retry-after")) || 0;
  if (status === 401) return new StoreError("signIn");
  if (status === 413) return new StoreError("tooLarge", detail);
  if (status === 429 || (status === 403 && (wait > 0 || response.headers.get("x-ratelimit-remaining") === "0" || /rate limit/i.test(detail)))) {
    const reset = Number(response.headers.get("x-ratelimit-reset")) || 0;
    return new StoreError("busy", detail, wait || Math.max(60, Math.ceil(reset - Date.now() / 1000)));
  }
  if (status === 403) return new StoreError("forbidden", detail);
  if (status === 404) return new StoreError("missing", detail);
  if (status >= 500) return new StoreError("unavailable", String(status));
  return new StoreError("refused", detail || String(status));
}

/** The message in the body of a refusal, "" without one. @param {Response} response */
async function messageOf(response) {
  try {
    const { message, error_description, error } = await response.json();
    const found = message ?? error_description ?? error ?? "";
    return (typeof found === "string" ? found : JSON.stringify(found)).slice(0, 500);
  } catch {
    return "";
  }
}

/**
 * A key a person typed, for a server a page cannot sign in to by itself. It
 * lives in this object, or in the storage of the session where one is given,
 * which the browser empties when the tab closes. Every edition at the same
 * address reads that storage, so a stored key says what it is for and is
 * given to nothing else.
 * @param {{ session?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null, name?: string, place?: string }} [options]
 *   `place` names the server, the repository and the edition the key was typed for; a session needs it
 */
export function createKey({ session = null, name = "store-key", place = "" } = {}) {
  if (session && !place) throw new TypeError("createKey: no place");
  let key = "";
  const stored = () => {
    try {
      const kept = JSON.parse(session?.getItem(name) ?? "null");
      return kept?.place === place && typeof kept.key === "string" ? kept.key : "";
    } catch {
      return "";
    }
  };
  return {
    /** @param {string} value */
    set(value) {
      key = value.trim();
      session?.setItem(name, JSON.stringify({ place, key }));
    },
    clear() {
      key = "";
      session?.removeItem(name);
    },
    /** @param {{ renew?: boolean }} [options] A refused key cannot be renewed, only typed again. */
    async token({ renew = false } = {}) {
      key ||= stored();
      if (!key || renew) throw new StoreError("signIn");
      return key;
    },
  };
}
