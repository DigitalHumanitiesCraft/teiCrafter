// Tries a store against a real repository, with the example texts of the core
// only (TC-COL-03): read, hand in, a second person hands in on an outdated
// state, the refusal, the merge, the same word changed by both, and two
// writes in the same moment. Everything lies in a new folder of the
// repository, which the run names and leaves there. The branch has to exist.
//
//   node test/try-store.mjs github OWNER/NAME BRANCH
//   node test/try-store.mjs gitlab GROUP/NAME BRANCH https://ADDRESS
//
// The key is read from the environment variable TEICRAFTER_KEY or asked for
// on the terminal without showing it. It is never an argument, since those
// stay in the history of the shell, and it is written nowhere.

import { pathToFileURL } from "node:url";
import { createGitHubStore } from "../docs/core/js/github.js";
import { createGitLabStore } from "../docs/core/js/gitlab.js";
import { handIn } from "../docs/core/js/handin.js";
import { createKey } from "../docs/core/js/store.js";
import { APPARATUS, DOCUMENT, exampleFiles, slots, WORK } from "./unit/handin-example.mjs";

/**
 * Runs the sequence. Throws at the first step whose result differs.
 * @param {import("../docs/core/js/store.js").Store} store @param {string} folder @param {(line: string) => void} [say]
 */
export async function trial(store, folder, say = () => {}) {
  const at = (/** @type {string} */ name) => `${folder}/${name}`;
  const files = Object.fromEntries(Object.entries(exampleFiles()).map(([name, text]) => [at(name), text]));
  const paths = Object.keys(files);
  const document = at(DOCUMENT);
  const step = async (/** @type {string} */ name, /** @type {() => Promise<any>} */ run) => {
    const start = Date.now();
    const result = await run();
    say(`${name}: as expected, ${((Date.now() - start) / 1000).toFixed(1)} s`);
    return result;
  };
  const same = (/** @type {any} */ is, /** @type {any} */ expected) => {
    if (JSON.stringify(is) !== JSON.stringify(expected)) throw new Error(`differs from what was expected:\n${JSON.stringify(is).slice(0, 600)}\n${JSON.stringify(expected).slice(0, 600)}`);
  };
  const refused = async (/** @type {Promise<any>} */ write) => {
    const problem = await write.then(() => null, (e) => e);
    if (problem?.kind !== "changed") throw problem ?? new Error("the write on an outdated state was not refused");
  };
  const change = (/** @type {Record<string, any>} */ from, /** @type {string} */ a, /** @type {string} */ b) => {
    if (from[document].split(a).length !== 2) throw new Error(`${a} does not stand once in the text`);
    return { ...from, [document]: from[document].replace(a, () => b) };
  };
  const give = (/** @type {any} */ base, /** @type {any} */ own, /** @type {string} */ person, /** @type {any} */ more = {}) =>
    handIn({ store, base, files: own, document, workPath: at(WORK), person, draft: `trial-${person}`, message: `teiCrafter trial, ${person}`, slots, ...more });

  const begin = await step("read the branch, where the folder does not exist yet", async () => {
    const state = await store.read(paths);
    same(Object.values(state.files), paths.map(() => null));
    return state;
  });
  const first = await step("write three new files as one commit", () => store.write({ expected: begin.commit, files, message: "teiCrafter trial, example texts" }));
  const base = await step("read them back to the byte", async () => {
    const state = await store.read(paths);
    same(state, { commit: first.commit, files });
    return state;
  });
  const anna = await step("the first person hands in", async () => {
    const r = await give(base, change(files, ">karl<", ">Karl<"), "anna");
    same([r.done, /** @type {any} */ (r).state?.files[document]], [true, change(files, ">karl<", ">Karl<")[document]]);
    return r;
  });
  await step("a write on the outdated state is refused", () => refused(store.write({ expected: base.commit, files: { [at(APPARATUS)]: files[at(APPARATUS)].replace("sentence", "phrase") }, message: "teiCrafter trial, must not arrive" })));
  const both = change(change(files, ">karl<", ">Karl<"), ">ſprach<", ">sprach<");
  const berta = await step("the second person hands in from the outdated state, and both changes come together", async () => {
    const r = await give(base, change(files, ">ſprach<", ">sprach<"), "berta");
    same([r.done, (await store.read([document])).files[document]], [true, both[document]]);
    return r;
  });
  await step("the same word changed by both stops, and a decision lets it be handed in", async () => {
    const own = change(anna.state.files, ">ſprach<", ">SPRACH<");
    const r = await give(anna.state, own, "anna");
    if (r.done) throw new Error("the same word did not stop");
    same([r.stops.map((s) => s.kind), r.latest.commit], [["word"], berta.state.commit]);
    const again = await give(r.base, r.files, "anna", { decisions: { [r.stops[0].key]: "mine" } });
    same([again.done, (await store.read([document])).files[document]], [true, change(both, ">sprach<", ">SPRACH<")[document]]);
  });
  await step("two writes in the same moment, one of them is refused or its state is named", async () => {
    const now = await store.read(paths);
    const write = (/** @type {string} */ name) => store.write({ expected: now.commit, files: { [at(`${name}.txt`)]: name }, message: `teiCrafter trial, ${name}`, watch: [at("one.txt"), at("two.txt")] });
    const results = await Promise.allSettled([write("one"), write("two")]);
    const lost = results.filter((r) => r.status === "rejected");
    if (lost.length) await refused(Promise.reject(/** @type {PromiseRejectedResult} */ (lost[0]).reason));
    same(lost.length + results.filter((r) => r.status === "fulfilled" && r.value.overtaken).length, 1);
  });
  await step("a text above one megabyte arrives whole", async () => {
    const now = await store.read([document]);
    const large = files[document].repeat(Math.ceil(1.2e6 / files[document].length));
    const r = await store.write({ expected: now.commit, files: { [at("large.txt")]: large }, message: "teiCrafter trial, large text" });
    same((await store.read([at("large.txt")], r.commit)).files[at("large.txt")] === large, true);
  });
  await step("an earlier state can still be read", async () => same(await store.read(paths, first.commit), { commit: first.commit, files }));
}

