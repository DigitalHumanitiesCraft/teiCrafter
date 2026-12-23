// The stores (js/store.js, js/gitlab.js, js/github.js, js/folderstore.js,
// TC-COL-03) and the sign-in: the servers against stand-ins on this
// computer (git-servers.mjs), the folder against one in memory.

import "./german.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createFolderStore } from "../../docs/core/js/folderstore.js";
import { createGitHubStore } from "../../docs/core/js/github.js";
import { challengeOf, createGitLabStore, createSignIn } from "../../docs/core/js/gitlab.js";
import { handIn, problemText } from "../../docs/core/js/handin.js";
import { base64Of, createKey, serverAddress, StoreError, textOf } from "../../docs/core/js/store.js";
import { trial } from "../try-store.mjs";
import { memoryFolder } from "./folder-memory.mjs";
import { githubServer, gitlabServer } from "./git-servers.mjs";
import { DOCUMENT, exampleFiles, slots, WORK } from "./handin-example.mjs";

const files = { "text/a b.xml": "\uFEFF<a>ä\r\nſ</a>", "b.json": "{}" };
const paths = Object.keys(files);
const [A, B] = paths;
const access = { token: async () => "token" };
const session = () => {
  const map = new Map();
  return { map, getItem: (/** @type {string} */ k) => map.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => void map.set(k, v), removeItem: (/** @type {string} */ k) => void map.delete(k) };
};
const fails = (/** @type {Promise<any>} */ promise, /** @type {string} */ kind) =>
  assert.rejects(promise, (/** @type {any} */ e) => {
    assert.ok(e instanceof StoreError, String(e?.stack));
    assert.equal(e.kind, kind);
    assert.ok(problemText(e) && !problemText(e).includes("{"), problemText(e));
    return true;
  });

/** @param {import("node:test").TestContext} t @param {Record<string, string | Buffer>} [content] */
async function gitlab(t, content = files) {
  const server = await gitlabServer(content);
  t.after(server.close);
  return { server, store: createGitLabStore({ address: server.address, project: "group/book", branch: "main", access }) };
}
/** @param {import("node:test").TestContext} t @param {Record<string, string | Buffer>} [content] */
async function github(t, content = files) {
  const server = await githubServer(content);
  t.after(server.close);
  const key = createKey();
  key.set(" key ");
  return { server, store: createGitHubStore({ repository: "owner/book", branch: "main", access: key, address: server.address }) };
}
/** @param {any} _t @param {Record<string, string | Buffer>} [content] */
async function folder(_t, content = files) {
  const root = memoryFolder(content);
  return { server: { repo: { push: (/** @type {any} */ changes) => Object.entries(changes).forEach(([path, text]) => root.put(path, text)) } }, root, store: createFolderStore({ folder: root.handle, person: "anna", wait: 1, locks: null }) };
}

for (const [name, open] of /** @type {[string, (t: any, content?: any) => Promise<any>][]} */ ([["GitLab", gitlab], ["GitHub", github], ["a folder", folder]])) {
  test(`${name}: texts are read to the byte, a missing file is null, and an older state can be read again`, async (t) => {
    const { server, store } = await open(t);
    const first = await store.read([...paths, "none.xml"]);
    assert.deepEqual(first.files, { ...files, "none.xml": null });
    server.repo.push({ [B]: "[1]" });
    const second = await store.read(paths);
    assert.notEqual(second.commit, first.commit);
    assert.equal(second.files[B], "[1]");
    assert.deepEqual(await store.read(paths, first.commit), { commit: first.commit, files });
  });

  test(`${name}: several files become one commit, also a new and a removed one`, async (t) => {
    const { server, store } = await open(t);
    const { commit } = await store.read(paths);
    const written = await store.write({ expected: commit, files: { [A]: "<a>ü</a>", "new/c.xml": "<c/>", [B]: null }, message: "Text und Notizen" });
    assert.equal(written.overtaken, undefined);
    assert.deepEqual(await store.read([A, B, "new/c.xml"]), { commit: written.commit, files: { [A]: "<a>ü</a>", [B]: null, "new/c.xml": "<c/>" } });
    if (server.repo.commits) assert.deepEqual([server.repo.commits.get(written.commit).parent, server.repo.commits.get(written.commit).message], [commit, "Text und Notizen"]);
  });

  test(`${name}: a write is refused when the state changed since, and nothing is changed by it`, async (t) => {
    const { server, store } = await open(t);
    const { commit } = await store.read(paths);
    server.repo.push({ [A]: "<a>theirs</a>" });
    await fails(store.write({ expected: commit, files: { [A]: "<a>mine</a>" }, message: "m" }), "changed");
    await fails(store.write({ expected: commit, files: { [B]: "[1]" }, message: "m" }), "changed");
    assert.deepEqual((await store.read(paths)).files, { [A]: "<a>theirs</a>", [B]: files[B] });
  });

  test(`${name}: a text that is not UTF-8, and one that has no UTF-8 form, are refused`, async (t) => {
    const { store } = await open(t, { [A]: Buffer.from([0x3c, 0xe4, 0x3e]), [B]: "{}" });
    await fails(store.read([A]), "encoding");
    const { commit } = await store.read([B]);
    await fails(store.write({ expected: commit, files: { [B]: "\uD800" }, message: "m" }), "encoding");
  });
}

