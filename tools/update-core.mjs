// Takes over the core of this checkout into an edition repository: replaces
// its docs/core as a whole, but only when that copy is unchanged. A copy can
// rewrite its own hash list, so the copy is compared with the lists the
// version it claims had in the history of this checkout. Where the history is
// not at hand, as in a download without Git, or does not know the version,
// the copy is compared with its own list and the report says so. A changed,
// missing or added core file stops the tool before anything is written: that
// change belongs to teiCrafter as an issue first.
//
//   node tools/update-core.mjs TARGET [--dry-run]
//
// TARGET is the edition repository, which holds docs/core. --dry-run reports
// what would change and writes nothing.

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, unlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { CORE, differences, files, manifestHashes, manifestOf, manifestProblems } from "./core-manifest.mjs";

const REPO = fileURLToPath(new URL("../", import.meta.url));
const LIST = "MANIFEST.sha256";

/** The version a core folder claims, or "". @param {string} dir */
export function versionOf(dir) {
  try {
    return String(JSON.parse(readFileSync(join(dir, "VERSION.json"), "utf8")).version ?? "");
  } catch {
    return "";
  }
}

/**
 * The contents of Git objects, named as cat-file names them, in one process;
 * null for an object that does not exist, and null in all when Git fails.
 * @param {string} repo @param {string[]} objects
 * @returns {(Buffer | null)[] | null}
 */
export function catFiles(repo, objects) {
  const batch = spawnSync("git", ["cat-file", "--batch"], { cwd: repo, input: objects.map((o) => `${o}\n`).join(""), maxBuffer: 1 << 28 });
  if (batch.status !== 0) return null;
  const out = batch.stdout;
  /** @type {(Buffer | null)[]} */
  const blobs = [];
  for (let at = 0; at < out.length; ) {
    const end = out.indexOf(0x0a, at);
    const size = /^\S+ blob (\d+)$/.exec(out.subarray(at, end).toString("utf8"));
    if (!size) {
      blobs.push(null);
      at = end + 1;
      continue;
    }
    blobs.push(out.subarray(end + 1, end + 1 + Number(size[1])));
    at = end + 1 + Number(size[1]) + 1;
  }
  return blobs;
}

/**
 * The hash lists the core had in the history of a teiCrafter checkout, by
 * the version each commit claims; null when the checkout has no Git history.
 * @param {string} [repo]
 * @returns {Map<string, Set<string>> | null}
 */
export function knownLists(repo = REPO) {
  const log = spawnSync("git", ["log", "--format=%H", "--", `docs/core/${LIST}`], { cwd: repo, encoding: "utf8" });
  if (log.status !== 0) return null;
  const commits = log.stdout.split("\n").filter(Boolean);
  // One cat-file process reads every list and version.
  const blobs = catFiles(repo, commits.flatMap((c) => [`${c}:docs/core/${LIST}`, `${c}:docs/core/VERSION.json`]));
  if (!blobs) return null;
  /** @type {Map<string, Set<string>>} */
  const known = new Map();
  for (let i = 0; i + 1 < blobs.length; i += 2) {
    const [list, version] = [blobs[i]?.toString("utf8"), blobs[i + 1]?.toString("utf8")];
    if (!list || !version) continue;
    let claimed = "";
    try {
      claimed = String(JSON.parse(version).version ?? "");
    } catch {
      continue;
    }
    if (!known.has(claimed)) known.set(claimed, new Set());
    /** @type {Set<string>} */ (known.get(claimed)).add(list);
  }
  return known;
}

/**
 * Whether a core folder is an unchanged copy of the version it claims, and
 * against which list that was decided.
 * @param {string} target the core folder of the edition repository
 * @param {Map<string, Set<string>> | null} known the lists by version, null without a history
 * @returns {{ problems: string[], basis: string }}
 */
export function unchanged(target, known) {
  const version = versionOf(target);
  const lists = [...(known?.get(version) ?? [])];
  if (lists.length) {
    // The copy is unchanged when it equals one state its version had; otherwise the nearest state names the differences.
    const compared = lists.map((list) => differences(target, list)).sort((a, b) => a.length - b.length);
    return { problems: compared[0], basis: `the ${lists.length} recorded state${lists.length === 1 ? "" : "s"} of version ${version || "(none)"} in the history of this checkout` };
  }
  const reason = known ? `this checkout's history knows no core of version ${version || "(none)"}` : "this checkout has no Git history";
  return { problems: manifestProblems(target), basis: `its own ${LIST}, because ${reason}; a changed copy can rewrite its own list, so this comparison is weaker` };
}

