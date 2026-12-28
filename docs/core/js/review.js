// Review of outside proposals: loading a proposal file for the open
// document, the card of a proposal with its basis and doubt, and the
// decisions accept, change and reject. Each decision goes into a review log
// the person can save beside the proposal file; the proposals themselves live
// in the editor state (js/proposals.js).

import { dropProposal, proposalField, readProposals, setProposals, walkOrder } from "./proposals.js";
import { $, ask, placeAt } from "./ui.js";
import { t } from "./labels.js";

/**
 * @typedef {import("./proposals.js").Proposal} Proposal
 * @param {{
 *   editor: ReturnType<typeof import("./editor.js").createEditor>,
 *   documentId: () => string,
 *   actions: () => import("./actions.js").LoadedAction[],
 *   passage: import("./menu.js").PassageRules,
 *   describe: (p: Proposal) => Promise<{ title: string, detail: string, unlinked: boolean }>,
 *   values: import("./proposals.js").ValuesCheck,
 *   accept: (p: Proposal, wanted: () => boolean) => Promise<{ why: string, moved: boolean, withdrawn?: boolean }>,
 *   change: (p: Proposal) => void,
 *   report: (state: "" | "ok" | "error", message: string) => void,
 *   onDecided: () => void,
 *   next: (p: Proposal | null) => void,
 * }} options `values` checks the values of a proposal by the rules of the dialog, `accept` writes the markup or says why it did not, and whether the person went on elsewhere meanwhile; it asks `wanted` before it writes and answers `withdrawn` where the person took the acceptance back, `change`
 * opens the action's dialog on the passage, `onDecided` refreshes counters and
 * state, `next` moves on to the given proposal, or says that none is left
 */