for (const [name, open, writes] of /** @type {[string, (t: any, content?: any) => Promise<any>, (asked: any) => boolean][]} */ ([
  ["GitLab", gitlab, (asked) => asked.method === "POST"],
  ["GitHub", github, (asked) => asked.method === "PATCH"],
])) {
  test(`${name}: every refusal of the server is an answer a person can act on`, async (t) => {
    const { server, store } = await open(t);
    const { commit } = await store.read(paths);
    const write = () => store.write({ expected: commit, files: { [B]: "[2]" }, message: "m" });
    const refuse = (/** @type {number} */ status, /** @type {any} */ headers = {}, /** @type {any} */ body = { message: "no" }) => (server.instead = (/** @type {any} */ asked) => (writes(asked) ? { status, headers, body } : null));
    refuse(403);
    await fails(write(), "forbidden");
    refuse(413);
    await fails(write(), "tooLarge");
    refuse(503);
    await fails(write(), "unavailable");
    refuse(429, { "Retry-After": "7" });
    await assert.rejects(write(), (/** @type {any} */ e) => e.kind === "busy" && e.wait === 7);
    refuse(404);
    await fails(write(), "missing");
    server.instead = () => null;
    server.repo.push({ [B]: "[3]" });
    assert.equal((await store.read([B])).files[B], "[3]");
    await server.close();
    await fails(store.read(paths), "offline");
  });

  test(`${name}: after a lost answer handing in again adds nothing twice`, async (t) => {
    const example = exampleFiles();
    const { server, store } = await open(t, example);
    const base = await store.read(Object.keys(example));
    const own = { ...base.files, [DOCUMENT]: base.files[DOCUMENT].replace(">karl<", ">Karl<") };
    const again = () => handIn({ store, base, files: own, document: DOCUMENT, workPath: WORK, person: "anna", draft: "draft-1", message: "m", slots });
    // The network is gone from the moment the write arrived.
    let away = false;
    server.lost = (/** @type {any} */ asked) => (away ||= writes(asked));
    await fails(again(), "offline");
    server.lost = () => false;
    const count = server.repo.commits.size;
    const r = await again();
    assert.ok(r.done);
    assert.deepEqual([server.repo.commits.size, r.state.commit, r.state.files[DOCUMENT]], [count, server.repo.head, own[DOCUMENT]]);
  });

  test(`${name}: an answer lost on the way, a page of a gateway in its place and one cut off are looked up in the history`, async (t) => {
    const example = exampleFiles();
    for (const broken of ["lost", "gateway", "cut"]) {
      const { server, store: whole } = await open(t, example);
      const base = await whole.read(Object.keys(example));
      const own = { ...base.files, [DOCUMENT]: base.files[DOCUMENT].replace(">karl<", ">Karl<") };
      let once = true;
      const fetch = async (/** @type {any} */ url, /** @type {any} */ options) => {
        const response = await globalThis.fetch(url, options);
        if (!once || !writes({ method: options.method })) return response;
        once = false;
        if (broken === "lost") throw new TypeError("network");
        if (broken === "gateway") return new Response("<html>", { status: 504 });
        return new Response(new ReadableStream({ pull: (c) => c.error(new TypeError("network")) }), { status: response.status });
      };
      const store = name === "GitLab" ? createGitLabStore({ address: server.address, project: "group/book", branch: "main", access, fetch }) : createGitHubStore({ repository: "owner/book", branch: "main", access: { token: async () => "key" }, address: server.address, fetch });
      const before = server.repo.head;
      const r = await handIn({ store, base, files: own, document: DOCUMENT, workPath: WORK, person: "anna", draft: "draft-1", message: "m", slots });
      assert.ok(r.done, broken);
      assert.deepEqual([once, r.state.commit, server.repo.commits.get(server.repo.head)?.parent], [false, server.repo.head, before]);
    }
  });

  test(`${name}: the commits since a state are read over several pages, and an unknown commit is no state without files`, async (t) => {
    const { server, store } = await open(t);
    const first = server.repo.head;
    const made = Array.from({ length: 205 }, (_, i) => server.repo.push({ [B]: `[${i}]` }));
    const log = await store.history(first, server.repo.head);
    assert.deepEqual(log.map((/** @type {any} */ e) => e.commit), made);
    assert.deepEqual([log[0].parent, log[1].parent, log[0].message], [first, made[0], "somebody else"]);
    assert.deepEqual(await store.history(first, first), []);
    // Backwards the search ends at the first commit that is enough, and otherwise at the beginning.
    const ids = async (/** @type {string} */ commit, /** @type {string} */ end) => (await store.back(commit, (/** @type {any} */ e) => e.commit === end)).map((/** @type {any} */ e) => e.commit);
    assert.deepEqual(await ids(made[204], made[30]), made.slice(30));
    assert.deepEqual(await ids(made[204], made[204]), [made[204]]);
    assert.deepEqual(await ids(made[150], ""), [first, ...made.slice(0, 151)]);
    await fails(store.back("0".repeat(40), () => false), "missing");
    await fails(store.read(paths, "0".repeat(40)), "missing");
    await fails(store.history("0".repeat(40), first), "missing");
  });

  test(`${name}: the sequence for a trial on a real repository goes through (test/try-store.mjs)`, async (t) => {
    const { store } = await open(t);
    /** @type {string[]} */
    const lines = [];
    await trial(store, "trial", (line) => lines.push(line));
    assert.equal(lines.length, 10);
  });

  test(`${name}: the key or token goes into the header alone and into no answer`, async (t) => {
    const { server, store } = await open(t);
    await store.read(paths);
    server.instead = () => ({ status: 403, body: { message: "no" } });
    const e = await store.read(paths).catch((/** @type {any} */ x) => x);
    for (const asked of server.asked) {
      assert.match(asked.headers.authorization, /^Bearer (token|key)$/);
      assert.ok(!`${asked.path}?${asked.query}`.match(/token|key/));
      assert.equal(asked.headers.cookie, undefined);
    }
    assert.ok(!`${e.message} ${e.detail} ${problemText(e)}`.match(/token|key/));
  });
}

