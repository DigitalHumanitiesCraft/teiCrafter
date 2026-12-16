// The recorder of the browser scenarios: a check that is handed a promise
// instead of its awaited value would always hold, so it fails by its name.
// The recorder runs here without a browser, since a run that opens no page
// needs none.

import assert from "node:assert/strict";
import { test } from "node:test";
import { scenario } from "../browser/scenario.mjs";

test("a check handed a promise fails by its name, a check handed a value is judged by it", async () => {
  /** @type {Record<string, string>} */
  const outcome = {};
  const t = /** @type {any} */ ({
    test: async (/** @type {string} */ name, /** @type {() => unknown} */ body) => {
      try {
        await body();
        outcome[name] = "pass";
      } catch (err) {
        outcome[name] = `fail: ${err instanceof Error ? err.message : err}`;
      }
    },
  });
  await scenario(t, { browser: /** @type {any} */ (null), origin: "http://127.0.0.1:1" }, async ({ check }) => {
    check("a promise of false", Promise.resolve(false));
    check("a promise of true", Promise.resolve(true));
    check("a value", true);
  });
  assert.equal(outcome["a value"], "pass");
  assert.match(outcome["a promise of false"], /^fail: .*promise/);
  assert.match(outcome["a promise of true"], /^fail: .*promise/);
});
