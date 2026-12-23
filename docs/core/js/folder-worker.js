// The worker that reads the documents of an opened folder for the search
// (js/foldersearch.js) and for the places of a register entry
// (js/registerplaces.js), reached through js/lib/worker-client.js. It keeps
// the index of each document (js/foldertext.js) by its path with a stamp of
// the state it was read in, so a question reads a document only once and
// reads it again after it changed. Requests, each answered with { id, value }
// or { id, error }:
//   { kind: "search", path, stamp, source?, reading, query, exact, skip, limit }  the hits of a query in one document
//   { kind: "places", path, stamp, source?, reading, stretches }                 places and words around stretches of one document
//   { kind: "links", source, question }                                         { elements, includes, broken }: the elements that may be links into a
//                                                                                register (js/linkhistory.js), the files the text names beside itself,
//                                                                                and whether it is not well-formed
// `source` is a File, whose places count as in the editor, or a text, whose places count in it as given; `reading` and `question` say
// what the edition calls a word and a link. A document the worker has not
// read in this state and that comes without its source is answered with
// { need: true }, as after the worker was replaced.

import { decodeXml } from "./files.js";
import { indexText, placesIn, searchIndex, termsOf } from "./foldertext.js";
import { includesOf } from "./includes.js";
import { t, takeLabels } from "./labels.js";
import { asEditorText } from "./lib/lineends.js";
import { linkElements } from "./linkhistory.js";
import { readXml, verdictOf } from "./wellformed.js";

/** The index of each document by its path. @type {Map<string, { stamp: string, index: import("./foldertext.js").TextIndex }>} */
const read = new Map();

/** The text of a source as the editor counts it. @param {File | string} source */
const textOf = async (source) => asEditorText(typeof source === "string" ? source : decodeXml(await source.arrayBuffer(), source.name).text);

/** The files a text names through XInclude; without the word it names none. @param {string} text */
const includesIn = (text) => (text.includes("include") ? [...new Set(includesOf(text).includes.map((i) => i.href))] : []);

/** Handles one request; exported for the unit tests. @param {any} data */
export async function handleRequest({ kind, path, stamp, source, reading, query, exact, skip, limit, stretches, question, labels, only }) {
  takeLabels(labels);
  if (kind === "links") {
    const text = typeof source === "string" ? source : decodeXml(await source.arrayBuffer(), source.name).text;
    // A large file beside a document, such as a facsimile, mostly holds no such element and is then read no further.
    if (!question.names.some((/** @type {string} */ name) => text.includes(`<${name}`))) return { elements: [], includes: includesIn(text), broken: false };
    // Behind a fault the scanner finds nothing, so a text that is not well-formed may hold more links than it shows.
    const broken = verdictOf(await readXml(text)).state !== "ok";
    return { elements: linkElements(typeof source === "string" ? text : asEditorText(text), question), includes: includesIn(text), broken };
  }
  if (kind !== "search" && kind !== "places") throw new Error(t("worker.unknown", { kind }));
  // The documents of a folder opened before are let go.
  if (only) for (const known of read.keys()) if (!known.startsWith(only)) read.delete(known);
  let held = read.get(path);
  if (held?.stamp !== stamp) {
    if (source === undefined) return { need: true };
    read.delete(path);
    held = { stamp, index: indexText(await textOf(source), reading) };
    read.set(path, held);
  }
  if (kind === "places") return placesIn(held.index, stretches);
  return searchIndex(held.index, termsOf(query, exact, reading.words?.normalised?.letters), { exact, skip, limit });
}

if (typeof self !== "undefined" && typeof self.addEventListener === "function") {
  self.addEventListener("message", async (/** @type {MessageEvent} */ event) => {
    const { id } = event.data;
    try {
      self.postMessage({ id, value: await handleRequest(event.data) });
    } catch (err) {
      self.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
    }
  });
}