test("GitLab: a file whose newest change is older than the state fetched can be written, since each is compared by its own last commit", async (t) => {
  const { server, store } = await gitlab(t);
  server.repo.push({ [B]: "[1]" });
  const { commit } = await store.read(paths);
  await store.write({ expected: commit, files: { [A]: "<a>1</a>" }, message: "m" });
  const sent = server.asked.findLast((a) => a.method === "POST")?.body;
  assert.deepEqual([sent.actions[0].action, sent.actions[0].encoding, sent.actions[0].last_commit_id.length], ["update", "base64", 40]);
});

test("GitLab: a commit that came between without a refusal is named with its texts, and one that touched nothing of it is not", async (t) => {
  const { server, store } = await gitlab(t);
  const first = await store.read(paths);
  server.accounts.between = () => {
    server.accounts.between = () => {};
    server.repo.push({ [B]: "[1]" });
  };
  const r = await store.write({ expected: first.commit, files: { [A]: "<a>1</a>" }, message: "m", watch: paths });
  assert.deepEqual([r.overtaken?.files, r.overtaken?.commit], [{ ...files, [B]: "[1]" }, server.repo.commits.get(r.commit)?.parent]);
  server.accounts.between = () => {
    server.accounts.between = () => {};
    server.repo.push({ "other.xml": "<o/>" });
  };
  assert.equal((await store.write({ expected: r.commit, files: { [A]: "<a>2</a>" }, message: "m", watch: paths })).overtaken, undefined);
});

test("GitLab: work a commit overwrote unseen is brought back by the next hand-in after the page was loaded anew", async (t) => {
  const { server, store } = await gitlab(t, exampleFiles());
  const names = Object.keys(exampleFiles());
  const base = await store.read(names);
  const change = (/** @type {any} */ state, /** @type {string} */ a, /** @type {string} */ b) => ({ ...state.files, [DOCUMENT]: state.files[DOCUMENT].replace(a, b) });
  const hand = (/** @type {any} */ from, /** @type {any} */ own, /** @type {string} */ person) => handIn({ store, base: from, files: own, document: DOCUMENT, workPath: WORK, person, draft: `draft-of-${person}`, message: "m", slots });
  server.accounts.between = () => {
    server.accounts.between = () => {};
    server.repo.push({ [DOCUMENT]: change(base, ">ſprach<", ">sprach<")[DOCUMENT] });
  };
  let away = false;
  server.lost = (/** @type {any} */ asked) => (away ||= asked.method === "POST");
  await fails(hand(base, change(base, ">karl<", ">Karl<"), "anna"), "offline");
  server.lost = () => false;
  const now = await store.read(names);
  assert.ok((await hand(now, change(now, ">Nizza</w>", ">Nitza</w>"), "berta")).done);
  const end = (await store.read([DOCUMENT])).files[DOCUMENT];
  for (const word of [">sprach<", ">Karl<", ">Nitza</w>"]) assert.ok(end.includes(word), word);
});

