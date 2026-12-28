// The facts beside a hit of a register or an authority (js/ui.js): only the
// dates of the entry are shortened, since two entries may differ in an
// identifier or a file name that looks like one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { factsOf } from "../../docs/core/js/ui.js";

test("the dates of an entry are shortened to years, and an identifier or a file name with a date stays whole", () => {
  assert.deepEqual(factsOf(["1881-11-28 – 1942-02-22", "", "pers.1881-11-28", "1-mal in Brief 1901-05-03"], "1881-11-28 – 1942-02-22"), {
    meta: "1881-11-28 – 1942-02-22, pers.1881-11-28, 1-mal in Brief 1901-05-03",
    brief: "1881 – 1942, pers.1881-11-28, 1-mal in Brief 1901-05-03",
  });
  assert.equal(factsOf(["1914-18"], "1914-18").brief, "1914-18");
  assert.equal(factsOf([undefined, "x"]).brief, "x");
});