/**
 * Replaces the core of an edition repository by the core of this checkout,
 * after checking both. Writes nothing when a check fails or when `dryRun`.
 * @param {string} repository the edition repository
 * @param {{ source?: string, known?: Map<string, Set<string>> | null, dryRun?: boolean }} [options]
 * @returns {{ ok: boolean, lines: string[] }}
 */
export function updateCore(repository, { source = CORE, known = knownLists(), dryRun = false } = {}) {
  const target = join(repository, "docs", "core");
  const lines = [];
  const own = manifestProblems(source);
  if (own.length) return { ok: false, lines: [`The core of this checkout differs from its ${LIST}, so it is not handed on:`, ...own.map((p) => `  ${p}`)] };
  const to = versionOf(source);
  const fresh = !existsSync(target);
  if (!fresh) {
    // The core of this checkout is itself a recorded state of its version, also before it is committed.
    const lists = new Map(known ?? []);
    lists.set(to, new Set([...(lists.get(to) ?? []), readFileSync(join(source, LIST), "utf8")]));
    const { problems, basis } = unchanged(target, known ? lists : null);
    lines.push(`docs/core of ${repository} was compared with ${basis}.`);
    if (problems.length) {
      return { ok: false, lines: [...lines, "It differs, so nothing was replaced. Report the change to teiCrafter as an issue, or restore the file:", ...problems.map((p) => `  ${p}`)] };
    }
  }
  const before = fresh ? [] : [...files(target), ...(existsSync(join(target, LIST)) ? [LIST] : [])];
  const after = [...files(source), LIST];
  const added = after.filter((f) => !before.includes(f));
  const removed = before.filter((f) => !after.includes(f));
  const previous = fresh ? "" : manifestOf(target);
  const current = manifestOf(source);
  if (!fresh && previous === current && existsSync(join(target, LIST)) &&
      readFileSync(join(target, LIST)).equals(readFileSync(join(source, LIST)))) {
    const prefix = dryRun ? "Dry run: " : "";
    return { ok: true, lines: [...lines, `${prefix}docs/core already matches version ${to}. Nothing was written.`] };
  }
  const old = manifestHashes(previous);
  const next = manifestHashes(current);
  const changed = after.filter((f) => before.includes(f) && f !== LIST && old.get(f) !== next.get(f));
  lines.push(`${fresh ? "Installs" : "Replaces"} the core ${fresh ? "" : `of version ${versionOf(target) || "(none)"} `}by version ${to}: ${added.length} added, ${changed.length} changed, ${removed.length} removed.`);
  if (dryRun) return { ok: true, lines: [...lines, "Dry run: nothing was written."] };
  for (const f of after) {
    mkdirSync(dirname(join(target, f)), { recursive: true });
    copyFileSync(join(source, f), join(target, f));
  }
  for (const f of removed) unlinkSync(join(target, f));
  // Folders the old core held and the new one does not are left empty; each is removed alone, never with its content.
  for (const d of [...new Set(removed.map((f) => dirname(f)))].sort((a, b) => b.length - a.length)) {
    for (let at = d; at !== "." && existsSync(join(target, at)) && !readdirSync(join(target, at)).length; at = dirname(at)) rmdirSync(join(target, at));
  }
  const check = manifestProblems(target);
  if (check.length) return { ok: false, lines: [...lines, "After copying, the core does not match its list:", ...check.map((p) => `  ${p}`)] };
  return { ok: true, lines: [...lines, `docs/core now matches its ${LIST}. Run node tools/check-edition.mjs ${repository} and try one document in the editor.`] };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { values, positionals } = parseArgs({ options: { "dry-run": { type: "boolean" } }, allowPositionals: true });
  if (!positionals[0]) {
    console.log("Usage: node tools/update-core.mjs TARGET [--dry-run], with TARGET the edition repository that holds docs/core");
    process.exit(1);
  }
  const { ok, lines } = updateCore(resolve(positionals[0]), { dryRun: values["dry-run"] });
  for (const l of lines) console.log(l);
  if (!ok) process.exitCode = 1;
}