test("GitHub: a branch that moved during the write refuses it, whether the server says 409 or 422", async (t) => {
  for (const status of [409, 422]) {
    const { server, store } = await github(t);
    const { commit } = await store.read(paths);
    server.rights.refusal = status;
    server.rights.between = () => {
      server.rights.between = () => {};
      server.repo.push({ [B]: "[1]" });
    };
    await fails(store.write({ expected: commit, files: { [A]: "<a>1</a>" }, message: "m" }), "changed");
    assert.equal((await store.read([A])).files[A], files[A]);
    assert.equal(server.asked.find((a) => a.method === "PATCH")?.body.force, false);
  }
});

test("GitHub: a refusal of the branch for another reason is not taken for a change", async (t) => {
  const { server, store } = await github(t);
  const { commit } = await store.read(paths);
  server.instead = (a) => (a.method === "PATCH" ? { status: 422, body: { message: "Repository rule violations found" } } : null);
  await assert.rejects(store.write({ expected: commit, files: { [A]: "<a/>" }, message: "m" }), (/** @type {any} */ e) => e.kind === "refused" && e.detail === "Repository rule violations found");
});

test("GitHub: a file above one megabyte is read whole, and the limit of requests says how long to wait", async (t) => {
  const large = `<a>${"ſ".repeat(700000)}</a>`;
  const { server, store } = await github(t, { [A]: large });
  assert.equal((await store.read([A])).files[A], large);
  server.instead = () => ({ status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(Math.ceil(Date.now() / 1000) + 300) }, body: { message: "API rate limit exceeded" } });
  await assert.rejects(store.read([A]), (/** @type {any} */ e) => e.kind === "busy" && e.wait > 290 && e.wait <= 301);
});

test("the person of a server is named by the account", async (t) => {
  assert.deepEqual(await (await gitlab(t)).store.person(), { id: "anna", name: "Anna" });
  assert.deepEqual(await (await github(t)).store.person(), { id: "anna", name: "anna" });
});

test("a key lives in memory or the storage of the session, and a refused one has to be typed again", async (t) => {
  const kept = session();
  const key = createKey({ session: kept, place: "book" });
  await fails(key.token(), "signIn");
  key.set("key");
  assert.equal(await createKey({ session: kept, place: "book" }).token(), "key");
  key.clear();
  assert.equal(kept.map.size, 0);
  const server = await githubServer(files);
  t.after(server.close);
  key.set("wrong");
  await fails(createGitHubStore({ repository: "owner/book", branch: "main", access: key, address: server.address }).read(paths), "signIn");
});

test("a stored key is given to nothing but the place it was typed for", async () => {
  const kept = session();
  createKey({ session: kept, place: "server one, book, edition" }).set("key");
  await fails(createKey({ session: kept, place: "server two, book, edition" }).token(), "signIn");
  assert.throws(() => createKey({ session: kept }), TypeError);
});

test("a token goes to an encrypted address or to this computer only", () => {
  assert.equal(serverAddress("https://git.example.org/gitlab/"), "https://git.example.org/gitlab");
  assert.equal(serverAddress("http://127.0.0.1:81"), "http://127.0.0.1:81");
  assert.throws(() => serverAddress("http://git.example.org"), StoreError);
  assert.throws(() => serverAddress("http://localhost.example.org"), StoreError);
});

test("large texts keep every byte on their way", () => {
  const text = `${"aſ€😀".repeat(40000)}\r\n`;
  assert.equal(textOf(Buffer.from(base64Of(text, "a"), "base64"), "a"), text);
});

const REDIRECT = "http://127.0.0.1:1/editor/?book=poem";
/** @param {import("node:test").TestContext} t @param {any} [options] */
async function signIn(t, options = {}) {
  const server = await gitlabServer(files);
  t.after(server.close);
  const kept = session();
  const make = () => createSignIn({ address: server.address, client: "app", redirect: REDIRECT, session: kept, ...options });
  /** The person agrees at the server, which sends the browser back. @param {string} address */
  const agree = (address) => {
    const q = new URL(address).searchParams;
    server.accounts.codes.set("code-1", { challenge: q.get("code_challenge") ?? "", redirect: q.get("redirect_uri") ?? "" });
    return `${REDIRECT}&code=code-1&state=${encodeURIComponent(q.get("state") ?? "")}`;
  };
  return { server, kept, make, agree };
}

