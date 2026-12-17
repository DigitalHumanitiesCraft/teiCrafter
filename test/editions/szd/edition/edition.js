// The edition of Stefan Zweig Digital: the slots of core/edition.schema.json
// filled for its holdings. The editor loads this module through
// core/js/boot.js; it imports nothing of the core, and the helpers it needs
// arrive as arguments of its functions.
//
// Provenance: the core and this edition derive from the editor in the
// repository szd-teiCrafter at commit 2db102b. The decision numbers ADR-...
// in the comments of the core, of this edition and of the tools are that
// repository's decisions at that commit; the core cannot name it, since its
// boundary check refuses the name of an edition in any core file.

import { isGndId } from "./gnd.js";
import { searchGnd } from "./lobid.js";

// Reference forms of the Stefan Zweig Digital holdings: persons point to the
// person index as "#SZDPER.n", because the GAMS RDF transform appends @ref to
// the index URI (szd-TORDF.xsl of SZD-split); GND URIs use http as in the
// holdings.
const GND_PREFIX = "http://d-nb.info/gnd/";
const GEONAMES_PREFIX = "http://www.geonames.org/";
const ORGANISATION_INDEX = "https://gams.uni-graz.at/o:szd.organisation#";

/** What a register entry shows under its name: its dates, its GND and its identifier. @param {{ id: string, dates: string, gnd: string }} e */
const registerMeta = (e) => [e.dates, e.gnd && `GND ${e.gnd}`, e.id];

