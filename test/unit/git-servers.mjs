// Two small servers on this computer that answer as the documentation of
// GitLab and of GitHub says, for the tests of the stores (TC-COL-03). What
// they rest on is named beside each answer, knowledge/data.md lists the
// pages. No test reaches a real server.

import { createHash } from "node:crypto";
import { createServer } from "node:http";

const sha = (/** @type {any} */ x) => createHash("sha1").update(typeof x === "string" ? x : JSON.stringify(x)).digest("hex");

/** A repository in memory: commits with their files, and one branch. @param {Record<string, string | Buffer>} files */
function repository(files) {
  /** @type {Map<string, { parent: string | null, files: Map<string, Buffer>, last: Map<string, string>, message: string }>} */
  const commits = new Map();
  const add = (/** @type {string | null} */ parent, /** @type {Map<string, Buffer>} */ now, /** @type {string} */ message) => {
    const id = sha([parent, message, commits.size]);
    const before = parent ? commits.get(parent) : null;
    const last = new Map([...now].map(([path, bytes]) => [path, before?.files.get(path)?.equals(bytes) ? /** @type {string} */ (before.last.get(path)) : id]));
    commits.set(id, { parent, files: now, last, message });
    return id;
  };
  /** The commits `to` holds and `from` does not, all without `from`, the oldest first, null where one is unknown. @param {string | null} from @param {string} to */
  const between = (from, to) => {
    if ((from !== null && !commits.has(from)) || !commits.has(to)) return null;
    const before = new Set();
    for (let at = from; at; at = commits.get(at)?.parent ?? null) before.add(at);
    const out = [];
    for (let at = /** @type {string | null} */ (to); at && !before.has(at); at = commits.get(at)?.parent ?? null) out.unshift({ id: at, parent: commits.get(at)?.parent ?? "", message: commits.get(at)?.message ?? "" });
    return out;
  };
  const repo = { commits, add, between, head: "", /** Somebody else hands in. @param {Record<string, string | null>} changes */ push(changes) {
    const now = new Map(commits.get(repo.head)?.files);
    for (const [path, text] of Object.entries(changes)) {
      if (text === null) now.delete(path);
      else now.set(path, Buffer.from(text));
    }
    return (repo.head = add(repo.head, now, "somebody else"));
  } };
  repo.head = add(null, new Map(Object.entries(files).map(([path, text]) => [path, Buffer.from(text)])), "begin");
  return repo;
}

/**
 * @typedef {{ method: string, path: string, query: URLSearchParams, body: any, headers: import("node:http").IncomingHttpHeaders }} Asked
 * @typedef {{ status: number, body?: any, headers?: Record<string, string> }} Answer
 * @param {(asked: Asked) => Answer | Promise<Answer>} answer
 */