test("the sign-in sends the checksum of a secret only this tab knows, and exchanges the code for tokens", async (t) => {
  const { server, kept, make, agree } = await signIn(t);
  const address = new URL(await make().start());
  assert.equal(address.pathname, "/oauth/authorize");
  const q = Object.fromEntries(address.searchParams);
  assert.deepEqual([q.client_id, q.redirect_uri, q.response_type, q.scope, q.code_challenge_method], ["app", REDIRECT, "code", "api", "S256"]);
  const { verifier } = JSON.parse(kept.map.get("gitlab-sign-in"));
  assert.match(verifier, /^[\w-]{43,128}$/);
  assert.ok(!address.href.includes(verifier));
  // The page was loaded anew in between, and its address is clean afterwards.
  const back = make();
  assert.deepEqual(await back.finish(agree(address.href)), { done: true, address: REDIRECT });
  assert.equal(await back.token(), "access-1");
  assert.ok(!kept.map.has("gitlab-sign-in"));
  assert.equal(await make().token(), "access-1");
  assert.ok(!server.asked.some((a) => "client_secret" in (a.body ?? {})));
});

test("the checksum is the one the documentation of GitLab gives for its example (api/oauth2.md)", async () => {
  assert.equal(await challengeOf("ks02i3jdikdo2k0dkfodf3m39rjfjsdk0wk349rj3jrhf"), "2i0WFA-0AerkjQm4X4oDEhqA17QIAKNjXpagHBXmO_U");
});

test("an answer to a sign-in this tab did not begin is refused, and so is a refusal of the person", async (t) => {
  const { make, agree, kept } = await signIn(t);
  const s = make();
  const back = agree(await s.start());
  await assert.rejects(s.finish(back.replace(/state=[^&]*/, "state=other")), (/** @type {any} */ e) => e.kind === "signIn" && e.address === REDIRECT);
  // The secret served once, so the right answer afterwards does not count either.
  await fails(s.finish(back), "signIn");
  await s.start();
  const { state } = JSON.parse(kept.map.get("gitlab-sign-in"));
  await assert.rejects(s.finish(`${REDIRECT}&error=access_denied&state=${state}`), (/** @type {any} */ e) => e.kind === "signIn" && e.detail === "access_denied");
  assert.deepEqual(await s.finish(REDIRECT), { done: false, address: REDIRECT });
  assert.equal(s.signedIn(), false);
});

test("an expired token is renewed once for all requests at the same time, and an expired sign-in says so", async (t) => {
  let now = 0;
  const { server, kept, make, agree } = await signIn(t, { now: () => now });
  const s = make();
  await s.finish(agree(await s.start()));
  const store = createGitLabStore({ address: server.address, project: "group/book", branch: "main", access: s });
  const renewals = () => server.asked.filter((a) => a.body?.grant_type === "refresh_token").length;
  now = 7200 * 1000;
  await Promise.all([store.read(paths), store.read(paths), store.read(paths)]);
  assert.equal(renewals(), 1);
  // The server ended the token early: the request is repeated once with a new one.
  server.accounts.valid.clear();
  await store.read(paths);
  assert.equal(renewals(), 2);
  server.accounts.valid.clear();
  server.accounts.refresh.clear();
  await fails(store.read(paths), "signIn");
  assert.deepEqual([s.signedIn(), kept.map.size], [false, 0]);
});

test("a server with a fault does not end a sign-in, and signing out revokes the token", async (t) => {
  let now = 0;
  const { server, kept, make, agree } = await signIn(t, { now: () => now });
  const s = make();
  await s.finish(agree(await s.start()));
  now = 7200 * 1000;
  server.instead = () => ({ status: 502, body: {} });
  await fails(s.token(), "unavailable");
  assert.equal(s.signedIn(), true);
  server.instead = () => null;
  const token = await s.token();
  await s.end();
  assert.deepEqual([s.signedIn(), kept.map.size, server.accounts.valid.has(token)], [false, 0, false]);
});

test("a folder: an interrupted write is completed, and a change by another program is a state of its own", async () => {
  const root = memoryFolder(files);
  const open = () => createFolderStore({ folder: root.handle, person: "anna", wait: 1, stale: 20, locks: null });
  const { commit } = await open().read(paths);
  // The computer fails after the first of two files was written.
  let left = Infinity;
  root.before = (path) => {
    if (path === A) left = 0;
    else if (left-- <= 0) throw new Error("power");
  };
  await assert.rejects(open().write({ expected: commit, files: { [A]: "<a>1</a>", [B]: "[1]" }, message: "m" }));
  root.before = () => {};
  assert.deepEqual([root.get(A), root.get(B)], ["<a>1</a>", files[B]]);
  const after = await open().read(paths);
  assert.deepEqual(after.files, { [A]: "<a>1</a>", [B]: "[1]" });
  root.put(B, "[2]");
  const outside = await open().read(paths);
  assert.notEqual(outside.commit, after.commit);
  assert.equal(outside.files[B], "[2]");
  assert.deepEqual((await open().read(paths, after.commit)).files, after.files);
});

