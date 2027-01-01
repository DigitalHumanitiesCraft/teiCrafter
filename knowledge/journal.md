---
title: teiCrafter Decision Journal
project:
  name: teiCrafter
  repository: https://github.com/DigitalHumanitiesCraft/teiCrafter
method:
  name: Promptotyping
  url: https://lisa.gerda-henkel-stiftung.de/digitale_geschichte_pollin
template:
  name: Vorlage Journal
  version: 0.1
  url: https://dhcraft.org/Promptotyping/promptotyping-document/journal
status: active
created: 2026-02-05
updated: 2027-01-01
language: en
topics: ["[[Decision Log]]", "[[Promptotyping]]"]
related: [project, specification, architecture, data, design, testing, derivation, plan]
---

# teiCrafter Decision Journal

The entries record the triggers, decisions and reasons that explain teiCrafter's development, in reverse chronological order. Integrated, Corrected and Rejected identify substantive transitions, Built identifies abilities added to the core, Decided identifies a direction set without a received delta, and Compacted identifies maintenance of their provenance.

## Open

- The hand-in stays unconnected until these findings of an independent reading (2026-12-22, agent) are corrected, each with a test that fails first:
  - GitLab answers an unknown commit with an empty list according to its source, while `gitlab.js` and the stand-in in `test/unit/git-servers.mjs` expect 404. An overwritten state is then taken for sound and work is lost without a message. An empty answer to `back` can never be right, since it includes its starting commit, so it has to count as a failure.
  - After a lost answer, a new word that received another identifier can leave its author at a stop without a choice when somebody else changed that word meanwhile (`handin.js`, `combine(then, mine, from)`).
  - After the history of the branch was rewritten, hand-ins are blocked or ask for one decision per old commit, also when no draft was open.
  - Two additions beside each other can be swallowed by one replacement of the other person in text without word identifiers (`merge.js`, the comparison of places next to each other).
  - A repair can take back the whole hand-in of a person and tells nobody. Its commit message names the person who triggered it, and a stop from a repair does not say that it is one.
  - Somebody without changes of their own cannot let a damaged state go, although the message sends people to exactly that person.
  - Several planted faults survive the tests, first of all `pathsOf` without the further files of a person.