async function serve(answer) {
  /** @type {Asked[]} */
  const asked = [];
  const control = {
    asked,
    /** Answers a request in place of the server, or null. @type {(asked: Asked) => Answer | null | Promise<Answer | null>} */
    instead: () => null,
    /** Whether the connection breaks after the server did what was asked. @type {(asked: Asked) => boolean} */
    lost: () => false,
    address: "",
    close: async () => {},
  };
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const text = Buffer.concat(chunks).toString();
    const url = new URL(request.url ?? "/", "http://localhost");
    const form = request.headers["content-type"]?.startsWith("application/x-www-form-urlencoded");
    const one = { method: request.method ?? "", path: url.pathname, query: url.searchParams, body: !text ? null : form ? Object.fromEntries(new URLSearchParams(text)) : JSON.parse(text), headers: request.headers };
    asked.push(one);
    const { status, body, headers = {} } = (await control.instead(one)) ?? (await answer(one));
    if (control.lost(one)) return void request.socket.destroy();
    const raw = Buffer.isBuffer(body);
    response.writeHead(status, { "Content-Type": raw ? "text/plain" : "application/json", ...headers });
    response.end(request.method === "HEAD" || body === undefined ? undefined : raw ? body : JSON.stringify(body));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", () => done(undefined)));
  control.address = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`;
  control.close = () => new Promise((done) => {
    server.close(() => done(undefined));
    server.closeAllConnections();
  });
  return control;
}

/**
 * GitLab, one project `group/book` with the branch `main`.
 * @param {Record<string, string | Buffer>} files
 */
export async function gitlabServer(files) {
  const repo = repository(files);
  const accounts = {
    /** Tokens the server accepts. */ valid: new Set(["token"]),
    /** @type {Map<string, { challenge: string, redirect: string }>} */ codes: new Map(),
    refresh: new Set(),
    issued: 0,
    /** Set by a test: somebody hands in between the look at the files and the commit. */ between: () => {},
  };
  const project = `/api/v4/projects/${encodeURIComponent("group/book")}`;
  const grant = () => {
    const [access, refresh] = [`access-${++accounts.issued}`, `refresh-${accounts.issued}`];
    accounts.valid.add(access);
    accounts.refresh.add(refresh);
    // api/oauth2.md: the answer to an authorization code and to a refresh token.
    return { status: 200, body: { access_token: access, token_type: "bearer", expires_in: 7200, refresh_token: refresh, created_at: 1607635748 } };
  };
  const server = await serve(({ method, path, query, body, headers }) => {
    if (path === "/oauth/token" && method === "POST") {
      if (body.grant_type === "authorization_code") {
        const known = accounts.codes.get(body.code);
        accounts.codes.delete(body.code);
        // RFC 7636 4.6: the server compares the checksum of the verifier with the challenge.
        const challenge = createHash("sha256").update(body.code_verifier ?? "").digest("base64url");
        if (known && known.challenge === challenge && known.redirect === body.redirect_uri) return grant();
      }
      if (body.grant_type === "refresh_token" && accounts.refresh.has(body.refresh_token)) {
        // api/oauth2.md: a renewal invalidates the access token and the refresh token used.
        accounts.refresh.clear();
        accounts.valid.clear();
        return grant();
      }
      return { status: 400, body: { error: "invalid_grant", error_description: "The provided authorization grant is invalid, expired, revoked" } };
    }
    if (path === "/oauth/revoke") {
      accounts.valid.delete(body.token);
      return { status: 200, body: {} };
    }
    // api/rest/troubleshooting.md: 401 for a token that does not exist, has expired or was revoked.
    if (!accounts.valid.has((headers.authorization ?? "").replace("Bearer ", ""))) return { status: 401, body: { error: "invalid_token", error_description: "Token is expired. You can either do re-authorization or token refresh." } };
    if (path === "/api/v4/user") return { status: 200, body: { id: 1, username: "anna", name: "Anna" } };
    // api/rest/troubleshooting.md: 404 also where the account may not see the project.
    if (!path.startsWith(`${project}/repository/`)) return { status: 404, body: { message: "404 Project Not Found" } };
    const rest = path.slice(`${project}/repository/`.length);
    const at = (/** @type {string} */ ref) => repo.commits.get(ref === "main" ? repo.head : ref);
    if (method === "GET" && rest === "commits") {
      // api/commits.md: ref_name takes a revision range (that a single commit is one too is an assumption), order=topo gives children before parents, and lists come in pages.
      const range = (query.get("ref_name") ?? "").split("..");
      const list = repo.between(range.length > 1 ? range[0] : null, range[range.length - 1])?.reverse();
      const [size, page] = [Number(query.get("per_page")), Number(query.get("page"))];
      return list ? { status: 200, body: list.slice((page - 1) * size, page * size).map((c) => ({ id: c.id, parent_ids: [c.parent], message: c.message })) } : { status: 404, body: { message: "404 Commit Not Found" } };
    }
    if (method === "GET" && rest.startsWith("commits/")) {
      const ref = decodeURIComponent(rest.slice(8));
      return at(ref) ? { status: 200, body: { id: ref === "main" ? repo.head : ref } } : { status: 404, body: { message: "404 Commit Not Found" } };
    }
    if (rest.startsWith("files/")) {
      // api/repository_files.md: the path is encoded with its slashes, `raw` gives the bytes, HEAD the headers alone.
      const [name, kind] = rest.slice(6).split("/");
      const commit = at(query.get("ref") ?? "");
      const bytes = commit?.files.get(decodeURIComponent(name));
      if (!commit || !bytes) return { status: 404, body: { message: "404 File Not Found" } };
      if (method === "HEAD" || kind === "raw") return { status: 200, body: bytes, headers: { "X-Gitlab-Last-Commit-Id": /** @type {string} */ (commit.last.get(decodeURIComponent(name))) } };
    }
    if (method === "POST" && rest === "commits") {
      // Not in the documentation; app/services/files/multi_service.rb and lib/api/commits.rb of GitLab answer so. A
      // file is compared by its own last commit, and one without last_commit_id is not compared at all.
      const before = /** @type {NonNullable<ReturnType<typeof at>>} */ (at("main"));
      for (const a of body.actions) {
        const there = before.files.has(a.file_path);
        if (a.action === "create" && there) return { status: 400, body: { message: "A file with this name already exists" } };
        if (a.action !== "create" && !there) return { status: 400, body: { message: "A file with this name doesn't exist" } };
        if (a.last_commit_id && a.last_commit_id !== before.last.get(a.file_path)) return { status: 400, body: { message: `The file has changed since you started editing it: ${a.file_path}` } };
      }
      accounts.between();
      const parent = repo.head;
      const now = new Map(repo.commits.get(parent)?.files);
      for (const a of body.actions) {
        if (a.action === "delete") now.delete(a.file_path);
        else now.set(a.file_path, Buffer.from(a.content, a.encoding === "base64" ? "base64" : "utf8"));
      }
      repo.head = repo.add(parent, now, body.commit_message);
      return { status: 201, body: { id: repo.head, parent_ids: [parent] } };
    }
    return { status: 404, body: { error: "404 Not Found" } };
  });
  return Object.assign(server, { repo, accounts });
}

/** GitHub, one repository `owner/book` with the branch `main`. @param {Record<string, string | Buffer>} files */
export async function githubServer(files) {
  const repo = repository(files);
  /** @type {Map<string, Buffer>} */
  const blobs = new Map();
  /** @type {Map<string, Map<string, Buffer>>} */
  const trees = new Map();
  /** @type {Map<string, { parent: string, tree: string, message: string }>} */
  const loose = new Map();
  const rights = { valid: new Set(["key"]), /** The status of a move that does not lead forward: the documentation lists both. */ refusal: 422, /** Set by a test: somebody hands in before the branch is moved. */ between: () => {} };
  const root = "/repos/owner/book";
  const server = await serve(({ method, path, query, body, headers }) => {
    if (!rights.valid.has((headers.authorization ?? "").replace("Bearer ", ""))) return { status: 401, body: { message: "Bad credentials" } };
    if (path === "/user") return { status: 200, body: { login: "anna", name: null } };
    // Troubleshooting the REST API: 404 in place of 403 for a private repository.
    if (!path.startsWith(`${root}/`)) return { status: 404, body: { message: "Not Found" } };
    const rest = path.slice(root.length + 1);
    if (method === "GET" && rest === "git/ref/heads/main") return { status: 200, body: { ref: "refs/heads/main", object: { type: "commit", sha: repo.head } } };
    if (method === "GET" && rest.startsWith("contents/")) {
      const bytes = repo.commits.get(query.get("ref") ?? "")?.files.get(decodeURIComponent(rest.slice(9)));
      if (!bytes) return { status: 404, body: { message: "Not Found" } };
      // REST contents: the raw media type gives the bytes, any other an object whose content is empty above 1 MB.
      if (headers.accept?.includes("raw")) return { status: 200, body: bytes };
      return { status: 200, body: { encoding: bytes.length > 1e6 ? "none" : "base64", content: bytes.length > 1e6 ? "" : bytes.toString("base64") } };
    }
    if (method === "GET" && rest.startsWith("compare/")) {
      // REST commits, compare two commits: chronological, in pages where per_page or page is given.
      const [from, to] = rest.slice(8).split("...");
      const list = repo.between(from, to);
      const [size, page] = [Number(query.get("per_page")), Number(query.get("page"))];
      return list ? { status: 200, body: { total_commits: list.length, commits: list.slice((page - 1) * size, page * size).map((c) => ({ sha: c.id, commit: { message: c.message }, parents: [{ sha: c.parent }] })) } } : { status: 404, body: { message: "Not Found" } };
    }
    if (method === "GET" && rest === "commits") {
      // REST commits, list commits: from `sha` on, in pages. The order is not stated there and assumed to begin with the newest.
      const list = repo.between(null, query.get("sha") ?? "")?.reverse();
      const [size, page] = [Number(query.get("per_page")), Number(query.get("page"))];
      return list ? { status: 200, body: list.slice((page - 1) * size, page * size).map((c) => ({ sha: c.id, commit: { message: c.message }, parents: c.parent ? [{ sha: c.parent }] : [] })) } : { status: 404, body: { message: "Not Found" } };
    }
    if (method === "GET" && rest.startsWith("git/commits/")) {
      const id = rest.slice(12);
      if (!repo.commits.has(id)) return { status: 404, body: { message: "Not Found" } };
      trees.set(`tree-${id}`, new Map(repo.commits.get(id)?.files));
      return { status: 200, body: { sha: id, tree: { sha: `tree-${id}` } } };
    }
    if (method === "POST" && rest === "git/blobs") {
      const bytes = Buffer.from(body.content, body.encoding === "base64" ? "base64" : "utf8");
      const id = sha(bytes.toString("base64"));
      blobs.set(id, bytes);
      return { status: 201, body: { sha: id } };
    }
    if (method === "POST" && rest === "git/trees") {
      // REST trees: entries on top of base_tree, and sha null removes the file.
      const now = new Map(trees.get(body.base_tree));
      for (const e of body.tree) {
        if (e.sha === null) now.delete(e.path);
        else now.set(e.path, /** @type {Buffer} */ (blobs.get(e.sha)));
      }
      const id = `tree-${trees.size}-new`;
      trees.set(id, now);
      return { status: 201, body: { sha: id } };
    }
    if (method === "POST" && rest === "git/commits") {
      const id = repo.add(body.parents[0], trees.get(body.tree) ?? new Map(), body.message);
      loose.set(id, { parent: body.parents[0], tree: body.tree, message: body.message });
      return { status: 201, body: { sha: id } };
    }
    if (method === "PATCH" && rest === "git/refs/heads/main") {
      rights.between();
      // REST refs: without force the update has to be a fast-forward.
      if (!body.force && loose.get(body.sha)?.parent !== repo.head) return { status: rights.refusal, body: { message: rights.refusal === 422 ? "Update is not a fast forward" : "Conflict" } };
      repo.head = body.sha;
      return { status: 200, body: { object: { sha: body.sha } } };
    }
    return { status: 404, body: { message: "Not Found" } };
  });
  return Object.assign(server, { repo, rights });
}