test("a folder: two persons in the same moment write one after the other, and the second is refused", async () => {
  const root = memoryFolder(files);
  const [anna, berta] = ["anna", "berta"].map((person) => createFolderStore({ folder: root.handle, person, wait: 5, locks: null }));
  const { commit } = await anna.read(paths);
  const results = await Promise.allSettled([anna.write({ expected: commit, files: { [A]: "<a>anna</a>" }, message: "m" }), berta.write({ expected: commit, files: { [A]: "<a>berta</a>" }, message: "m" })]);
  assert.deepEqual(results.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(/** @type {any} */ (results.find((r) => r.status === "rejected")).reason.kind, "changed");
  assert.equal(root.get(A), `<a>${results[0].status === "fulfilled" ? "anna" : "berta"}</a>`);
});

test("a folder: the lock of a program that broke off is taken over once it stood unchanged for a while", async () => {
  const root = memoryFolder(files);
  const store = createFolderStore({ folder: root.handle, person: "anna", wait: 2, stale: 60, locks: null });
  root.put("teicrafter-history/lock.json", `{"own":"1"}`);
  setTimeout(() => root.put("teicrafter-history/lock.json", `{"own":"2"}`), 40);
  const start = performance.now();
  assert.deepEqual((await store.read(paths)).files, files);
  assert.ok(performance.now() - start >= 95);
  assert.equal(root.get("teicrafter-history/lock.json"), null);
});

test("a folder: the states are followed back to the first that is enough, or to the beginning", async () => {
  const { store } = await folder(null);
  const made = [(await store.read(paths)).commit];
  for (let i = 0; i < 3; i++) made.push((await store.write({ expected: made[i], files: { [B]: `[${i}]` }, message: `m${i}` })).commit);
  const log = await store.back(made[3], (e) => e.commit === made[1]);
  assert.deepEqual(log.map((e) => [e.commit, e.parent, e.message]), [[made[1], made[0], "m0"], [made[2], made[1], "m1"], [made[3], made[2], "m2"]]);
  assert.deepEqual((await store.back(made[2], () => false)).map((e) => e.commit), made.slice(0, 3));
  await fails(store.back("none", () => false), "missing");
});

/** A folder whose files take a while to be written and replaced. @param {any} handle @param {(path: string) => Promise<void> | void} close @param {string} [path] @param {(path: string) => Promise<void> | void} [write] @returns {any} */
const slow = (handle, close, path = "", write = () => {}) => ({
  ...handle,
  getDirectoryHandle: async (/** @type {string} */ n, /** @type {any} */ o) => slow(await handle.getDirectoryHandle(n, o), close, `${path}${n}/`, write),
  getFileHandle: async (/** @type {string} */ n, /** @type {any} */ o) => {
    const file = await handle.getFileHandle(n, o);
    return { getFile: file.getFile, createWritable: async () => {
      const out = await file.createWritable();
      return { write: async (/** @type {any} */ x) => {
        await write(path + n);
        await out.write(x);
      }, close: async () => {
        await close(path + n);
        await out.close();
      } };
    } };
  },
});
const LOCK = "teicrafter-history/lock.json";
const sleep = (/** @type {number} */ ms) => new Promise((done) => setTimeout(done, ms));

test("a folder: work slower than the time after which a lock is stale keeps its lock", async () => {
  const root = memoryFolder(files);
  const berta = createFolderStore({ folder: root.handle, person: "berta", wait: 2, stale: 240, locks: null });
  const { commit } = await berta.read(paths);
  const anna = createFolderStore({ folder: slow(root.handle, (path) => (path === LOCK ? undefined : sleep(120))), person: "anna", wait: 2, stale: 240, locks: null });
  const write = anna.write({ expected: commit, files: { [A]: "<a>anna</a>", [B]: "[1]" }, message: "m" });
  while (!root.get(LOCK)?.includes("anna")) await sleep(1);
  await fails(berta.write({ expected: commit, files: { [A]: "<a>berta</a>" }, message: "m" }), "changed");
  await write;
  assert.deepEqual((await berta.read(paths)).files, { [A]: "<a>anna</a>", [B]: "[1]" });
});

test("a folder: a computer that slept while it wrote never hides what another handed in meanwhile", async () => {
  // The first round only notes the files in their order, then it sleeps right before each of them is replaced.
  /** @type {string[]} */
  const seen = [];
  for (let k = -1; k < seen.length; k++) {
    const root = memoryFolder(files);
    const berta = createFolderStore({ folder: root.handle, person: "berta", wait: 1, stale: 10, locks: null });
    const { commit } = await berta.read(paths);
    let n = 0;
    let asleep = false;
    /** @type {any} */
    let theirs = null;
    const anna = createFolderStore({ folder: slow(root.handle, async (path) => {
      if (path === LOCK) {
        // A computer that sleeps does not keep its lock fresh either.
        while (asleep) await sleep(1);
        return;
      }
      if (k < 0) seen.push(path);
      if (n++ !== k) return;
      asleep = true;
      const { commit: now, files: there } = await berta.read(paths);
      theirs = await berta.write({ expected: now, files: { [B]: `${there[B]} berta` }, message: "m" });
      asleep = false;
    }), person: "anna", wait: 1, stale: 10, locks: null });
    const mine = await anna.write({ expected: commit, files: { [A]: "<a>anna</a>", [B]: "[1]" }, message: "m" }).then((r) => r, (e) => e.kind);
    const end = await berta.read(paths);
    const line = (await berta.history(commit, end.commit)).map((e) => e.commit);
    if (k < 0) continue;
    const at = `asleep at ${k} ${seen[k]}`;
    assert.ok(line.includes(theirs?.commit), at);
    assert.ok(mine === "changed" || line.includes(mine.commit), `${at}: ${JSON.stringify(mine)}`);
    assert.deepEqual(end.files, mine === "changed" ? { [A]: files[A], [B]: "{} berta" } : { [A]: "<a>anna</a>", [B]: "[1] berta" }, at);
  }
  assert.ok(seen.length >= 6);
});

test("a folder: a lock written back by a computer that slept does not let it replace the state after its parent", async () => {
  const root = memoryFolder(files);
  const berta = createFolderStore({ folder: root.handle, person: "berta", wait: 1, stale: 30, locks: null });
  const { commit } = await berta.read(paths);
  /** @type {any} */
  let theirs = null;
  let ready = false;
  const anna = createFolderStore({ folder: slow(root.handle, async (path) => {
    // The renewal of the lock was about to be written when the computer fell asleep.
    if (path === LOCK && ready && !theirs) theirs = await berta.write({ expected: commit, files: { [B]: "[2]" }, message: "m" });
  }, "", async (path) => {
    if (!path.startsWith("teicrafter-history/next/")) return;
    ready = true;
    while (!theirs || !root.get(LOCK)) await sleep(1);
  }), person: "anna", wait: 1, stale: 30, locks: null });
  await fails(anna.write({ expected: commit, files: { [A]: "<a>anna</a>" }, message: "m" }), "changed");
  const end = await berta.read(paths);
  assert.deepEqual([end.commit, end.files], [theirs.commit, { [A]: files[A], [B]: "[2]" }]);
});

test("a folder: who lost the lock hands in nothing, also where the other has not written yet", async () => {
  const root = memoryFolder(files);
  let taken = false;
  const anna = createFolderStore({ folder: slow(root.handle, () => {}, "", (path) => {
    if (!path.startsWith("teicrafter-history/next/") || path.endsWith("first.json") || taken) return;
    taken = true;
    root.put(LOCK, `{"own":"other"}`);
  }), person: "anna", wait: 1, stale: 20, locks: null });
  const { commit } = await anna.read(paths);
  await fails(anna.write({ expected: commit, files: { [A]: "<a>anna</a>" }, message: "m" }), "changed");
  assert.deepEqual(await anna.read(paths), { commit, files });
});

test("a folder: a computer that slept before it replaced a file leaves the newer text there, also if it then fails", async () => {
  const root = memoryFolder(files);
  const berta = createFolderStore({ folder: root.handle, person: "berta", wait: 1, stale: 10, locks: null });
  const { commit } = await berta.read(paths);
  let [asleep, failed] = [false, false];
  const anna = createFolderStore({ folder: slow(root.handle, () => {}, "", async (path) => {
    if (failed) throw new Error("power");
    if (path === LOCK) while (asleep) await sleep(1);
    if (path !== A) return;
    asleep = true;
    const { commit: now } = await berta.read(paths);
    await berta.write({ expected: now, files: { [A]: "<a>berta</a>" }, message: "m" });
    [asleep, failed] = [false, true];
  }), person: "anna", wait: 1, stale: 10, locks: null });
  await assert.rejects(anna.write({ expected: commit, files: { [A]: "<a>anna</a>" }, message: "m" }));
  assert.equal(root.get(A), "<a>berta</a>");
});

test("a folder: a text missing or damaged in the history is said and removes no file", async () => {
  for (const damage of [null, "", "<other/>"]) {
    const root = memoryFolder(files);
    const store = createFolderStore({ folder: root.handle, person: "anna", wait: 1, locks: null });
    const { commit } = await store.read(paths);
    root.before = (path) => {
      if (path === A) throw new Error("power");
    };
    await assert.rejects(store.write({ expected: commit, files: { [A]: "<a>1</a>" }, message: "m" }));
    root.before = () => {};
    const next = JSON.parse(/** @type {string} */ (root.get(`teicrafter-history/next/${commit}.json`))).commit;
    const { files: sums } = JSON.parse(/** @type {string} */ (root.get(`teicrafter-history/commits/${next}.json`)));
    root.put(`teicrafter-history/objects/${sums[A]}`, damage);
    await fails(store.read(paths), "missing");
    await fails(store.read(paths, next), "missing");
    assert.equal(root.get(A), files[A]);
  }
});

test("a folder: an object left empty by a write that broke off is written again", async () => {
  const root = memoryFolder(files);
  const store = createFolderStore({ folder: root.handle, person: "anna", wait: 1, locks: null });
  const { commit } = await store.read(paths);
  const sum = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("[1]"))), (b) => b.toString(16).padStart(2, "0")).join("");
  root.put(`teicrafter-history/objects/${sum}`, "");
  const r = await store.write({ expected: commit, files: { [B]: "[1]" }, message: "m" });
  assert.equal((await store.read([B], r.commit)).files[B], "[1]");
});