/** Asks for the key without showing it. @returns {Promise<string>} */
async function ask() {
  const { stdin, stderr } = process;
  if (!stdin.isTTY) throw new Error("no key: set TEICRAFTER_KEY or run this on a terminal");
  stderr.write("Key: ");
  stdin.setRawMode(true);
  let key = "";
  for await (const part of stdin.setEncoding("utf8")) {
    if (part.includes("\u0003")) process.exit(1);
    key += part;
    if (/[\r\n]/.test(part)) break;
  }
  stdin.setRawMode(false);
  stderr.write("\n");
  return key;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [server, repository, branch, address] = process.argv.slice(2);
  if (!repository?.includes("/") || !branch || !["github", "gitlab"].includes(server) || (server === "gitlab" && !address)) {
    console.error("node test/try-store.mjs github OWNER/NAME BRANCH\nnode test/try-store.mjs gitlab GROUP/NAME BRANCH https://ADDRESS");
    process.exit(2);
  }
  const access = createKey();
  access.set(process.env.TEICRAFTER_KEY ?? (await ask()));
  const store = server === "github" ? createGitHubStore({ repository, branch, access, ...(address ? { address } : {}) }) : createGitLabStore({ address, project: repository, branch, access });
  const folder = `teicrafter-trial-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}`;
  try {
    console.log(`${repository}, branch ${branch}, folder ${folder}, as ${(await store.person()).id}`);
    await trial(store, folder, console.log);
    console.log("the whole sequence went as expected");
  } catch (e) {
    console.error(`stopped: ${/** @type {any} */ (e).message}`);
    process.exitCode = 1;
  }
}
