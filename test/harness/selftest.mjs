/**
 * Harness self-test (DoD negative test): proves the validator actually catches
 * problems. If this passes, the "other side" is trustworthy before we measure
 * any real round-trip with it.
 *
 *   unedited editor candidate -> MUST pass exact bytes and validator gates
 *   one <w> removed           -> MUST fail the validator at L1 and L3
 *   processing instruction lost -> MUST fail exact bytes alone
 *
 * Usage: node test/harness/selftest.mjs
 */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runValidate } from "./_validate_runner.mjs";
import { assertExactBytes, openEditionBytes, serializeEditionBytes } from "./_edition_bytes.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const TEST = resolve(HERE, "..");

const fixture = join(TEST, "fixtures-synthetic", "wb-synthetic-folio.xml");
const manifest = join(TEST, "fixtures-synthetic", "manifest.json");
const sch = join(TEST, "fixtures-synthetic", "Bilderfassung-synthetic.sch");
const work = resolve(process.env.TCR_REPORTS_DIR || join(TEST, "reports"), "selftest");
mkdirSync(work, { recursive: true });

const input = readFileSync(fixture);
const { state, bom } = openEditionBytes(input);
const bytes = serializeEditionBytes(state, bom);
assertExactBytes(bytes, input, "unedited candidate");

const identity = join(work, "identity.xml");
writeFileSync(identity, bytes);
const src = bytes.toString("utf-8");

// corrupted: drop the first <w ...>...</w> (removes one word + one xml:id, unreferenced)
const corrupted = join(work, "corrupted.xml");
const broken = src.replace(/<w xml:id="w_1_1">In<\/w>\s*/, "");
if (broken === src) { console.error("SELFTEST SETUP ERROR: could not corrupt fixture"); process.exit(4); }
writeFileSync(corrupted, broken, "utf-8");

// Loss of an XML model hint need not disturb the comparative validator.
const noModel = Buffer.from(src.replace(/^<\?xml-model[^\r\n]*\?>\r?\n/m, ""), "utf-8");
const metadataLoss = join(work, "metadata-loss.xml");
assert.throws(() => assertExactBytes(noModel, input, "missing XML model"), /XML bytes differ/);
writeFileSync(metadataLoss, noModel);

function run(candidate, tag) {
  const out = join(work, `${tag}.report.json`);
  const args = ["--input", fixture, "--candidate", candidate,
    "--manifest", manifest, "--sch", sch, "--json-out", out, "--quiet"];
  const code = runValidate(args);
  assert.ok(code === 0 || code === 2, `${tag}: unexpected validator exit code ${code}`);
  return { code, report: JSON.parse(readFileSync(out, "utf-8")) };
}

const checks = [];
function expect(name, cond) { checks.push({ name, ok: !!cond }); }

const idn = run(identity, "identity");
expect("identity: exit code 0", idn.code === 0);
expect("identity: verdict pass", idn.report.verdict === "pass");
expect("identity: L1 fidelity pass", idn.report.levels.L1.pass === true);
expect("identity: L3 counts preserved", idn.report.levels.L3.countsPreserved === true);
expect("identity: w count 12", idn.report.levels.L1.wCountCandidate === 12);
expect("identity: Schematron valid", idn.report.levels.L2.sch && idn.report.levels.L2.sch.valid === true);

const cor = run(corrupted, "corrupted");
expect("corrupted: exit code 2 (gate fail)", cor.code === 2);
expect("corrupted: verdict fail", cor.report.verdict === "fail");
expect("corrupted: L1 fidelity FAILS", cor.report.levels.L1.pass === false);
expect("corrupted: L1 reports a divergence", !!cor.report.levels.L1.firstDivergence);
expect("corrupted: L3 counts NOT preserved", cor.report.levels.L3.countsPreserved === false);
expect("corrupted: w delta is -1", cor.report.levels.L3.counts.w.delta === -1);
expect("corrupted: lostWords names the removed word 'In'", cor.report.levels.L1.lostWords.includes("In"));
expect("corrupted: firstDivergence is the deletion at index 0", cor.report.levels.L1.firstDivergence && cor.report.levels.L1.firstDivergence.index === 0);

const metadata = run(metadataLoss, "metadata-loss");
expect("metadata loss: exact-byte check rejects it although the validator passes",
  metadata.code === 0 && metadata.report.verdict === "pass");

console.log("\nHarness self-test");
console.log("=".repeat(60));
let failed = 0;
for (const c of checks) {
  console.log(`  ${c.ok ? "ok  " : "FAIL"}  ${c.name}`);
  if (!c.ok) failed++;
}
console.log("=".repeat(60));
console.log(failed ? `SELF-TEST FAILED (${failed}/${checks.length})` : `SELF-TEST PASSED (${checks.length}/${checks.length})`);
process.exit(failed ? 1 : 0);