test("a sign-in counts for its own server, client and editor alone", async (t) => {
  const { kept, make, agree, server } = await signIn(t);
  const s = make();
  await s.finish(agree(await s.start()));
  assert.equal(make().signedIn(), true);
  for (const other of [{ address: "https://git.example.org" }, { client: "other" }, { redirect: "http://127.0.0.1:1/other/" }]) {
    const o = createSignIn({ address: server.address, client: "app", redirect: REDIRECT, session: kept, ...other });
    assert.equal(o.signedIn(), false);
    await fails(o.token(), "signIn");
  }
});

test("who signs out while the sign-in is renewed stays signed out, and the new token is revoked", async (t) => {
  let now = 0;
  const { server, kept, make, agree } = await signIn(t, { now: () => now });
  const s = make();
  await s.finish(agree(await s.start()));
  now = 7200 * 1000;
  /** @type {(x?: any) => void} */
  let go = () => {};
  const gate = new Promise((done) => (go = done));
  server.instead = async (/** @type {any} */ asked) => {
    if (asked.path === "/oauth/token") await gate;
    return null;
  };
  const renewed = s.token().catch((/** @type {any} */ e) => e.kind);
  while (!server.asked.some((a) => a.body?.grant_type === "refresh_token")) await sleep(2);
  await s.end();
  go();
  assert.equal(await renewed, "signIn");
  assert.deepEqual([s.signedIn(), kept.map.size, server.accounts.valid.has("access-2")], [false, 0, false]);
});

