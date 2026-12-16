// Local stand-ins for the two outside services the editor talks to, installed
// on a browser context so that no case needs the network: the IIIF image
// service of the SZD edition (docs/core/js/iiif.js, address built by manifestFor
// in its edition.js) and the authority search of lobid-gnd (its lobid.js).
// Every other request outside the test server is aborted and recorded, and a
// case fails on a non-empty record.

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

/** The SZD edition folder, against which the paths of its document index resolve. */
const DOCS = fileURLToPath(new URL("../editions/szd/", import.meta.url));
const INDEX = JSON.parse(await readFile(new URL("../editions/szd/data/index.json", import.meta.url), "utf8"));
const DOCUMENTS = INDEX.collections.flatMap((/** @type {any} */ c) => c.documents);
/** The only page image the stand-in serves, for every page of every document. */
const PAGE_IMAGE = await readFile(new URL("../../docs/core/vendor/openseadragon/images/home_rest.png", import.meta.url));

const MANIFEST = /^https:\/\/gams\.uni-graz\.at\/o:(szd\.\d+)\/sdef:IIIF\/getManifest$/;
const IMAGE = /^https:\/\/gams\.uni-graz\.at\/stand-in\/(o_szd\.\d+)\/(\d+)\.png$/;
const LOBID = "https://lobid.org/gnd/search";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, OPTIONS" };

/**
 * Fixed answers of the authority search, as the single script that held the
 * browser checks before had them: reduced shapes of the lobid-gnd search answer with the fields lobid.js
 * reads, not recorded responses. lobid answers with persons matching the
 * query only in relations or biography as well; a fixed answer makes the
 * ranking checkable.
 */
export const LOBID_FIXTURE = {
  member: [
    { gndIdentifier: "1001", preferredName: "Böing, Itai", biographicalOrHistoricalInformation: ["Briefpartner von Eugen Wolbe"] },
    { gndIdentifier: "1002", preferredName: "Wolber, Eugen", dateOfBirth: ["1880"] },
    { gndIdentifier: "1003", preferredName: "Thoma, Hans", variantName: ["Thoma, J."], biographicalOrHistoricalInformation: ["Verleger, kannte Eugen Wolbe"] },
    { gndIdentifier: "1004", preferredName: "Wolbe, Eugen", dateOfBirth: ["1873"], dateOfDeath: ["1938"] },
  ],
};

/** The place answer of that script, unchanged: a reduced shape as well. */
export const LOBID_PLACES = {
  member: [
    { gndIdentifier: "4005728-8", preferredName: "Berlin", type: ["PlaceOrGeographicName"], geographicAreaCode: [{ label: "Deutschland" }], sameAs: [{ id: "https://sws.geonames.org/2950159" }] },
    { gndIdentifier: "1234567-1", preferredName: "Berlin-Mitte", type: ["PlaceOrGeographicName"] },
  ],
};

/**
 * Not taken from the old script. The old script let the search for the
 * publisher go to the real service. This answer is reduced from what lobid.js
 * reads (identifier, preferred name, dates of birth and death), with name,
 * identifier and years of the person index of the repository
 * (edition/register/szd-persons.json, SZDPER.2188).
 */
export const LOBID_PUBLISHER = {
  member: [{ gndIdentifier: "116402873", preferredName: "Reichner, Herbert", dateOfBirth: ["1899-03-04"], dateOfDeath: ["1971"] }],
};

/** The answer of the stand-in authority search to one request address. @param {URL} url */
export function lobidAnswer(url) {
  if (url.searchParams.get("filter")?.endsWith("PlaceOrGeographicName")) return LOBID_PLACES;
  if (/reichner/i.test(url.searchParams.get("q") ?? "")) return LOBID_PUBLISHER;
  return LOBID_FIXTURE;
}

/**
 * The manifest stand-in. Its shape follows what docs/core/js/iiif.js reads of a
 * IIIF Presentation 2 manifest (label, sequences[0].canvases[], each with a
 * label and images[0].resource["@id"], no image service so that the viewer
 * takes a plain image), and it is NOT a recorded response of the real image
 * service: no file of the repository holds one and none was fetched. Count and
 * labels of the pages are derived from the document, one canvas per <pb>, the
 * label being its @n. Properties of the real manifest that this cannot know
 * (its page labels, image sizes, tile services) are not reproduced.
 * @param {string} objectId such as o_szd.1222
 * @returns {Promise<object | null>} null for an object that is not in the document list
 */
async function manifestFor(objectId) {
  const entry = DOCUMENTS.find((/** @type {any} */ d) => d.objectId === objectId);
  if (!entry) return null;
  const xml = await readFile(`${DOCS}${entry.path}`, "utf8");
  const breaks = [...xml.matchAll(/<pb\b[^>]*>/g)].map((m) => /\bn="([^"]*)"/.exec(m[0])?.[1] ?? "");
  return {
    label: objectId,
    sequences: [
      {
        canvases: breaks.map((n, i) => ({
          label: n || String(i + 1),
          images: [{ resource: { "@id": `https://gams.uni-graz.at/stand-in/${objectId}/${i + 1}.png` } }],
        })),
      },
    ],
  };
}

/**
 * Answers the two outside services on a context and aborts and records every
 * other request outside the test server. The record also names a manifest
 * asked for an object the document list does not know.
 * @param {import("playwright").BrowserContext} context @param {string} origin the test server
 * @returns {Promise<string[]>} the outside addresses that were not answered, filled while the context runs
 */
export async function installServices(context, origin) {
  /** @type {string[]} */
  const outside = [];
  await context.route("**/*", async (route) => {
    const request = route.request();
    const address = request.url();
    if (address.startsWith(`${origin}/`) || address.startsWith("data:") || address.startsWith("blob:")) return route.continue();
    // The browser asks cross-origin answers for their permission first.
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const manifest = MANIFEST.exec(address);
    if (manifest) {
      const body = await manifestFor(`o_${manifest[1]}`);
      if (body) return route.fulfill({ headers: CORS, contentType: "application/ld+json", body: JSON.stringify(body) });
      outside.push(address);
      return route.abort();
    }
    // The viewer loads page images with crossOriginPolicy "Anonymous", which needs the header.
    if (IMAGE.test(address)) return route.fulfill({ headers: CORS, contentType: "image/png", body: PAGE_IMAGE });
    if (address.startsWith(`${LOBID}?`)) return route.fulfill({ headers: CORS, json: lobidAnswer(new URL(address)) });
    outside.push(address);
    return route.abort();
  });
  return outside;
}