export default {
  /** The language of the interface: its cases test the German texts. */
  language: "de",
  name: "Stefan Zweig Digital",
  /** Product name for the title fallback, the acceptance note and browser storage. */
  product: "teiCrafter SZD",
  storageKey: "teicrafter-szd",
  /** The links of the site that serves this editor; the logo is a file of the edition under its own rights (NOTICE.md). */
  footer: [
    { label: "Digital Humanities Craft", href: "https://dhcraft.org", image: "edition/dhcraft-logo.png" },
    { label: "GitHub", href: "https://github.com/DigitalHumanitiesCraft/szd-teiCrafter", icon: "github" },
    { label: "Impressum", href: "https://dhcraft.org/imprint/" },
  ],

  /**
   * The document list by collection, built by
   * node tools/build-document-index.mjs test/editions/szd --list test/editions/szd/tools/working-set.json
   */
  documents: "data/index.json",

  /**
   * The collections of the holdings, one folder under data/ each (ADR-009).
   * The document list, tools/build-document-index.mjs and
   * the import of the working set in test/editions/szd/tools/ read them from here.
   */
  collections: [
    { key: "korrespondenzen", label: "Korrespondenzen", description: "Briefe von und an Stefan Zweig, mit Umschlägen und Beilagen." },
    { key: "lebensdokumente", label: "Lebensdokumente", description: "Verträge, Ausweise, Notizbücher und Register aus Zweigs Leben." },
    { key: "werke", label: "Werke", description: "Manuskripte und Typoskripte seiner Werke, meist mit Personen im standOff." },
    { key: "aufsatzablage", label: "Aufsatzablage", description: "Zweigs Ablage von Aufsätzen und Zeitungsbeiträgen." },
  ],

  /**
   * The converter appends the shelfmark to the title of some documents. The
   * interface shows the two apart, the title alone in the header.
   * @param {string} title
   * @returns {{ title: string, shelfmark: string }}
   */
  titleParts(title) {
    const m = /^(.+?),\s+(SZ-[A-Z0-9]+\/\S+)$/.exec(title);
    return m ? { title: m[1], shelfmark: m[2] } : { title, shelfmark: "" };
  },

  /**
   * GAMS serves a IIIF Presentation manifest per SZD object. The TEI carries
   * the object id as idno[@type="objectId"] in the form o_szd.NNNN.
   * @param {Record<string, string>} idnos
   * @returns {string | null}
   */
  manifestFor(idnos) {
    const id = idnos.objectId;
    if (!id || !/^o_szd\.\d+$/.test(id)) return null;
    return `https://gams.uni-graz.at/${id.replace("_", ":")}/sdef:IIIF/getManifest`;
  },

  /**
   * The date of a document, from which the date dialog completes incomplete
   * dates (knowledge/annotation.md): the converter writes it into the title,
   * „vom 4. Januar 1935“ or „1906-11-23“, and „o. D.“ (ohne Datum) names none.
   * @param {string} xml
   * @param {{ parseDate: (text: string) => any }} helpers the date parser of the core
   * @returns {string | null} an ISO value
   */
  documentDate(xml, { parseDate }) {
    const title = /<titleStmt\b[\s\S]*?<title\b[^>]*>([\s\S]*?)<\/title>/.exec(xml)?.[1].replace(/<[^>]*>/g, "") ?? "";
    if (!title || /\bo\.\s*D\./.test(title)) return null;
    const date = parseDate(title);
    return date?.form === "when" && !date.inferred ? date.when : null;
  },

  /**
   * Element suggestions in the editor: the structural elements the letter
   * work needs, not the whole of TEI. The elements of the actions are added
   * from the registry. Typing "<" offers these.
   */
  elements: [{ name: "lb" }, { name: "pb", attributes: ["n", "facs"] }, { name: "p" }],

  /**
   * The annotation actions as data (js/actions.js): element, attributes with
   * the registers and lookups a reference uses, views and the HTR marker each
   * resolves. The schema refuses an
   * action whose markup it does not know when the editor loads.
   */
  actions: "edition/actions.json",
  /**
   * Beside its actions a person may mark a passage with any other element of
   * the schema, written only where TEI allows it at that place, as a
   * salutation in <seg type="salutation">.
   */
  otherElements: true,
  /**
   * A passage an action wraps holds no markup apart from the line-break
   * element, so a name broken across lines becomes one mark and no mark
   * encloses another.
   */
  passages: { elements: ["lb"] },
  /**
   * The schemas, strictest first (ADR-014). The editor validates against the
   * first one that loads. The project schema is the RELAX NG generated from
   * the ODD of SZD-split, pinned here once it exists (ADR-010); TEI All of
   * the core is the fallback, which constrains little and compiles slowly.
   */
  schemas: [{ url: "core/schemas/tei-p5-4.11.0/tei_all.rng", label: "TEI All (P5 4.11.0)", fallback: true }],

  /**
   * Project rules written for the tests of the core (rules.sch): the phase
   * editing checks after every valid result that the page breaks are numbered
   * from 1 in their order and blocks the acceptance, and the phase review
   * adds the readings marked as uncertain, on request.
   */
  projectRules: {
    url: "edition/rules.sch",
    label: "Projektregeln",
    automatic: { phase: "editing", label: "Bearbeitung" },
    onRequest: [
      { phase: "review", label: "Durchsicht" },
      { phase: "editing", label: "Bearbeitung" },
    ],
  },

  /**
   * The registers a reference of an action points into (edition/actions.json).
   * Persons point to the SZD person index, bodies to the organisation index,
   * written as the GND of an entry that has one, like the holdings
   * (SZD-split knowledge/collections.md). `ignore` lists words of address
   * and articles that a marked name often carries.
   */
  registers: {
    persons: {
      label: "SZD-Personenindex",
      explain: "Beim Tippen wird im SZD-Personenindex gesucht, einer Datei dieser Edition.",
      file: "edition/register/szd-persons.json",
      idExample: "SZDPER.2188",
      ignore: ["Frau", "Fräulein", "Herr", "Herrn", "Dr", "Doktor", "Professor", "Prof"],
      /** @param {string} id e.g. SZDPER.2188 */
      ref: (id) => `#${id}`,
      /** The register id of a reference, or "". The full URI that earlier versions of the editor wrote is still read. @param {string} ref */
      idOf: (ref) => /^(?:https:\/\/gams\.uni-graz\.at\/o:szd\.personen)?#(SZDPER\.\d+)$/.exec(ref.trim())?.[1] ?? "",
      /** @param {string} value */
      isId: (value) => /^SZDPER\.\d+$/.test(value.trim()),
      /** @param {{ id: string }} entry */
      choiceOf: (entry) => entry.id,
      metaOf: registerMeta,
    },
    organisations: {
      label: "SZD-Organisationsindex",
      explain: "Beim Tippen wird im SZD-Organisationsindex gesucht, einer Datei dieser Edition.",
      file: "edition/register/szd-organisations.json",
      idExample: "SZDORG.42",
      ignore: ["der", "die", "das", "dem", "den", "des"],
      /** @param {string} id e.g. SZDORG.42 */
      ref: (id) => `${ORGANISATION_INDEX}${id}`,
      /** @param {string} ref */
      idOf: (ref) => (ref.startsWith(ORGANISATION_INDEX) ? ref.slice(ORGANISATION_INDEX.length) : ""),
      /** @param {string} value */
      isId: (value) => /^SZDORG\.\d+$/.test(value.trim()),
      /** An entry with a GND is referenced by it. @param {{ id: string, gnd: string }} entry */
      choiceOf: (entry) => entry.gnd || entry.id,
      metaOf: registerMeta,
    },
  },

  /**
   * The authority lookups of the actions. The GND is searched through
   * lobid-gnd, only on request; GND URIs use http as in the holdings and
   * carry the check character in upper case. Places (knowledge/annotation.md)
   * carry the GND and, where its record links one, GeoNames in one @ref,
   * separated by a space; GeoNames is read from the GND record's sameAs,
   * since its own API needs a registered user name, and is typed as gn:ID.
   */
  authorities: {
    gnd: {
      label: "GND",
      explain: "Die Suche in der GND fragt erst auf deinen Klick oder Enter im Suchfeld die Gemeinsame Normdatei über den Dienst lobid.org und schickt dafür nur den Suchtext und die gesuchte Art dorthin. Verknüpft wird erst, was du auswählst.",
      where: "in der GND",
      idExample: "eine GND-ID",
      search: searchGnd,
      isId: isGndId,
      /** @param {string} id */
      ref: (id) => `${GND_PREFIX}${id.trim().toUpperCase()}`,
      /** @param {string} ref */
      idOf: (ref) => (ref.startsWith(GND_PREFIX) ? ref.slice(GND_PREFIX.length) : ""),
      /** A place brings the GeoNames id its record links to. @param {{ id: string, geonames: string }} hit */
      choiceOf: (hit) => [hit.id, hit.geonames && `gn:${hit.geonames}`].filter(Boolean).join(" "),
      /** @param {{ id: string, dates: string, info: string, geonames: string }} hit */
      metaOf: (hit) => [hit.dates, hit.info, `GND ${hit.id}`, hit.geonames && `GeoNames ${hit.geonames}`],
    },
    geonames: {
      label: "GeoNames",
      explain: "Eine GeoNames-Kennung kommt aus dem GND-Datensatz des Ortes; GeoNames selbst wird nicht gefragt.",
      idExample: "gn:2761367",
      /** @param {string} value */
      isId: (value) => /^gn:\d+$/i.test(value.trim()) || /geonames\.org\/\d+$/.test(value.trim()),
      /** @param {string} value */
      ref: (value) => `${GEONAMES_PREFIX}${/(\d+)$/.exec(value.trim())?.[1] ?? ""}`,
      /** @param {string} ref */
      idOf: (ref) => {
        const id = /geonames\.org\/(\d+)/.exec(ref)?.[1];
        return id ? `gn:${id}` : "";
      },
    },
  },

  /**
   * New documents, empty or from a text file, with the header the holdings
   * share: title, shelfmark and the GAMS object id, which the facsimile is
   * looked up by (manifestFor), and the body inside div type="document".
   * The converted holdings also list a facsimile with one surface per page
   * and point to it from each pb; a new document has no images the editor
   * knows of, so its page breaks carry no @facs.
   */
  newDocument: {
    template: "edition/template.tei.xml",
    fields: [
      { name: "objectId", label: "Objekt-ID", pattern: "^o_szd\\.\\d+$", hint: "In der Form o_szd.1234, wie GAMS das Objekt nennt." },
      { name: "shelfmark", label: "Signatur", hint: "Etwa SZ-SAM/B7.37.", placeholder: "Signatur fehlt noch." },
    ],
    placeholders: ["Angaben zur Veröffentlichung fehlen noch."],
  },

  /** The marked text without line breaks and HTR marker syntax, as a search query. @param {string} text */
  searchText: (text) => text.replace(/<[^>]*>/g, " ").replace(/~~|\[\?\]|[{}]/g, "").replace(/\s+/g, " ").trim(),

  /**
   * The pseudonymous editor (ADR-018): a short code chosen per browser, never
   * a real name, declared in titleStmt and named in one change per day.
   */
  editorRecord: {
    /** @param {string} code */
    id: (code) => `editor-${code}`,
    /** @param {string} code */
    xml: (code) => `<respStmt xml:id="editor-${code}"><resp>Bearbeitet im teiCrafter SZD unter einem Pseudonym</resp><name>${code}</name></respStmt>`,
    note: "Bearbeitet im teiCrafter SZD.",
  },

  /**
   * Review of outside proposals (js/proposals.js, knowledge/annotation.md):
   * the roles an accepted proposal names in @resp, declared in titleStmt on
   * its first acceptance, and the identifier a proposal file must name.
   */
  review: {
    producer: {
      id: "resp-agent-annotation",
      xml: '<respStmt xml:id="resp-agent-annotation"><resp>Annotation proposed by an LLM agent under the annotation rules of teiCrafter SZD; run record in the proposal file</resp><name>LLM agent</name></respStmt>',
    },
    reviewer: {
      id: "resp-editor-review",
      xml: '<respStmt xml:id="resp-editor-review"><resp>Proposal reviewed and accepted in teiCrafter SZD</resp><name>Editorial review</name></respStmt>',
    },
    /** @param {Record<string, string>} idnos */
    documentId: (idnos) => idnos.objectId ?? "",
  },

  /**
   * The text view (js/textview.js): which part of the document it shows, how
   * structure becomes layout, and how open HTR spots look in it.
   */
  textView: {
    root: "body",
    lineBreak: "lb",
    pageBreak: "pb",
    blocks: ["div", "p", "head", "ab", "lg", "l", "list", "item", "opener", "closer", "dateline", "salute", "signed", "postscript", "note", "table", "row", "fw"],
    /** The elements drawn as marks, with the name a mark without registry entry shows. */
    marks: { persName: "Person", placeName: "Ort", orgName: "Organisation", date: "Datum", del: "Streichung", add: "Ergänzung", unclear: "Unsicher" },
    /**
     * Open spots drawn in their meaning: the text before and after the content
     * of a marker of each kind is hidden, and the content is styled by its
     * kind (tv-open-<key>). They match the markers of edition/actions.json; a
     * spot that does not start and end with them shows its marker text.
     */
    delimiters: [
      { key: "del", open: "~~", close: "~~" },
      { key: "add", open: "{", close: "}" },
    ],
    /** Parts of open spots drawn as a badge instead of their marker text. */
    badges: [
      { pattern: "\\[\\?(?:\\d+\\?)?\\]", text: "?", tip: "Unsicher gelesen, noch offen" },
      { pattern: "\\[\\.\\.\\.(?:\\d+\\.\\.\\.)?\\]", text: "Lücke", tip: "Unlesbare Stelle, noch offen" },
    ],
  },

  /**
   * Open work besides the markers of the actions: HTR output of szd-htr that
   * has no encoding rule (S4 in knowledge/plan.md), so F8 selects it and the
   * menu says so and marker syntax the actions do not resolve; marks without a
   * required value are found from the action registry. Brackets count only standing apart from
   * words, so a supplied "G[ro]d" or a numbered "[3500]" is left alone, and
   * the header is not searched.
   */
  openWork: {
    patterns: [
      // [?] or [?3?] on its own, not attached to a word as the Unsicher marker is.
      { key: "unsure", label: "Unsicher ohne Wort", pattern: "(?<![^\\s<>[\\]{}])\\[\\?(?:\\d+\\?)?\\]", flags: "g" },
      // [...] and [...5...]: an illegible passage, with the estimated number of characters.
      { key: "gap", label: "Lücke", pattern: "\\[\\.\\.\\.(?:\\d+\\.\\.\\.)?\\]", flags: "g" },
      // A remark of the transcription such as [Randnotiz links:] or [Unterschrift unleserlich].
      { key: "remark", label: "HTR-Kommentar", pattern: "(?<![\\p{L}\\p{N}])\\[\\p{L}[^[\\]<>\\n]{2,}\\](?![\\p{L}\\p{N}])", flags: "gu" },
    ],
    /**
     * Marker syntax the actions do not resolve, such as a deletion running over
     * a line break ("~~a raison<lb/>de nouvelles~~"): each leftover "~~", "{" or
     * "}" counts, so such a document is not ready for acceptance.
     */
    leftover: { key: "stray", label: "HTR-Marker über eine Zeile hinaus", pattern: "~~|[{}]", flags: "g" },
    /**
     * Marks still without a value their action requires (knowledge/annotation.md):
     * a person, place or body without @ref, a date without an ISO value. They
     * block acceptance like the HTR markers, and F8 opens their card.
     */
    missing: { label: "Noch nicht verknüpft" },
  },
};