for (const [name, open] of /** @type {[string, (t: any, content?: any) => Promise<any>][]} */ ([["GitLab", gitlab], ["GitHub", github]])) {
  test(`${name}: wherever the connection breaks in a hand-in that was overtaken, nobody's work is missing after the repeat`, async (t) => {
    const example = exampleFiles();
    let broke = 0;
    for (let k = 0; k === broke; k++) {
      const { server, store } = await open(t, example);
      const base = await store.read(Object.keys(example));
      const own = { ...base.files, [DOCUMENT]: base.files[DOCUMENT].replace(">karl<", ">Karl<") };
      const hand = () => handIn({ store, base, files: own, document: DOCUMENT, workPath: WORK, person: "anna", draft: "draft-1", message: "m", slots });
      const hold = server.accounts ?? server.rights;
      hold.between = () => {
        hold.between = () => {};
        server.repo.push({ [DOCUMENT]: example[DOCUMENT].replace(">ſprach<", ">sprach<") });
      };
      let n = 0;
      let away = false;
      server.lost = () => (away ||= n++ === k);
      const first = await hand().then((r) => (r.done ? "done" : "stopped"), (e) => e.kind);
      if (away) broke++;
      assert.equal(first, away ? "offline" : "done");
      server.lost = () => false;
      const r = first === "done" ? null : await hand();
      assert.ok(!r || r.done);
      const now = (await store.read([DOCUMENT])).files[DOCUMENT];
      const both = own[DOCUMENT].replace(">ſprach<", ">sprach<");
      // Where it broke before anybody else handed in, that comes with the repeat.
      assert.equal(now, both, `request ${k}`);
    }
    assert.ok(broke > 10, String(broke));
  });
}

test("a folder: a path that leads out of it is refused", async () => {
  const store = createFolderStore({ folder: memoryFolder(files).handle, person: "anna", wait: 1, locks: null });
  await fails(store.read(["../secret"]), "refused");
});
