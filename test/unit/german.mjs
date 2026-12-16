// The unit tests whose cases check German texts of the interface read them
// in German, as an edition with "language": "de" sets them in the browser
// (js/boot.js). Imported first, before the modules under test.

import { readFileSync } from "node:fs";
import { setLabels } from "../../docs/core/js/labels.js";

setLabels("de", JSON.parse(readFileSync(new URL("../../docs/core/labels/de.json", import.meta.url), "utf8")));