export function createReview({ editor, documentId, actions, passage, describe, values, accept, change, report, onDecided, next }) {
  const card = $("proposal-card");
  /** @type {Proposal | null} */
  let shown = null;
  let generation = 0;
  let loaded = { file: "", producer: "", document: "" };
  /** @type {{ id: string, decision: "accepted" | "rejected" | "edited", at: string }[]} */
  let log = [];
  /** Ids pending after the last look, to notice proposals an edit withdrew. */
  let known = new Set();
  /** Whether the log holds decisions no saved file has. */
  let unsaved = false;
  /** The acceptance that waits for the schema, during which no other decision is taken and no other file is read. @type {{ id: string, done: Promise<void>, wanted: boolean } | null} */
  let deciding = null;
  /** Whether a card is on its way while the one before it still shows. Until it stands, no key decides anything. */
  let coming = false;

  const pending = () => /** @type {Proposal[]} */ (editor.state.field(proposalField, false) ?? []);
  const byId = (/** @type {string} */ id) => pending().find((p) => p.id === id) ?? null;

  /** @param {string} id @param {"accepted" | "rejected" | "edited"} decision */
  function record(id, decision) {
    log.push({ id, decision, at: new Date().toISOString() });
    known.delete(id);
    unsaved = true;
    $("proposals-log").hidden = false;
  }

  /** The start of a text on one line, for a message. @param {string} text */
  const excerpt = (text) => {
    const line = text.replace(/<[^<>]*>/g, "").replace(/\s+/g, " ").trim();
    return line.length > 40 ? `${[...line].slice(0, 40).join("")}…` : line;
  };

  /** Asks before other proposals take the place of open ones or of decisions no file holds. */
  async function mayReplace() {
    const open = pending().length;
    if (!open && !unsaved) return true;
    const choice = await ask({
      title: t("proposals.replaceTitle"),
      text: [open && t("proposals.replaceOpen", { count: open }), unsaved && t("proposals.replaceLog")].filter(Boolean).join(" "),
      choices: [
        { value: "", label: t("common.cancel") },
        { value: "replace", label: t("proposals.replace") },
      ],
    });
    return choice === "replace";
  }

  /** @param {File} file */
  async function load(file) {
    let json;
    try {
      json = JSON.parse(await file.text());
    } catch {
      report("error", t("proposals.notJson", { file: file.name }));
      return;
    }
    // An acceptance still under way belongs to the proposals shown so far.
    await deciding?.done;
    try {
      const read = readProposals(json, editor.docText(), { documentId: documentId(), actions: actions(), values, passage });
      // The text may change while the question is open, so the file is read for the text that stands then.
      const text = editor.docText();
      if (!(await mayReplace())) return;
      if (editor.docText() !== text) {
        await load(file);
        return;
      }
      close();
      editor.dispatch({ effects: setProposals.of(read.placed) });
      loaded = { file: file.name, producer: read.producer, document: documentId() };
      log = [];
      unsaved = false;
      known = new Set(read.placed.map((p) => p.id));
      $("proposals-log").hidden = true;
      const notes = [t("proposals.loaded", { count: read.placed.length })];
      const some = (/** @type {{ text: string }[]} */ left) => ({ count: left.length, text: excerpt(left[0].text) });
      if (read.stale.length) notes.push(t("proposals.stale", some(read.stale)));
      if (read.marked.length) notes.push(t("proposals.marked", some(read.marked)));
      if (read.overlapping.length) notes.push(t("proposals.overlapping", some(read.overlapping)));
      if (read.refused.length) notes.push(t("proposals.refused", { count: read.refused.length, id: read.refused[0].id, reason: read.refused[0].why }));
      report(read.placed.length ? "ok" : "error", t("proposals.loadedNote", { notes: notes.join(", ") }));
      onDecided();
    } catch (err) {
      report("error", err instanceof Error ? err.message : String(err));
    }
  }

  /** @param {Proposal} p @param {boolean} withFocus */
  async function open(p, withFocus) {
    const asked = ++generation;
    coming = true;
    let facts;
    try {
      facts = await describe(p);
    } finally {
      if (asked === generation) coming = false;
    }
    if (asked !== generation) return;
    shown = p;
    $("proposal-card-label").textContent = loaded.producer ? t("proposal.uncheckedBy", { producer: loaded.producer }) : t("proposal.unchecked");
    $("proposal-card-title").textContent = facts.title;
    $("proposal-card-detail").textContent = facts.detail;
    $("proposal-card-detail").toggleAttribute("data-unlinked", facts.unlinked);
    const list = $("proposal-card-basis");
    list.replaceChildren(
      ...p.basis.map((b) => {
        const li = document.createElement("li");
        const words = [b.label, b.id].filter(Boolean).join(", ");
        const kind = b.kind ? `${b.kind}: ` : "";
        // The basis comes from the producer's file, so a link is offered only
        // for a web address and its text is never read as markup.
        if (typeof b.source === "string" && /^https?:\/\//.test(b.source)) {
          const a = document.createElement("a");
          a.href = b.source;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          a.textContent = words || b.source;
          li.append(kind, a);
        } else li.textContent = words ? kind + words : String(b.kind ?? "");
        return li;
      }),
    );
    list.hidden = !p.basis.length;
    $("proposal-card-doubt").textContent = p.doubt ? t("proposal.doubt", { doubt: p.doubt }) : "";
    $("proposal-card-doubt").hidden = !p.doubt;
    // The dialog of the action wraps a passage and cannot make a paragraph a part.
    $("proposal-change").hidden = !!p.part;
    card.hidden = false;
    const at = editor.coordsAt(p.from);
    if (!at) {
      card.hidden = true;
      return;
    }
    placeAt(card, at, 300, 8);
    if (withFocus) $("proposal-accept").focus();
  }

  function close(refocus = false) {
    generation++;
    coming = false;
    shown = null;
    card.hidden = true;
    if (refocus) editor.focus();
  }

  /** The shown proposal as it stands now, or null when an edit withdrew it meanwhile or the next card is on its way. */
  function current() {
    if (coming) return null;
    const p = shown && byId(shown.id);
    if (!p) {
      close(true);
      report("", t("proposal.gone"));
    }
    return p;
  }

  /**
   * The shown proposal once a decision may be taken, or null. An acceptance
   * taken back with Escape still waits for the schema, so a new decision waits
   * for its end instead of being lost.
   */
  async function decidable() {
    if (deciding && !deciding.wanted && shown) {
      const asked = shown.id;
      report("", t("placement.checking", { element: shown.element }));
      await deciding.done;
      report("", "");
      if (shown?.id !== asked) return null;
    }
    return deciding ? null : current();
  }

  /** The proposal the walk comes to once `p` is decided, asked for before the decision. @param {Proposal} p */
  function following(p) {
    const order = walkOrder(pending(), pending());
    const at = order.findIndex((x) => x.id === p.id);
    const ids = [...order.slice(at + 1), ...order.slice(0, at)].map((x) => x.id);
    return () => ids.map(byId).find((x) => x !== null) ?? null;
  }

  /** Goes on to a proposal. The card and its focus stay until the next one shows, so a key pressed early never reaches the text. @param {Proposal | null} p */
  function goOn(p) {
    if (!p) close(true);
    next(p);
    if (p) $("proposal-accept").focus();
  }

  $("proposal-accept").addEventListener("click", async () => {
    const p = await decidable();
    if (!p) return;
    const from = loaded;
    const after = following(p);
    let finish = () => {};
    const run = (deciding = { id: p.id, wanted: true, done: new Promise((resolve) => (finish = () => resolve(undefined))) });
    let answer;
    try {
      answer = await accept(p, () => run.wanted);
    } catch (err) {
      answer = { why: t("proposal.notTaken", { reason: err instanceof Error ? err.message : String(err) }), moved: false };
    } finally {
      deciding = null;
      finish();
    }
    // Another document took the place of this one while the schema was asked.
    if (loaded !== from) return;
    if (answer.withdrawn) {
      if (!byId(p.id)) sync();
      return;
    }
    if (answer.why) {
      report("error", answer.why);
      if (!byId(p.id)) sync();
      return;
    }
    record(p.id, "accepted");
    onDecided();
    // Who went on elsewhere while the schema was asked stays there.
    if (!answer.moved) goOn(after());
    else if (!coming && shown?.id === p.id) close();
  });
  const reject = async () => {
    const p = await decidable();
    if (!p) return;
    const after = following(p);
    known.delete(p.id);
    editor.dispatch({ effects: dropProposal.of(p.id) });
    record(p.id, "rejected");
    onDecided();
    goOn(after());
  };
  $("proposal-reject").addEventListener("click", reject);
  $("proposal-change").addEventListener("click", async () => {
    const p = await decidable();
    if (!p) return;
    close();
    // What the dialog writes is the person's own annotation; the edit then
    // withdraws the proposal and the log records it as edited.
    change(p);
  });
  card.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      // As in the action menu, Escape takes back what still waits for the schema.
      if (deciding && shown?.id === deciding.id) deciding.wanted = false;
      close(true);
    } else if (e.key === "Delete") {
      e.preventDefault();
      reject();
    }
  });

  editor.view.contentDOM.addEventListener("click", (/** @type {MouseEvent} */ e) => {
    const el = /** @type {HTMLElement} */ (e.target).closest?.("[data-proposal]");
    const p = el && byId(el.getAttribute("data-proposal") ?? "");
    if (p) open(p, false);
  });

  $("proposals-button").addEventListener("click", () => $("proposals-file").click());
  $("proposals-file").addEventListener("change", () => {
    const input = /** @type {HTMLInputElement} */ ($("proposals-file"));
    const file = input.files?.[0];
    input.value = "";
    if (file) load(file);
  });
  $("proposals-file").addEventListener("cancel", () => {
    report("", t("proposals.pickerCancelled"));
  });
  $("proposals-log").addEventListener("click", () => {
    const text = `${JSON.stringify({ document: loaded.document, proposals: loaded.file, producer: loaded.producer, decisions: log }, null, 2)}\n`;
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = t("proposals.logName", { name: loaded.document || t("proposals.logUnnamed") });
    a.click();
    unsaved = false;
    // Revoked later, since some browsers read the URL after the click returns.
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  });

  /** Notes proposals an edit withdrew; called after each change of the text. The one an acceptance is writing is logged by that acceptance. */
  function sync() {
    const now = new Set(pending().map((p) => p.id));
    for (const id of known) if (!now.has(id) && id !== deciding?.id) record(id, "edited");
    // The one being decided stays known, so an edit that withdrew it is logged once the acceptance has failed.
    known = deciding && known.has(deciding.id) ? now.add(deciding.id) : now;
    if (shown && !now.has(shown.id) && shown.id !== deciding?.id) close(card.contains(document.activeElement));
  }

  return {
    open,
    close,
    pending,
    sync,
    /** Forgets the proposals of a document that is no longer open. */
    reset() {
      close();
      loaded = { file: "", producer: "", document: "" };
      log = [];
      unsaved = false;
      known = new Set();
      $("proposals-log").hidden = true;
    },
  };
}