- Modules for several persons (`merge.js`, `handin.js` and the three stores). The faults two independent readings showed are fixed as far as the entries below say. These points remain.
  - A paragraph both persons moved to the same place stops as damaged. Nothing is lost, but nobody can decide it in the editor. A test marked as to do in `test/unit/merge.test.mjs` shows it.
  - A word moved and changed in one draft gets a new identifier, because it looks like a new word under the identifier of a removed one. Its letters stay. An open note on it is reported as without a place and keeps the old identifier.
  - The interface has to offer the decision that lets an overwritten state go ([working together](architecture.md#working-together)). The present message only names the commit.
  - The stores for GitLab and GitHub have not been tried on a real server, which also concerns reading the history. For going back from a commit the documentation leaves two points open ([data](data.md#documentation-of-the-servers)).
  - A computer that falls asleep in the moment a file of the folder store is replaced can put an older text into the working file. The history keeps both states ([working together](architecture.md#working-together)).
  - `gitlab.js` sends the commit it expects only when the server names it in `x-gitlab-last-commit-id`. Without that header a file goes out uncompared and without a message.
- Received 2026-12-22. Source: the modules for several persons. Target: [fixed decisions](project.md#fixed-decisions). Context: the operator has not yet confirmed that a draft with document text may stand in the storage of the browser and the access to a server in the session storage. The interface uses neither before that.
- Received 2026-12-21. Source: local review of the public example. Target: [layout](design.md). Context: the poem has no page images. The empty viewer takes half the desktop workspace and offers a manual image address. Review whether to start collapsed while keeping that action available. A document with page images needs a separate check.
- Received 2026-12-21. Source: a local edition trial. Target: [view and selection behaviour](specification.md). Context: check image alignment across resize and a return to the same occurrence with a combined register and companion facsimile. Scrolling away from the caret must remain possible.
- Received 2026-12-21. Source: the same trial and operator review. Target: [diagnostics and preferences](design.md). Context: the list of findings is cut after a fixed number in the order it receives them, so keep origin (well-formedness, schema, edition rules) and severity visible before the cut, and give findings in companions a jump. Personal display choices must leave shared action definitions and validation unchanged. Review the split with another edition before adding a setting. Settled since: findings the document brought with it are folded apart with their number, the total is shown, and faults known at opening are read from the opened text (TC-SAV-04).
- Where the browser refuses to write into the file, the save says that the text is kept and offers no other place and no download. No text is lost, but the person has no way out while the refusal lasts (`save.notAllowed` in `files.js`, seen in a trial of the published version on 2026-12-23 and read in this state). An offer to save elsewhere belongs into that message.

## Entries

Entries up to 2026-12-21 are condensed into phase summaries. Those of 2026-12-22 stand in full except the one on pattern checks, because they hold the reasons, rejected alternatives and measurements of the abilities added that day. The full texts of the entries of 2026-12-17 to 2026-12-21, except three corrections of 2026-12-21 that stand here only in condensed form, are in this file at commit `2a7bdc0`. Full texts of entries up to 2026-12-15 stand in the [journal archive](https://github.com/DigitalHumanitiesCraft/teiCrafter/blob/73332944b5f3c9667bf0bb8184d2cc16572ac273/knowledge/journal-archive.md) at commit `7333294`.

### 2027-01-01 | Built | A delayed image after a change of document

The manifest address could belong to the open letter while the viewer still showed the previous one. The [browser test](testing.md) therefore checks the visible image after a late response. It failed when a test fault put the earlier image back on screen. The editor passed without a change.

### 2026-12-28 | Corrected | From a plain text to a letter with proposals

The operator wants to show how a plain text becomes an edited letter, first by proposals of an agent and then by hand. Agents walked this way in the browser as an editor and as a new project that followed the [guide](../guide.md) alone. They found that the way broke at the proposals, so it was corrected before anything was filmed.

A proposal for a salutation put the element inside the paragraph, which TEI All does not allow, and the acceptance was written without a check. Two answers were possible: refuse such proposals, or let them use the parts the menu already writes (TC-EDT-12). The second was built, because the structure of a letter is what an agent recognises most reliably and a person marks most tediously. The schema decides the order. An opener may not follow a paragraph, so the salutation is refused as long as the date line above it is still one. Parts at the start of a text are therefore led through from the front and those at its end from the back.

The search for a passage started at the first character of the file and found names in the header. It now starts at the body, which changes the meaning of `occurrence` ([data](data.md#proposal-file)). A context that fits none of several places leaves the proposal out, because a mark at the wrong place is harder to notice than a missing one.

Two readers with a fresh context examined the first version. Four faults they reproduced would have harmed a text or stopped a person: an acceptance went on at old positions after an edit during the check of the schema, a name was written without that check, F8 returned to the same undecided part, and a passage over a line end lost to an equal one elsewhere. A postscript could not be proposed, which would have left the closing of many letters to the hand. Each correction has a test. A document with a prefix for the TEI namespace still places no proposals.

The guide had not mentioned proposals. It now has a step for them, and `tools/check-proposals.mjs` lets the agent find its own mistakes before a person loads the file.

The same walk showed gestures that did something else than the person pointed at. The action of a sign wrapped its content and left the sign, a triple click took the start of the next paragraph along, a click in a part of a letter opened a menu, and the buttons of a dialog lay outside a low window. The form of a new document gave no way to a text file. They were corrected in the shared functions of the menu and the views ([specification](specification.md#tc-edt-02-registry-driven-actions)).

A third reader with a fresh context examined the acceptance and the walk again and reproduced further faults. A key pressed while the next card waited for its register reached the text and deleted the passage. A mark across two crossing signs cut one of them. A part without a named parent was offered for the wrong end of the letter where the schema gave no answer. A name that is the whole signature withdrew the signature. They are corrected, each with a test that fails on the code before. One consequence stays open ([design](design.md#open-design-items)): a word marked as a name without its „[?]“ leaves the sign behind, where nothing counts it.

The operator looked at the way on screen before the film and asked for fewer words and clearer lists ([feedback](design.md#operator-feedback)). For the menu two answers were possible, the row with the suggestion in front or fixed places in named columns. The columns were built as a draft, which the operator accepted the same day, because a suggestion that moves the entries makes a person read the menu each time.

Recording the film found one more fault. F8 pressed at once after a click in the text opened the action menu under the card of the proposal, because the timer that follows a released pointer ran after the key. The acceptance then took the open menu for a person who had moved on and ended the walk. A key now cancels that timer.

The operator saw in the film that every proposal looked the same, because violet said only that a mark was proposed. The colour now belongs to the kind, and the frame, the wavy line and the plain line say how far a mark has come. Unlinked names were orange before, like doubtful readings, so accepting a place took its colour away. Orange is left to the open places of the transcription. The word AI left the interface, since the operator found that it defines nothing.

A reader with a fresh context examined the menu, the lists and the colours. The new lists had shortened every date in a line, also in identifiers and file names, so two entries could look alike. The key for a similarly spelled entry was lost when the search drew its hits. A registry with many actions ran out of the menu, the arrow keys jumped between columns, and an acceptance right after one taken back was ignored without a word. They are corrected, each with a test. An outdated result is shown by the icon and its border alone, which follows the operator's wish for a button without words.

### 2026-12-27 | Corrected | A browser case that read the list of comments too early

The case for notes without a wanted text (TC-EDT-19) failed on the Linux runner, because it counted the rows of the list as soon as the card stood. F8 opens the form from the document itself, also before the comments are read. When the reading answers later, the card is drawn at once, while the rows follow when the browser reports them in view. Holding back both answers in the browser reproduced the failure. The case now waits for the rows, and the editor is unchanged.

### 2026-12-25 | Corrected | Bars that broke with a wide system font

The browser cases failed on the Linux runner and passed on Windows, because the system font there is wider than Segoe UI. A person with such a font sees the same faults, so the interface was corrected and the cases kept their limits. The bars took less room below pane widths given in `rem`, which do not follow the font. They now count in `ch`, converted so that nothing moves with Segoe UI. With the menu of the files this was not enough at 1280 px, and there the labels stand closer, under a condition only a wide font meets. Cutting a label or hiding the arrow of a menu was rejected, because both take away what the button says. In the image bar the position of the page goes earlier with a wide font, in the order already set for narrow panes.

The choices above the list of comments were too low, not too wide: the browser takes the height of a select from the font, and the core had set none. The affected cases now also run with a wide font on every machine ([testing](testing.md#room-of-the-controls)).

### 2026-12-25 | Compacted | Specification tightened

The operator's session ordered that the [specification](specification.md) state each requirement once and briefly. An agent split long clauses into single conditions, grouped the word model (TC-EDT-18) by activity, named the slot at each requirement it switches, and split the long rows of the known deviations, now in the order of the requirements. Passages maintained elsewhere became links, among them the options of libxml2 and the list of scripted edits. No requirement was meant to change. A reader with a fresh context compared both versions and found places where a condition had lost its scope, which were corrected.

Dated history left the specification. Its origin and reasons stood in these words, which this entry keeps. The full former text is `knowledge/specification.md` at commit `e6040ed`.

> These requirements originate from operator decisions and LLM-agent reviews of the three edition editors. Requirements added or extended for the Wenzelsbibel (`TC-EDT-03`, `TC-EDT-14` to `TC-EDT-19`, `TC-SAV-08`, `TC-SAV-09`, `TC-VAL-02`, `TC-VAL-03`, `TC-VAL-07`, `TC-FAC-03`, `TC-FAC-04`, `TC-REG-03`, `TC-REG-04`) stem from an LLM-agent comparison of its editor with the core. Those built on 2026-12-22 (`TC-EDT-20` to `TC-EDT-25`, `TC-REG-05` to `TC-REG-07`, `TC-FAC-05`, `TC-FAC-06`, `TC-VAL-08` and `TC-COL-01` to `TC-COL-05`) answer needs that LLM agents derived from audits, trials and documents of editions ([journal](journal.md#entries)).

> Because Chrome disabled native XSLT in stable on 2026-11-17 (and it only supported XSLT 1.0), the `projectRules` slot evaluates Schematron directly via libxml2's XPath 1.0 engine in the validation worker without compilation.

> On 2026-12-16, the operator directed that the mandatory check retain only the [three proofs](project.md#completion-of-version-10) and save fidelity.

> The SZD edition translated the pseudonymous editor's role in `respStmt/resp` in commit `a15088f`.

### 2026-12-25 | Integrated | Epics and user stories in the specification

The operator ordered that the specification of every project holds epics and user stories. The [stories of the core](specification.md#epics-and-user-stories) name the scholarly need behind the requirements, which had been derived from decisions, audits and comparisons of editors. All of them are proposals of an agent, because no edition team has worked with the editor.

The former application had moved its user stories into its specification on 2026-06-12 as acceptance scenarios. In the last version read they were technical conditions without a person or a benefit, and they left with the documents of that application. Their conditions on unchanged bytes, review and work across structures live on in requirements of the core, so the scenarios were not restored. Two of their subjects, the inventory of the whole header and stand-off groups for separated passages, were given up with the application ([decision record](variant-common-core.md#what-is-lost)) and got no story, because none of the edition documents read for the stories names the need.

Checking the stories against code and tests showed two gaps that no known deviation names. A comment cannot be written with the page image in view (US-08), and no test edition shows how to record a name whose bearer was searched without a result (US-06).

### 2026-12-23 | Corrected | The question at a first save proposed the file it warned of

A reading of the corrected first save found that the dialog could propose the very file the question warned of. Whoever had already saved a second version under the proposed name was offered that name again. The browser now keeps the names of all files saved from a text, and the proposal passes over them. The same reading found questions without a reason. A version of the site that had taken in the saved state was called older once more changes followed, and a template given twice was said to have been saved already. The kept checksum is now dropped as soon as the site shows the saved state, and a given file counts as an old copy only where it was saved under its own name.

Rejected was giving up the entry for given files altogether. An old copy from the downloads folder that replaces the edited file of the same name is the case it exists for, and with the name as a condition the template asks nothing. An old copy under another name is therefore not recognised.

The question for a data file told the person to give another name, although the edition reads such a file under one name only. It now asks for another folder. A refused write said that the chosen file had been emptied, which is wrong for a file that did not exist. The editor cannot tell the two apart, so the sentence is conditional. Without browser storage a given file was said to come back older with a reload, which shows the start page.

The test of the drafts started a new browser on the profile of a crashed one while its processes could still hold files. It now waits for their end. That this caused the failures seen under load is presumed.

Evidence: `test/browser/first-save.test.mjs` and `test/browser/attached.test.mjs`, each new case seen failing without the correction.

### 2026-12-23 | Corrected | A missing register file looked like a search without a hit

A reader who followed the guide of an edition searched an entry while the register file was missing and read that there was no hit, although the text already linked the name. The link dialog and the panel now name the file. The panel still lists the references of the document. In the same trial the reference to a long comment squeezed the word, its reading and the proposal to a few pixels, because all parts of the line shrank alike. The references to the mark and the comment now take only the room the others leave. A first form let them shrink a thousand times as fast. The word then still lost a part of a pixel, which the browser answers with an ellipsis, and the rounded widths of the test hid it. Rejected was a fixed smallest width for the word, because a short word would then leave a gap.

Evidence: `test/browser/register.test.mjs` and `test/browser/word-proposal.test.mjs`, each seen failing without the correction.

### 2026-12-23 | Corrected | A first save could replace a newer file, and what a program needs to keep every draft

A document without a place on the disk compared nothing at its first save. Whoever dropped a file, pulled a newer copy of it meanwhile and chose that file in the dialog replaced the newer text without a question. The browser asks only whether a file of that name shall be replaced, which says nothing about its content. A first correction compared the chosen file after the dialog. It passed its tests and would have done nothing in a browser, because `showSaveFilePicker` empties the chosen file before it returns the handle, which the stub of the tests did not do. The question now comes before the dialog and looks at the source of the text. A file given without a handle can no longer be read once it has changed on the disk, and a document of the site is fetched again. The stub now empties the file as a browser does. A further reading found the question missing for the image descriptions of the site, which the editor holds as a file of its own making, and for a site that took longer than three seconds. Both ask now. A trial of the published version showed one more way. After a first save the address still named the document of the site, a reload brought its old text back without a word, and the next save replaced the saved file. The browser now remembers the name and a checksum of what it saved, so the editor says that the site is behind and asks. An independent reading found three ways left. A second window read the note only when it opened, an old copy given again had no address to be known by, and the save as new file after a conflict proposed the name of the changed file. The note is now read again at the save, a given file is known by a checksum of its content, and the proposed name is another one.

A program that keeps drafts met six places where the core gave it too little. It learned the state of a file from its last look and not from the bytes that were opened. What was typed while a document was read reached no draft. A change of a register entry altered the files of drafts it knew nothing of. A note that became a comment stayed open after a restart. A second click on leaving a note open stored it twice. Saving a document of its folder under a new name gave the browser an object it did not know. The slot now hands over the files as read, asks again where the person worked on, announces a change of the register and takes the notes that became comments.

Readers with a fresh context then found the fault of that first correction and five more places. A field of an image description still being typed in stood in no draft. A changed note could be stored twice after a second click. A dropped file replaced what was typed while it was read, in the text or in a comment. A document saved as a new file of the same name still counted as the one of the folder. Each has a test that fails without its correction.

Evidence: `test/browser/first-save.test.mjs` and `test/browser/folder-program.test.mjs`.

### 2026-12-23 | Built | A folder given by the program around the editor

An edition starts the editor from a program on the own computer that already knows where the documents lie. Its users should not choose a folder, and unfinished work should survive a crash. The slot `folder.open` takes the folder from a function and hands that function what only the interface knows (`folderwork.js`). Rejected were a second save path in the program, because comparison, order and read-back would exist twice, and a draft kept by the core, because where document text may lie differs from edition to edition.

A comment being written stood in no state of the editor, so no program could have kept it. The field now hands it over and takes it back at its words. Where the words are gone it says so and the program keeps the text.

A stopped program looked to the save like a deleted file, and the question offered to overwrite it. An error that names the place as unreachable now stops the save.

A reader with a fresh context looked for ways on which work is lost, and the trial of a program that keeps drafts found one more. A note left open closed its form before the folder held it, so a write that failed left the text in memory alone. The form now waits for the write. The attached file was read twice when the program and its sheet asked for it at the same moment, and the later reading replaced the draft the program had just set back. Readings now follow each other, and a file with work that came in meanwhile is not replaced.

### 2026-12-23 | Built | Outlines only for the place in the text

On a richly illuminated page the outlines of all regions covered the picture that people wanted to see. `facsimileZones.placeOnly` shows the outline of the line in the text and of a chosen region, and another one under the pointer. All outlines stay one choice away in the image menu, because looking for an undescribed region needs them. The slot sets only the first view, so an edition without it looks as before.

### 2026-12-22 | Corrected | What was kept over an edit although it no longer held

A reader with a fresh context examined the changes that spare a keystroke the reading of the document. Two of the kept answers were wrong. An empty comment, given while the text could not be read, was remembered as the comment of the word, and a finding kept the line of its entry in its wording. The first is no longer remembered. The second keeps the place of the entry and is worded for its present line. Reading the document again at each line break was rejected, because the place already follows every edit.

The copy of the document in the worker of the comments had no test of its course, since the steps stood in the field that draws the list. They moved to `docsync.js`, and the cross-file findings to `crossfiles.js`, so that both can be driven without a page. A first reading that failed is now repeated on the opened text, because reading the edited one would hide the changes a review waits for.

The attached file chosen with another file was always set aside. It is the document again where the others are only files it names itself or the side file. Which of the two copies of an attached file stays is now decided where the document opens, so the reason stands in its notice and not in a sheet that may be closed. A test showed that the file was also taken when a running save had refused the document.

A second reading of this correction found that it had brought a fault of its own. The copy in the worker was emptied at the first reading of a new document and no longer at its opening, so unsent edits of the document before were joined with those of the new one, and each letter ended in an error message. It is emptied at the opening again.

### 2026-12-22 | Compacted | Knowledge base compared with the code

The documents had kept statements the code had overtaken. An agent compared them with the code in the kind "against the project" and corrected them in place. Among the corrections are the slot `readingVersion` missing from the edition contract, functions of `createKey` that do not exist, the claim that browser storage holds only preferences and the code, the list `passages` of the work file that no document described, and known deviations that later work had closed. The rules for stand-ins and for waiting in browser checks entered [testing](testing.md#stand-ins-for-a-server).

A second agent with a fresh context read the result and found statements that were incomplete or went too far. They were checked at the source and corrected, among them the list of what the browser stores, the origin of the requirements of 2026-12-22 and the reason why handing in is not connected.

Nothing was grounded against outside sources, and no browser suite was run for it.

### 2026-12-22 | Corrected | Lines of findings behind line 65,535

In a long book a click on a finding of the project rules led to a wrong place, because libxml2 has 16 bits for the line of a node. Reproduction showed the same for the schema, partly hidden, since its messages take the line of a neighbouring text node and are right where the faulty element holds text. Well-formedness was not affected, because the parser counts its lines itself.

The parse option for large line numbers was already set and helps text nodes only. The neighbours libxml2 reads were rejected as a source, because an empty element then gets the line of the element after it. The order of the markup gives the place exactly, and a comparison of the kind of each node guards it. The scanner of the editor was not used for this pass, since it reads every name and value and took longer on a document of the size in question.

### 2026-12-22 | Built | Early verdict of the check and four keys for a handbook

An edition with very large documents missed its limit for the switch to the text view right after a keystroke. A profile showed that the switch waited for the whole answer of the check worker, most of which was the reading of the references, their transfer and the list drawn from them. The switch needs only the verdict on well-formedness, so the worker sends that first. In documents with open spots the text view was also built anew after each edit. It now follows an edit that lies away from the spots. A second worker for the references was rejected, because it would hold a further copy of the text.

An edition may also ask for one sign in each mark, for causes outside a list, for anchors outside certain elements and for a second language that may follow later. `holds`, `open`, `outside` and `wanted` state these as general keys. An entry without a wanted text is an open place and no error, since it can be saved. The document list does not count such entries, because it reads the texts without their companions.

### 2026-12-22 | Corrected | Known faults of an audit

An audit of the editor against the needs of an edition with several files listed faults a person met without a word from the editor. Each was reproduced by a failing test before its correction, and those already gone kept the test that proves it.

Faults between the files had been counted as places of open work, so a document that came with one could never be accepted. They are now counted apart. A fault present when the files were opened is named in a question before the acceptance and recorded in its note, and a fault that came since then still withholds it. Letting the known ones pass without the question was rejected, because an acceptance would then hide them.

A deletion of a word that a passage of another file refers to goes through with a note, because the person may be about to correct both files. A join is refused in that case, since it would drop the identifier while the word remains.

White space parts the references of an attribute in TEI. Whether a register holds identifiers with spaces is therefore said by the edition in `registers.*.spacedIds`, and guessing it from the entries was rejected because one entry would change how every attribute is read.

A merged text can still count as accepted although one copy was edited without acceptance. The acceptance records no checksum, so the case is described by a pending test and left to the check record under construction.

A review of these corrections showed that known and new faults were told apart by the moment a check answered and by the wording of a whole finding. Damaged files, early typing, a new file name or a repair of one of two targets therefore changed the verdict. One module now reads what was there from the opened texts and knows each missing target by itself. For files that open damaged the first readable state counts, because nobody can tell the origin of a fault behind the damage, and the message says so. Withholding the acceptance there was rejected, since the person could not clear old faults they did not cause.

The review also found that the next check wiped the notes on words. They now stand until the person edits elsewhere or closes them.

### 2026-12-22 | Corrected | An overwritten hand-in is repaired whoever comes next

A second independent reading showed that the repair of an overwritten commit depended on who came next. Who had fetched the state after it never looked at it, and who worked on other files repaired only those and marked the whole commit as repaired. In both cases later hand-ins reported success while work was missing.

Every hand-in now names its files and looks back to the newest hand-in that is known to be sound. A repair limited to some files, with a record of which, was rejected because the rest would wait for a person with the right document. Since the search no longer ends at the fetched state, a damage nobody can repair would block everybody for good, so a person can let it go by a decision.

The merge now counts what both moved or added at one place once where one of them also removed its neighbour. Two different changes of the passage of a note stop, also where each side changed another end, because the ends together could run backwards. Text typed during a hand-in no longer takes over the identifier the hand-in gave to something else. A planted fault in each of the safeguards the reading named showed which of them no test protected. They have tests now, and one check of the folder store was removed because the following step makes the same check.

### 2026-12-22 | Corrected | Whether a hand-in arrived is read from the history

An independent reading showed by script where the modules for several persons lost work or reported a success that was none. Most faults got a test that was seen to fail before. For the bounded number of attempts, for the broken connection at GitHub and for the draft in the browser no failure on the old code was seen.

Most of them came from one assumption, that the answer of the server says what happened. A broken connection leaves that open, and comparing texts cannot tell an own change that arrived and was corrected since from one that never arrived. Every commit therefore names its draft and the commit it was made for. Keeping such a record in the browser was rejected, because the next person has to see the damage as well.

The merge now stops where both persons put something different at one place. This asks more often, and nothing in the texts says which comes first or whether both are meant.

### 2026-12-22 | Built | Modules for several persons on one document

An edition team needs to work on one document at the same time without a server of its own. The core gained the merge, the work file, three stores, the draft and handing in as modules without a connection to the interface (TC-COL-01 to TC-COL-05).

A section another person has taken over first stopped a hand-in. It now gives a notice, because nothing is locked and changes of different words do not harm each other. A decision for one version first counted for the place alone, and the simulation showed that it could override a version nobody had seen, so it now names both versions. The rule that browser storage holds no document text was changed for the draft ([trust boundaries](architecture.md#trust-boundaries)).

The documentation of GitLab does not say what happens when a file changed since it was read. The source shows a refusal, but silence for an unknown commit, so the store reads the branch again before it answers.

### 2026-12-22 | Built | Descriptions of image regions beside the text

An edition holds the descriptions of its page images in one TEI file for all its documents, whose entries point into the facsimiles and the texts. No document includes that file, so the companions did not fit.

The slot `attached` opens it beside whichever document is open. Its text lies in the editor state, because an undo has to follow the order of the work across text and description. Its record on the disk lies with the data files, because it outlives the document. A save therefore writes it alone where only it changed, instead of adding a working state to a text nobody edited. A second editor page for the descriptions was rejected, since linking needs the words and the image at once.

An independent review before the hand-over found edits that could be lost after a save under another name, a folder opened later that was ignored, and an undo that reached into a replaced text. Each was reproduced or read in the code, corrected and, where it concerns a write, covered by a test.

The fields, their lists and the template of an entry belong to the edition. An element with markup inside is shown and not edited, because a plain text field would drop the markup.

The sheet first took a column of its own beside both panes. With the bars of one row this squeezed the text, whose bar broke into two rows. It now shares the pane of the image. Offering it as a further content of that pane was rejected, since it would hide the image in which a region is chosen. Opening the file as a document while its copy beside the text holds unsaved work is refused, because either copy would overwrite the other. Bringing the two together was rejected as more than the rare case is worth.

### 2026-12-22 | Built | Signs, new texts, exchanged words and numerals

Editors of a word-level edition could not enter signs no key has, nor a punctuation mark that stands in an element of its own. The examined corpus showed that the sign and its place decide the form in nearly every case, and that few signs have several. Typing therefore writes the form where one is marked as typed, and asks otherwise. A second key for supplied signs was rejected because it adds a step to the most frequent edit, and writing every typed sign as supplied because it would turn signs of the source into those of the editors without a word.

An independent review reported deletions that took more than the sign: attributes of a person, the space between two words, and the wrong half of nested exchanges. Each was reproduced by a test. A deletion now needs every element of the form with exactly its attributes, and an exchange is recognised by the words it repeats. A second sign set at the edge of a first one used to enter its elements where no word model parted them, and now always stands outside them.

Line breaks written in the text view had no identifier, and a consumer that looks them up by one can lose text there. The new key `words.newBreakId` is separate from `words.newId`, because an edition may number words within a line and line breaks through the whole document.

The button of the palette stands at the end of the line about the word, because a person types there and the bar has no room for one more control with the menu of files at 1280 pixels. A row in the menu View was rejected, since it would put two presses before every sign.

The kind of a text region needed no new slot, because an entry of the action registry with an attribute list already sets and changes it (TC-EDT-13).

### 2026-12-22 | Built | Comments beside the text, with open notes

Editors write comments while they read, look up words and return days later. The dialog covered the text, demanded a finished comment and showed only what lay at the caret.

The field in the right pane replaces it (TC-EDT-25). An unfinished comment is kept in the work file beside the document, because an empty entry with anchors would have to pass every check and could be published. On disk a note stays open until the document with its comment was saved. The other order would lose the comment when a window closes between the two files. Where two people changed the same note, both versions are kept, since a program cannot tell which of two sentences is meant.

The words a comment was written for are recorded in the work file, as the entry itself has no place for them. The list is read in a worker of its own, because reading it in a large book takes long enough to be felt while typing. A dialog kept for narrow windows was rejected in favour of the same field below the text.

A fresh reader of the change found sequences in which a rewritten note was settled or overwritten once the window had read the file in between. A finished note therefore carries the version it was made from, and only that version is settled.

Evidence: the suites named under TC-EDT-25, and a trial on books outside this repository, in which a note left open, finished after reopening and saved gave the same bytes as a comment written directly, apart from the random part of the identifiers.

### 2026-12-22 | Built | One row of controls per pane

The bars had grown by one control per ability, and on a laptop they took so much height that few lines of a manuscript stayed in view. An edition could change this only with a script of its own. Test persons lost their place when the list of old findings unfolded after an edit, and hit entries of an action menu that had outlived its selection.

The core now sorts the controls itself. What is pressed while reading and correcting stays in the bars, and everything else stands in a menu of the bar it belongs to. Naming the word at the caret moved from the toolbar to a line below the text, near the eye. Two settings cover what an edition needed a script for, `textView.first` and `readingVersion`.

A sidebar for the tools was rejected because it takes width from both text and image, and a bar that hides itself because controls would change their place while a person reaches for them. The changes became a menu instead of a dialog because looking at them interrupts nothing.

### 2026-12-22 | Built | Search and register changes across a folder

A search ended at the open document, and a register entry with a wrong identifier could be corrected only by hand in every document. Both now work on all documents of an opened folder (TC-EDT-21, TC-REG-07).

The search reads the documents in a worker of its own and compares each distinct spelling once, which made an index on disk or a library unnecessary. The changes of an entry stand behind the list of its places, so nobody changes an entry without having seen what it concerns.

A change of many files has no undo that would hold, because each document has its own history. It is therefore confirmed by a question, written in one step, and the undo history of the open document begins anew. Keeping the earlier steps was tried and rejected, because undoing one that covers a changed link wrote the new identifier into the running text. A browser cannot write several files as one transaction, so the earlier bytes are written back after a failure and the register comes last. A journal file on disk was rejected, since a repeated change from the old entry reaches the same end. That someone has to know about it was missed at first. The browser therefore keeps a mark with the checksums of the files, which recognises the folder at the next opening without a new file among the data.

The field for comments and the search meet in the right pane as two contents of one switch. Both read the files through the same folder object and the same list, but not in the same worker. The comments need the document together with the file of its entries and its work file, and are read by the module that also writes them, while the search needs the plain text of one file. One reader for both would tie the format of the entries to the search and save little, since each keeps what it has read. The two ways are therefore left apart.

### 2026-12-22 | Built | Paired readings

Editors of a word-level edition need to resolve an abbreviation and to correct an error without typing tags. Both are two readings of one passage in one element, so one key of the action registry (`pair`) serves them, and the existing dialog and card were extended.

In the examined corpus the reading that follows the manuscript kept the first child and the normalised one followed the second after a fixed replacement of letters. `words.normalised` states this rule. The attribute is rewritten only where its value followed from it, because a different value was set by a person. An action on the enclosing element was rejected, since two kinds of pair would then claim the same marks. The insertion of a missing word or sign was left out. It needs a menu at the caret, a place between the words, readings and a new identifier, none of which the pair shares.

### 2026-12-22 | Built | Counted passages

Books that arrive from a transcription hold no verses, and setting them in the XML view needs three edits for each verse. The slot `numbering` (TC-EDT-20) turns this into a click on the first word.

The count leads and the text only helps, because many verses begin without a punctuation sign before them. The program therefore marks likely places on request and sets none. A verse divided or joined against the count gets a number such as `4b` or `4-5`, which keeps identifiers unique without a second attribute. A page break between two verses stays outside both, since it belongs to neither, while at the start of a chapter it goes into the first verse with everything else before the first word. Cutting a mark in two at a boundary was rejected, because the halves would no longer be one name or one comment.

A trial on files outside this repository removed all boundaries and set them again through the module. Every word returned to its passage, and only irregular white space and the side on which some breaks stood came back differently.

### 2026-12-22 | Built | Proposals from earlier links

A test person who linked names needed several commands for each, because the search of the dialog opened with the spelling of the source and found nothing in the register. The dialog now proposes entries from the links that stand already (TC-REG-06).

The order was measured on a large document with several thousand linked places, in reading order with only the earlier links known. The spelling was known in about three quarters of the places. There the first proposal was right in 92.9 per cent, one of the first three in 96.6 per cent, and the right entry was not proposed in 3.4 per cent. Where all other links are known, as in a revision, the entry with the nearest link was right slightly more often than the most frequent one (93.8 against 93.0 per cent), so the nearest comes first.

For the new spellings the search as it was found the entry by the spelling in fewer than one of ten. Comparing with names and linked spellings together, after letters for the same sound are made equal, put the right entry first in 56 per cent and among five in 73 per cent. Without the equal letters the first was right in 48 per cent, and in 40 per cent where moreover only the names of the register were compared. The normalised reading of the words changed the outcome for known spellings by less than one per cent, so it is not used. The entries linked last were right in fewer than one of ten new spellings, so they stand in only where nothing is close, and no key takes them.

An index kept by the main thread alone was rejected, because reading the largest document takes over a third of a second.

### 2026-12-22 | Built | Identifiers of register entries from authorities

The form of a new register entry had fields for identifiers of authorities, but a person had to look them up elsewhere. The search now runs in the form and in the register panel (TC-REG-05).

The core keeps its boundary and names no service. The reading of both answers lies in a file an edition copies, and the core owns the request, its time limit and the plain words for each failure. Building the services into the core was rejected, because a changed answer would then need a new core for every edition.

A plain query of the GND service ranked places and full names better than a query restricted to name fields, so the plain query stayed and its hits are ordered by name afterwards. For peoples the GND offers a type of its own with a short definition, while Wikidata has no such filter and places the hits that are neither person nor place first.

The trial in a headless browser met the bot protection of lobid.org, which a request outside a browser had not shown. The protection was not worked around.

### 2026-12-22 | Built | Proposed value of the word field

A person who corrects a word had to enter its normalised form by hand. The editor now makes a proposal from the letters of `words.normalised`, for changed and new words only (TC-EDT-18). The table was first a key of the field and stood beside the one that paired readings use, and the two were joined, so an edition states its spelling once.

The table is supplied by the edition. Learning it from the open document was measured as the alternative on a large document with recorded values, each part tested with the table learnt on the others. Both were right in the same share of words, because the learnt table came out as the same few replacements each time. A supplied table also works in a new document that has no recorded values, needs no scan of the whole document and does not learn from the errors of the values it proposes. `tools/letter-table.mjs` repeats the measurement and prints the learnt table for an edition to adopt.

Marking in the file which values were proposed was rejected, since the person has confirmed a value by taking it over.

### 2026-12-22 | Corrected | Review of the word and manuscript extensions

An independent review of the extensions for words, zones, page navigation and named findings reported edits that lost letters, white space or readings. Each finding was reproduced by a failing test before its correction.

The join under `words.splitKeep` had judged by the similarity of two readings whether one of them belonged to the whole word, and it invented readings where they were far apart. It now keeps the first reading where the second word has only its own text, and names the result after every join. Recording the origin of a reading in the file was rejected because it would write unrequested data, and keeping it in memory because a file can be saved and reopened between split and join.

The responsiveness check of TC-VAL-04 had measured the longest pause of the page in milliseconds. It exceeded its threshold on a slowed main thread although the pattern ran in the worker. The check now counts the turns of the event loop and the keys that arrive while the pattern runs.

### 2026-12-22 | Corrected | Pattern checks after a timeout

The cases had assumed that the worker names an action before every timeout and gave an addition a fixed delay to finish. The [revised cases](testing.md#pattern-timeouts) distinguish reported and absent progress and exercise an action without a marker separately. The runtime was not changed. The same run exposed an outdated assertion about the public prompt, which the start-page test now compares with the guide as a whole.

The version label alone cannot distinguish development states. Two copies of the core are the same when `git rev-parse HEAD:docs/core` gives the same tree and no local change stands beside it.

### 2026-12-21 | Compacted | Line targets, core updates and the SZD comparison

A line whose pointer names no zone kept the outline of the line before, and an old unit test had expected that. Each line break now ends the target of the line before, also with an empty set, and the reverse way goes to the first text on the line (TC-FAC-04). The tests use a simulated image service and cannot verify the alignment of a scan.

The switch between the files moved to the XML view, and choosing a register occurrence reveals the text on a phone. The public prompt had omitted the separate edition repository, which a test now compares with the guide.

The updater compares contents and manifest before it skips a copy, because several development states share one version number. The [SZD comparison](testing.md#predecessor-comparison) gave equal saved files for each scripted edit with LF and CRLF, apart from the documented translation of the pseudonymous role (`a15088f`, in SZD `992f9d2`). It uses a simulated file handle on a derived test document.

### 2026-12-17 to 2026-12-18 | Compacted | Large documents, first extensions of 0.5.0-dev and the start of the editor

Word-level documents of several megabytes exposed copies and scans of the whole text on every key, scroll and caret move. To keep one editor state and one undo history without splitting such documents, these paths moved to work bounded by the edit or a window, and checks moved off the main thread with a copy of the document kept current by deltas ([editor state](architecture.md#editor-state-and-positions), [workers](architecture.md#workers)). The parse flags of libxml2 were unified, which lifts limits of depth and size and leaves duplicate `xml:id` values to the schema validation. Editing in the text view and its accessibility were brought to the behaviour TC-EDT-18, TC-SEC-02 and TC-NFR-05 describe.

Moving an edition onto the core had shown gaps, which became opt-in keys so that existing editions stay as they are and no convention of a project enters the core: `words.breakInside`, `words.splitReset`, `words.field`, `kinds.caseInsensitive`, `goTo.includeUnidentified`, renaming in a register file and `textView.root: "text"`.

A review of the start page and the demo led to a loading state, a message for a cancelled choice of a proposal file, tooltips that keep off the header and a cleared `?doc=` after a local file. README, guide and start page now present teiCrafter as an unchanged core with a knowledge skeleton and an edition contract.

Evidence: unit, edition, fidelity and Chromium suites on main, independent reviews of the changes with their findings corrected and tested, and measurements on word-level documents outside this repository.

### 2026-12-17 | Compacted | Knowledge base distilled and remodelled

The knowledge base had accumulated duplicated slot descriptions across four files, code-level detail in architecture and specification, superseded milestone prose, resolved operator quotes and uncondensed journal entries beyond the five-entry rule.

Every requirement in the specification now carries a descriptive heading and compact normative clauses with `docs/core/edition.schema.json` as the single source of truth for slots, and genuine deviations are separated from accepted design limits. Architecture, data, design, testing, derivation, project and plan now hold current state only, the work-package procedure moved from the plan into `AGENTS.md`, `## Open` was cleared after moving the TEI register direction question into `plan.md`, and older journal entries were condensed into milestone summaries plus one archival pointer to commit `7333294`.

Evidence: automated link, anchor and style checks, `npm run unit`, and an independent read-only diff review confirming no lost requirements or decisions.

### 2026-12-17 | Decided | Versions, taking part and the repository root

The operator asked that the public version match GitHub and that versions be planned through issues and milestones. The [rules](../AGENTS.md#versions-issues-and-commits) now assign one number to one core state, require a tag and release per released version, and bind planned changes to milestone issues, replacing the earlier rule of 2026-12-16 that no feature is assigned to a version below 1.0. Version 0.4.0 gathers the ten packages built for the Wenzelsbibel.

The README now states how to take part, names agentic engineering as the development method and cites the software itself. Unused root files (the code of conduct, `codemeta.json` and `.vscode/` server recommendation) were removed, `ruff.toml` moved beside the Python tooling, and two timing-sensitive browser checks were stabilised.

Evidence: automated version consistency check and browser runs on main.

### 2026-12-17 | Built | Word model, stand-off apparatus and register for the Wenzelsbibel

The final three packages for the Wenzelsbibel landed on main, each after independent review rounds.

- Word model (TC-EDT-18) edits running words in the text view with whole-word selection, guarded joins and splits, reserved identifier checking from a JSON file, line selection and attribute folding in the XML view that refuses unseen removal of folded attributes as the simpler safe option.
- Stand-off apparatus (TC-EDT-19) lists nested and crossing entries covering a place, reports broken pointers and unlisted types without silent repair, and creates, edits by difference and deletes entries in one undo step across document and companion, verified on both `listApp/app` and `noteGrp`.
- Register (TC-REG-03, TC-REG-04) shows references and missing identifiers in the right column and creates new entries in a JSON register file saved through the shared save path outside document undo.

Whether new anchors stand inside or outside word elements stays an edition choice. Pre-marked comment places and authority lookup from the new-entry form remain unbuilt deviations, and whether the core also writes TEI registers stands in [plan](plan.md#decisions-needed-later).

Evidence: unit suite on main, single-file browser runs for all three packages and an independent byte comparison of new apparatus entries against the earlier Wenzelsbibel editor.

### 2026-12-17 | Built | Companion documents, line zones, working state per division and passage corrections

Four mid-series packages for the Wenzelsbibel landed on main after independent reviews.

- Companion documents (TC-EDT-15, TC-SAV-08) open `xi:include` companions in one editor state and save companions first and the main document last. Storing an interrupted-save marker in browser storage or in the files was rejected because storage can be lost and extra file markers write unrequested data. Interrupted saves are instead detected at next opening via dangling companion pointers, with pointerless edits accepted by the operator as a known limit.
- Line zones (TC-FAC-04) draw surface zones over the active page image, highlight zones of selected lines and navigate from clicked zones to lines, skipping zones when aspect ratios mismatch.
- Passages (TC-EDT-03) resolved the root via `shownPart` and enforced schema checks on every passage holding markup beyond line breaks, so `passages` only restricts.
- Working state per division (TC-SAV-09), citation navigation (`goTo`, TC-EDT-16) and opened folders (TC-EDT-17) landed with options reproducing earlier Wenzelsbibel acceptance records byte for byte. Multi-step working states beyond `draft` and `approved` were not built.

Evidence: unit suite, single-file browser runs, fidelity check for save-path changes and a comparison script against the earlier Wenzelsbibel editor on synthetic book files.

### 2026-12-17 | Built | Four abilities of the core for the Wenzelsbibel

The first four Wenzelsbibel packages landed side by side, each with failing-first tests and independent review.

- Passages of complete elements (TC-EDT-03) let actions wrap across word elements while `passages` keeps the SZD rule and `xmlView.completeEndTags` lets editions turn off end-tag completion.
- Manuscript layout (TC-EDT-14) added column-break dividers, restarting margin line numbers, header labels and template place labels as non-text point widgets.
- External pointers and image service (TC-VAL-07, TC-FAC-03) allowed edition-declared cross-document pointers to stay unchecked until companions supply identifiers and mapped graphic paths to IIIF Image API services following `pb/@facs`.
- Project rules (TC-VAL-02, TC-VAL-03) added an allow-listed Schematron evaluator using libxml2 XPath in a worker, refusing unsupported constructs by name because Chrome removed native XSLT.

Evidence: unit and browser suites for each package, with review defects fixed before merge.

### 2026-12-17 | Decided | The Wenzelsbibel becomes an edition of the core

The operator decided that `wenzelsbibel-teiCrafter` is derived from this core without carrying traces of the SZD editor it was copied from. A gap analysis showed that the core covered opening, byte-exact saving, validation and acceptance but lacked the edition's core workflows. The earlier version 1.0 exclusions for companion files and a word model were lifted so those abilities enter as general slots with a second user where applicable (such as the ParlaMint trial for the word model). The Wenzelsbibel moves once unedited and edited book saves match its earlier editor byte for byte.

### 2026-12-17 | Compacted | Version 0.3.0, frozen document curation and start page revision

The operator rejected account-book-specific additions (a header panel and multi-row marks) and ruled that trial editions yield only general core abilities. Version 0.3.0 generalised this into editing attributes of enclosing elements from the caret (`wraps: false`, TC-EDT-13) and fixed two deviations harvested from the frozen documents (unprotected pointers and HTML files opened as documents). The operator also confirmed that no editors are available for a user trial, which is now stated in [project](project.md#work-of-editors).

Two readers curated the frozen documents against the live code and preserved their still-valid lessons (Blob recovery limits, Schematron constraints, Firefox timings, single-state scaling, single schema file and the no-middle-dot rule) before removing the obsolete `frozen/` tree, journal archive and older reports with the operator's consent, and they remain readable at commit `7333294`. Following operator feedback, the start page and README were rewritten to separate core guarantees from edition choices, explain coding agents plainly and align the demo screenshot with the linked demo.

### 2026-12-16 to 2026-12-17 | Compacted | Version 0.2.0 built, independent checks and guide trials

Version 0.2.0 separated the core under `docs/core/` from the SZD test edition under `test/editions/szd/`, added the slot schema, version file and hash list, generalised the action registry to any TEI element with value kinds read from RELAX NG, shipped English and German labels, added the poem example edition, `guide.md` and the edition tools, and rebuilt the text view on two uniform rules (judged by drawn state, one caret position per drawn spot) after five review rounds caught recurring edge cases. Page images from TEI facsimiles and local folders (TC-FAC-02) and table cells (TC-EDT-05) entered as general abilities, alongside operator-requested additions (further elements, letter parts, `(i)` explanations, shortcut overview, new-document starter and optional XML end-tag completion).

Independent checks at `6691361`, the operator's Wheaton day book trial and two blind agent set-ups from the guide (Jane Addams Financial Documents and ParlaMint) surfaced core and guide defects that were corrected with regression tests (`a15088f` and follow-up commits), leaving unchosen core improvements deferred in the [plan](plan.md#deferred-core-needs-from-guide-trials).

### 2026-12-16 | Compacted | Core breadth, conceptual model and proofs of version 1.0

The operator widened the core's [breadth](project.md#breadth) to any material TEI can encode, ruled that the [public page](project.md#public-page) presents the core and links to real editions on their own sites, and replaced the seven completion criteria with the three [proofs of version 1.0](project.md#completion-of-version-10) plus mandatory save fidelity.

An inventory against letters, account books and corpora established the [conceptual model](architecture.md#conceptual-model) and [report](../reports/core-model-inventory-2026-12-16.md), settling the core's reversible technical baseline (wrapping complete elements, table cell roles, header-list registers, local folder images, RELAX NG in 1.0, Enter indentation as a named TC-FID-04 exception, `teicrafter-proposals/0.2` and schema-derived attribute editors) and reorganising the top-level `knowledge/` folder around the core alone.

### 2026-02-05 to 2026-12-15 | Compacted | Earlier core milestone 1 and pre-core history

On 2026-12-14 the operator changed direction from the frozen application under `docs/` and the paused library under `src/` to a single static editor core derived from the SZD editor at commit `2db102b` ([decision record](variant-common-core.md)). On 2026-12-15 Milestone 1 hardened that core across rounds examined by fresh readers, introducing the shared XML scanner, the read-back save path, worker-isolated validation and the independent Python fidelity harness.

The full history of Milestone 1, the direction change and the earlier phases from 2026-02-05 to 2026-12-14 (the FORGE prototype, the project-based application, the source-first rebuild and the workshop audit) stands in the [journal archive](https://github.com/DigitalHumanitiesCraft/teiCrafter/blob/73332944b5f3c9667bf0bb8184d2cc16572ac273/knowledge/journal-archive.md) at commit `7333294` and the [frozen documents](INDEX.md#frozen-application-and-paused-library).
