# Changelog

Each version has a section with its number, its date and its review state. The review state is one of three words. Built means that agents built the state and the executable checks of the repository pass. Reviewed means in addition that an independent agent with a fresh context examined the state and reports no substantial finding. Validated means in addition that a person named by role and institution accepted the state for a named purpose. Changes of the edition contract, the slots of `docs/edition/edition.js`, the form of `docs/edition/actions.json` and `docs/core/edition.schema.json`, stand apart from internal changes, because an edition repository has to adapt to them.

## Unreleased

### Edition contract

- `words.breakInside` also accepts `true` to insert a bare line-break element inside a word without a required attribute.
- `words.splitReset` names word attributes reset to each split part's own text on split even when diverging before the split, and combined on join like readings.
- `words.splitKeep` names attributes of a word that stay whole when it is split. A value equal to the text follows each part, a diverging one stays complete on the first part, and the second part gets its own text as value, which the status area says. Joining keeps the value of the first word alone where it differs from the text of that word and the second word has only its own text as value, and puts both together otherwise. The status area names the resulting value after every join. An attribute stands in `splitReset` or in `splitKeep`, not in both (TC-EDT-18).
- `words.keep` also takes elements with content, such as `note`. No edit of the text view deletes one, empties it, writes over it, cuts it by a split or leaves it alone in a word. A refusal names the element by its label in the edition or by its element name.
- An edition with `words` and without `words.keep` keeps the line-break element. Letters selected across a line break inside a word, which could be deleted or written over before, are now refused. Backspace and Delete beside the break still remove it (TC-EDT-18).
- An action of the registry may declare `where`: `around` whole words, `inside` a word, or `both`. Without the key it behaves as before. Where an action of the text view stands inside words, Alt while dragging or Shift+Alt with an arrow key selects single letters of one word, and the menu offers the actions that fit (TC-EDT-02, TC-EDT-18).
- An action of the registry may declare `pair`, with `element`, `label` and optionally `empty`. It then writes two readings of one passage side by side inside the element `within`, such as an abbreviation with its expansion. The selected text stands in the `element` of the action, and the dialog asks for the second reading. The card of either reading changes the second one or removes the pair, which leaves the first reading. An entry with `pair` takes no `fixed`, `attributes`, `replaces` or `resolves` (TC-EDT-02, TC-EDT-18).
- `words.normalised` names the attribute that follows the second reading of the elements in `words.firstChild`, and `letters` what a letter becomes in its spelling, such as `s` for a long s. The attribute changes only where it held what followed from the readings before. Any other value stays, and the status area says so (TC-EDT-18).
- An entry of `textView.marks` is a name as before or an object with `label`, `attribute` and `except`. An element whose every value of the attribute is named in `except` is drawn as text, and each other one is a mark with the value as `data-value` for the stylesheet of the edition (TC-EDT-05). Without `except` every element is drawn with its value.
- The new slot `writtenForm` sets how new markup is written. `attributeOrder: "alphabetical"` orders the attributes of elements the editor writes and places an added attribute among those of an existing tag. `block: true` puts the tags of an element around whole words or punctuation marks that fill their lines on lines of their own with the indentation found there, without changing the lines between them, and removing the element removes these lines where nothing else stands on them (TC-EDT-03).
- `words.field` shows a line below the text about the word at the caret, with the word as written, one configured attribute, the mark around the caret and, with the slot `apparatus`, the entry over it. The button of the line or F2 opens the field that changes the attribute in one undoable step.
- `textView.first` (`xml` or `text`) names the view a document opens in for a person who has not chosen one yet. Absent, a document opens as XML as before (TC-NFR-05).
- `readingVersion` (`small` or `touch`) names the touch screens on which a document is read and not edited. With `touch` this holds for every device whose main pointer is a finger, and a large screen shows text and page beside each other. Absent, only small touch screens read, as before.
- The links of `footer` stand in the footer of the start page and, while a document is open, in the menu More.
- A stylesheet or script of an edition that reaches into the interface has to follow three changes. The right pane says what it shows in `data-column` instead of `data-register`, `#size-button` and `#size-panel` became `#view-button` and `#view-panel`, and `#diff-dialog` became `#diff-panel`.
- Where `words.field` edits the attribute of `words.normalised`, a word gets a proposed value from the same `letters`. It appears for a word changed or written since the document was opened, in the line about the word, and is written only when the person takes it over with Alt+Enter or a click (TC-EDT-18).
- `registers.<key>.authorities` offers the search for the identifier of a register entry in authorities, in the form of a new entry and in the register panel, and names the field that keeps it. `authorities.<key>.host` names the host the search asks, and `helpers.json` and `helpers.language` serve the search function, which may also return `{ hits, total }`. Nothing is offered or asked without these keys (TC-REG-05).
- `registers.<key>.kinds.caseInsensitive` optionally matches kind attributes and register entries without regard to letter case while resolving to canonical values.
- `goTo.includeUnidentified` optionally includes passage elements lacking the identifying attribute by their source line number.
- `textView.lineNumbers` also names the findings of the checks. A finding inside the shown text is named by page, column and line as the text view labels them, such as "fol. 1r a, line 5", with the line of the file after its message. A finding outside the shown text or in a companion keeps its line of the file, and an edition without the key is unchanged (TC-VAL-08).
- An edition with `apparatus` receives a notice for each anchor in the form of `ids.start` or `ids.end` that no entry and no other pointer names. It never blocks acceptance. An edition that wants it to block asserts it in the automatic phase of `projectRules` (TC-SAV-08).
- `facsimileZones.kinds` draws further kinds of zones for viewing, each by `type` and optional `subtype` with a `label` and an outline `style` (`dashed`, `dotted`, `dash-dot`, `long-dash`). `facsimileZones.type` then names the zones of lines, and `facsimileZones.label` their name in the menu.
- The new slot `pageNavigation` (optional `label`) adds a field that goes to a page by its label, buttons for the columns of the page where `textView.columnBreak` is set, and the place in the hash of the address (`#page=5v&column=b`) while `?doc=` names the open document. A hash of another form is left alone (TC-FAC-05).
- `registers.*.spacedIds` says that identifiers of a register may hold spaces, so an attribute that names an entry is one reference in the card, the dialogs, the register panel and the check, and a new entry with a space is accepted. Absent, white space parts references as before (TC-REG-03, TC-REG-04).
- The new slot `attached` names one TEI file that describes regions of the page images and stays open beside every document, with the kinds of entries, their fields and lists of values, the form in which an entry names its passage, and a template for a new entry. It needs `facsimileZones.kinds` for the regions and an element `word` with `xml:id` for the passages. Without the slot nothing changes (TC-FAC-06).
- The file of the slot `attached` may also be chosen or dropped together with a document. It opens beside the document, and an open one with work not yet saved stays, which the status area says. Chosen with nothing but the companions it names itself or the side file, it opens as the document (TC-FAC-06).
- The new slot `insertions` names signs and texts a person enters that no key has or that stand in the file in an element of their own. `groups` fills a palette at the caret, `forms` says which elements stand around a text and whether it stands beside a word or in it, and `typed` writes a sign in its form as soon as it is typed. A sign that fits several forms opens the palette with these for a choice. `within` names elements a new sign does not leave, and `exchange` the two marks of words the source has in the wrong order. A sign with a form is never written as a letter of a word (TC-EDT-22, TC-EDT-23).
- `words.newBreakId` gives a line break an identifier when Enter or pasted lines write one in the text view. Returning `false` writes nothing. Without it a line break has none, as before (TC-EDT-18).
- An attribute of a registry entry may declare `roman`. The dialog then proposes the number of a Roman numeral in the marked text, and `letters` and `skip` name letters written for a numeral sign and words beside the numeral (TC-EDT-24).
- The new slot `numbering` counts passages such as the chapters and verses of a book. It names the counted part (`within`), one or two `levels`, the `attribute` and `form` of the number, the `paragraphs` an outer passage may divide, the elements that go with the first word (`leads`) or stay between two passages (`between`), the expected `counts` and the signs of `likelyAfter` (TC-EDT-20). Without the slot nothing changes.
- `words.normalised.searchLetters` gives a letter another plain form in the search over a folder than `letters` gives it in the spelling. Absent, the search takes the forms of `letters` (TC-EDT-21).
- `apparatus.writer` names the writer of a comment, with a `label` and optionally `append`, the form in which the name or sigle ends each text, such as `" ({writer})"`. The person fills it in once and it is proposed afterwards. The list recognises it at the end of existing texts and offers the persons as a filter (TC-EDT-25).
- Comments are written in the right pane. A stylesheet or script of an edition that reaches into the apparatus dialog finds `#comment-panel` in its place, and the classes `apparatus-*` are gone.
- `holds` at an entry of `actions.json` names an element of which a marked passage holds exactly one, with no text beside it. The menu leaves the action out elsewhere (TC-EDT-02).
- `open: true` at an attribute of `actions.json` turns its `values` into suggestions beside which any other text the schema allows may be typed. A list the schema closes stays closed (TC-EDT-02).
- `apparatus.outside` names elements that hold no new anchor. The anchor goes outside them, so both anchors of an entry stand on one level (TC-EDT-19).
- `wanted: true` at a text of `apparatus.texts` counts every entry without that text among the open places, and F8 opens the text for writing (TC-EDT-19).
- `folder.open` is a function by which a program around the editor gives the folder of the documents when the editor starts, instead of a choice of the person. The folder may be any object that answers as a directory handle, and its files are written in place also in a browser without File System Access. The function receives an object of `js/folderwork.js` that opens a document, tells about every edit and hands over what is unfinished, with a comment being written and the data files, so that the program can keep a draft. It gets the files as they were read, and it can refuse a change of a register entry before anything is written. Absent, the person chooses the folder as before (TC-EDT-17).
- `facsimileZones.placeOnly` lets the image first show only the outline of the line in the text and of a chosen region. Another one appears under the pointer and takes the click as before. Absent, all show first. The image menu switches between both in every edition, and the browser remembers the choice (TC-FAC-04).

### Changes

- Proposals may name parts of a text, such as the date line, salutation, closing and signature of a letter. Accepting one writes the part into its parent after a check against the schema, and the editor leads through adjoining parts in an order in which each is valid. Before, such a proposal wrapped the text inside its paragraph and left an invalid document (TC-PRO-01, TC-EDT-12).
- Accepting any proposal is checked against the schema. A refusal keeps the proposal and says why, and an edit made during the check takes the acceptance back.
- F8 passes a proposal left undecided and comes to each one once. Undoing an acceptance leaves the other proposals pending. Two open places with an end tag between them no longer lead to each other.
- Escape while the schema is asked takes an acceptance back, and a key pressed before the next card stands decides nothing.
- F8 pressed at once after a click in the text no longer opens the action menu under the card of the proposal, which ended the walk after the first acceptance.
- The action menu stands in named columns in which every entry keeps its place. The suggestion is filled and named at the foot instead of moved to the front, the parts come first for a whole paragraph, and the names show the line each mark has in the text.
- The hits of a register or authority take one line each, and an entry stands once where earlier links and the register both name it (TC-REG-06).
- The check button shows its icon alone until there is a result, and a new document no longer brings a message.
- Another action on a word whose view hides marks of the transcription, such as `H~~amb~~`, takes these marks along instead of cutting the sign, also where the action of the sign is switched off or two signs cross (TC-EDT-02).
- Proposals are sought from the start of the body on, over line ends and never in tags or comments. A name that also stands in the header is found in the text, and a context that fits no place no longer leads to the first one. `occurrence` now counts from the body on.
- Loading a proposal file names the proposals without a passage, those already marked and those that overlap. Loading another file asks before it replaces pending proposals or an unsaved review log.
- A proposal for an action with `resolves` takes the sign of the transcription away.
- F8 goes to a proposal before the open place it stands on.
- Persons, places, organisations and dates each have one colour, which a mark keeps from the proposal to the link. A dashed frame shows that a mark is only proposed, and a wavy line on a light ground that it is not linked yet. The interface speaks of proposals instead of AI proposals, because a script can make them too. The card names the producer where the file does.
- A menu of many actions stays inside the window, and its keys follow the columns also where the registry mixes the kinds of actions.
- Alt+Enter takes a similarly spelled entry also after the search has drawn its hits, which stand before the similar ones. Only the dates of an entry are shortened to years, no longer identifiers and file names.
- An acceptance chosen right after one was taken back with Escape waits for the schema instead of being lost.
- Removing a part is refused where attributes of its parent or a responsibility the editor did not write would be lost, and marking a part keeps two parents apart where the second has attributes of its own.
- A new document from a plain text counts its page breaks once and continues the numbers of its page markers. The question about unsaved work comes after its template is loaded, so text typed meanwhile is not lost.
- A corrected document identifier loads its own page images, and a facsimile added to the open document appears at once.
- `tools/check-proposals.mjs` checks a proposal file outside the browser, and `tools/check-edition.mjs` checks the template of a new document against the fields of its form. The [guide](guide.md#8-let-an-agent-propose) has a step for proposals of an agent.
- The first save of a document of the site, or of a file given without a place on the disk, says before the save dialog opens when that source has changed since it was opened. The browser empties a file chosen in the dialog at once, so the newer text would be gone before a comparison (TC-SAV-06).
- A document of the site that was saved from this browser and is opened again, as by a reload, says that the version of the site lacks the saved changes, and its next first save asks (TC-SAV-06).
- The same holds for a second window that opened the document before the first one saved it, and for an old copy of a file given again. After such a question, and for a save as new file after a conflict, the dialog proposes another name. A write refused after the dialog says that the chosen file is empty now, and a browser that cannot remember a save says so (TC-SAV-06).
- The dialog of a first save proposes no name under which this browser saved the document before. A template given again after other files were made from it asks nothing, and neither does a newer version of the site once the site has shown the saved state (TC-SAV-06).
- The question at the first save of a data file asks for another folder and keeps the name, since the edition reads the file under that name alone (TC-SAV-06).
- A document of an opened folder with companions can be saved as new files into another folder (TC-SAV-08).
- Where the file of a register that comes from the computer alone is missing or not open, the link dialog and the register panel name the file. Both reported an empty search or an empty register before (TC-REG-03).
- A long comment at the word no longer squeezes the word, its reading and the proposed value in the line below the text (TC-EDT-18).
- What is typed into the text or into a comment while a chosen or dropped file is still being read is asked about and no longer replaced without a word.
- A second click on leaving a comment open stores one note, also where the note was changed elsewhere meanwhile (TC-EDT-25).
- A comment left open as a note stays in its form until the folder holds the note, and a second try writes the same one. Before, the form closed first, and a write that failed left the text only in memory (TC-EDT-25).
- The attached file is read once at a time. A second reading that was under way could put the text of the file over work that had just come in. Work that comes in while a file is read now keeps its place, and the reading is refused with the reason (TC-FAC-06).
- The message after a save counts the faults of pointers added since the document was opened. Before, it counted all of them, also those the file had brought with it.
- A document in which a program around the editor sets unfinished work at once keeps the findings about its comments as known. Before, they counted as new.
- The menu of the image speaks of outlines (Rahmen) instead of zones, and pointers into files that are not open are reported in plain words, without naming the first target.
- A place that does not answer when a file is compared before the write (`NetworkError`) stops the save with its reason. Before, it was reported as a file that was moved or deleted, with the offer to overwrite it (TC-SAV-06).
- A line break tied to the image or named by a pointer stays in the text view when a key, a deletion, a cut or typing over a selection reaches it, and the status area says so. Before, it went without a word and Enter could not write the same one again. A line break written with Enter goes with Backspace or Delete, and in an edition with `words` what stood there before Enter comes back (TC-EDT-18).
- An edit that changes the letters of a mark drawn as plain text removes the mark in the same step and says so, and a letter typed at its edge stands outside it. Before, the mark took in letters it was not set for, unseen. A mark that a pointer names stays (TC-EDT-18).
- The note on a passage of a companion at an edited word no longer appears for a word that only stands next to the passage (TC-EDT-18).
- A letter typed in a document with comments in a companion hands the workers the edit alone. The list of comments reads the copy the worker keeps, and what the files say about each other is kept over an edit that changes no identifier, pointer or include (TC-NFR-01).
- An edit updates the text view from a small part of the document wherever that part ends. Where it ended inside a tag, more and more text was read and the whole view was then built anew (TC-NFR-01).
- The line about a word shows its comment again once a text that could not be read is mended. A comment asked for meanwhile stayed away until an anchor changed or the document was opened again (TC-EDT-19).
- A finding that names the line of an entry in the document itself follows line breaks added or removed before the entry (TC-EDT-19).
- Comments that could not be read when the document opened are read after the next edit. The words are those of the opened text, so a change made meanwhile waits for review. Before, no edit started another reading (TC-EDT-25).
- A selection up to the end of an element whose tags stand on lines of their own takes the element whole, as it does where the tags stand side by side (TC-EDT-03).
- The reading version opens the documents of an edition with `attached`. Before, it stopped at the first page image (TC-FAC-06).
- The text view shows a combining sign above v, w and n over its letter where the book face lacks it, with Cambria as the next face before Georgia.
- A sheet beside the page image shows the entry of a chosen region, marks its passage in the text, links marked words with it, and edits its texts and values (TC-FAC-06).
- A file beside the text with unsaved work, such as the register, is no longer opened as a document as well, because one copy would overwrite the other.
- A save writes a changed file beside the documents alone where the document itself did not change. Several files without a place on the disk go into one chosen folder.
- An edition with `apparatus` gets a content for its comments in the right pane, which replaces the dialog. It lists the comments of the document in text order, marks those of the page in view, shows those at the caret, and searches them by words, kind and person, in an opened folder also across its documents. A comment is written there while the text stays usable (TC-EDT-25).
- A comment can be left unfinished as a note, also without kind or text. Notes lie in the work file beside the document in an opened folder and enter the document only as finished comments. A comment whose words changed is listed for review until a person confirms it (TC-EDT-25).
- With an opened folder the right column offers a search over all documents, also with Ctrl+Shift+F. It finds words as written, by the plain form of special letters and by their normalised reading, shows each hit with its place and opens it (TC-EDT-21).
- With an opened folder the register shows for each entry its places in all documents. There the identifier or the kind of an entry can be changed in all files in one step, two entries can be put together, and an entry without places can be deleted. A change the browser was closed in is said when the folder is opened again (TC-REG-07).
- The header, the text pane and the image pane have one row of controls each. What is needed less often stands in the menus More, Changes, View and Image, which open by pointer, Enter or the arrow down, and every shortcut works as before. The header and the footer give their height to text and image (TC-NFR-05).
- The list of changes is a menu beside Save. Unsaved work is named in words beside it where the header has room.
- Findings a document brought with it are folded behind their number, and several new ones can be folded as well. They stay as the person leaves them until a new finding arises. The line of the caret stays in view when a message takes room from the text.
- The action menu closes with a press beside it, a dialog, an insertion or a save, and lies above the search panel. It says whether typing goes to the text or to the menu.
- The page image can be enlarged to four pixels of the screen for one of the photograph. Before, the limit was the size of the photograph.
- The panes say when the text is loading and when a document has no image.
- A finding of the schema or of the project rules behind line 65,535 names its own line and leads there. libxml2 has no room for a higher number, so every such finding of the project rules carried 65,535, and one of the schema carried that number or the line of a neighbour. A finding whose line cannot be known says so and offers no jump (TC-VAL-09).
- The switch to the text view right after an edit waits only for the verdict that the text is well-formed, which the check worker now sends before it reads the references of the document. Passes over the whole text that find nothing in most documents end earlier.
- The text view of a document with open spots is updated in place after an edit away from them, where it was built anew after every edit, and an answer of the check that finds the same spots draws nothing again.
- The columns of the page shown follow an edit and are read again only where it touches a break or other markup.
- A letter pressed in the action menu while the mark before is still being checked waits and is carried out afterwards, where it was dropped without a word before. A new selection made during the check keeps its place and the focus.
- Enter in a choice of the dialogs applies the dialog, as it does in a line of text.
- The card of a mark opened by the pointer stands beside the line pointed at, not over it.
- A stale selection at the moment of applying the mark dialog is refused with its message again, where a name used twice in the code stopped the refusal.
- The search of a register entry shows no hits of the query before while a new one is typed, where the arrow keys and Enter could link the wrong entry. The proposals from earlier links leave as well, and return with the marked text.
- A linked entry is named by its name with the identifier in brackets instead of with a vertical bar, an identifier that holds a space is looked up as a whole, and a refusal over an anchor of the apparatus names what the anchor stands for.
- An edition with `numbering` gets a third view beside XML and text, with one passage in each row and the breaks of the manuscript as small signs. A click or Enter on a word lets the next passage begin there, and the number of a row changes, moves or removes it. The new module `numbering.js` writes only the tags of passages and divided paragraphs and refuses a place whose markup a boundary would cut.
- `template/edition/authorities.js` holds the search in the GND through lobid-gnd and in Wikidata, to copy into an edition.
- The link dialog proposes entries from the links that already stand in the open document and in the other documents of an opened folder. Entries linked to the same spelling come first, with how often and, where there are several, with their nearest place. A new spelling gets entries with a close name or a close linked spelling, and otherwise the ones linked last. Alt+Enter chooses the first proposal and Enter writes it. The content of the search field is selected on opening (TC-REG-06).
- The search of the register panel also finds an entry by the spellings linked to it in the text.
- An authority that cannot be reached, answers late, refuses or answers in another form is reported in plain words, also where a mark is linked to it directly.
- The register panel shows and edits the identifiers of authorities an entry has.
- `tools/letter-table.mjs` learns a table for `words.normalised.letters` from a document whose words already have the value, and measures it part by part on words it has not seen.
- New modules for several persons on one document, not yet used by the interface: `merge.js` puts own changes on top of a newer state and stops where both changed the same place, `workfile.js` keeps sections, notes and checks beside the document, `gitlab.js`, `github.js` and `folderstore.js` read and write a state as one commit, `draft.js` keeps unfinished work in the browser, and `handin.js` joins these steps. Whether a hand-in arrived is read from the history, so a broken connection neither loses the work of others nor reports a false success, and what a hand-in overwrote unseen is brought back by the next one, whoever makes it. A draft is the first document text the core may keep in browser storage (TC-COL-01 to TC-COL-05).
- An edition with `facsimileZones` gets a button that switches the zones over the image, with a menu for single kinds where it names further ones. The browser remembers the choice.
- Zones over the image are drawn from the largest to the smallest, so the pointer meets the smallest zone where they lie inside each other. A further kind shows its label as a tooltip.
- The zone of the line the caret or selection reaches is brought into the visible part of the image by the smallest move, zoomed out only where it does not fit, without animation under reduced motion, and never during or right after a gesture on the image.
- A caret at the head of a column marks the line that follows the column break instead of the last line of the column before.
- A facsimile that loads after the caret has moved opens at the page of the caret.
- Typing over a selected word works in a file with one word on each line, where the browser reports the space and tags behind the word as replaced as well. The word holds exactly what was typed, composed or pasted, also where it begins or ends with the letters of the word before.
- A reading that equalled the text of its word without the punctuation marks inside it, as before a hyphen at a line break, now follows an edit of the word. It stayed as it was before.
- `tools/check-edition.mjs` checks the forms of `insertions` against the schema.
- Backspace before a word that opens with an element drawn as a block joins it to the word before instead of removing only the space.
- The check whether the schema allows a new element compares the findings by the lines they had before the element took lines of its own.
- The new module `manuscript.js` holds the shown part and the counting of pages, columns and lines, which the text view and the check worker share. The worker answers `places` for all findings of a text in one pass.
- A missing line target clears the previous outline and reports the gap. Selecting a line zone reaches its text through indented word markup.
- A selection that cuts an element holding another one is refused with the name of the outer element, such as a note around a highlighting, because the inner one is whole once the outer one is selected (TC-EDT-03).
- A split that gives a word an identifier while the file of reserved indices is missing or unreadable names the identifier and says that another file may use it. A split under `words.splitReset` names the differing value it gives up and the two words to check (TC-EDT-18).
- A word at which a passage of a companion begins or ends, such as a zone or a comment, is changed or deleted with a note naming the word and the file to check, and a join that would drop an identifier a companion points to is refused (TC-EDT-18).
- The field that goes to a passage is empty after another document is opened (TC-EDT-16).
- A damaged file, malformed or with the markers of a Git conflict, opens at its first fault instead of the first page break, and the message names the file (TC-VAL-01).
- Pointers without a target and other faults between the files are counted as faults and no longer as open places, so „no open places“ stands beside no count of open places. Faults that were in the files when they opened no longer withhold the acceptance: a question names each of them, and the note of the acceptance records their number once the person confirms (TC-SAV-04).
- A running validation keeps the keyboard focus on its button, and the button of the acceptance hands its focus to the check button when it goes away (TC-NFR-05).
- Known and new faults of pointers and companions are told apart by each missing target and by the opened text itself, so typing before the first check, a save under new names or the repair of one of two targets leaves the others known. Files that open damaged take the first readable state, and the message says that the origin is not known (TC-SAV-04).
- A note on an edit of words stays beside the findings of the checks until an edit elsewhere, an undo, another report or its button ends it, in one line beside the findings that never moves the text and a button that shows it in full. Another word at the same passage, a repeated deletion and a split after typing are named again, and a passage that begins in the next paragraph no longer names the word before it (TC-EDT-18).
- The register panel reads an attribute that may name two registers as one reference where one of them has `spacedIds`, and a new identifier with a no-break space is refused for that reason (TC-REG-03, TC-REG-04).
- The companion file switch appears only in XML. A register hit on a phone reveals the selected passage. Narrow toolbars keep the register and apparatus labels visible.

- Opening the editor shows a loading indicator while the edition, interface shell and an initial `?doc=` document load, and removes it once ready or on error.
- The AI proposals button carries an ellipsis to indicate the file chooser, and cancelling file selection reports a status message.
- Tooltips for toolbar controls below the header bar no longer overlap the header or the document title button.
- Creating a new document or opening a local or dropped file clears a stale `?doc=` query parameter from the browser address.
- Label wording in German and English is aligned (consistent informal address in German and English quotation marks in English).
- Local writable JSON registers support inline renaming of existing entry names through the register panel while preserving all other bytes.
- Folded XML attributes automatically unfold covering stand-off apparatus anchors around the caret.
- `textView.root: "text"` renders and edits `front`, `body` and `back` as structural sections (TC-EDT-10).
- Text-view rendering updates incrementally per edit from source checkpoints in `textview.js`, caches one view instance per layout across switches in `views.js`, updates inactive cached views via `follow()`, and overlaps `prepare()` with the worker well-formedness check.
- `check-worker.js`, `checks.js` and `tei.js` maintain a persistent worker copy of the open document updated through incremental deltas (`open`, `edit`, `check`, `spots`), run single-pass TEI reference scanning (`readPointers`), move Git conflict-marker and acceptance-scope checks off the main thread, and memoize immutable CodeMirror `Text.eq()` comparisons via `sameDoc` (`ui.js`) across `checks.js`, `files.js`, `acceptance.js`, `docs.js`, `views.js`, `editor.js` and `app.js`.
- Page-break positions are tracked incrementally in the editor state (`pageStarts`, `mapPageStarts`, `pageIndexAt` in `tei.js` and `editor.js`) for logarithmic page lookups using the configured `textView.pageBreak`, and initial caret placement honours `textView.root` and `textView.pageBreak` via `caretStart()`.
- XML attribute folding (`folds.js`), stand-off apparatus caches (`apparatusfiles.js`), TEI facsimile dirty tracking (`facsimile.js`), word-model helpers (`words.js`) and the toolbar word field (`wordfield.js`) read bounded local windows around the visible range, caret or edit with fallback to wider limits for large tags and containers, sharing `openTagAt`, `startsTagName` and `QUIET_DELIMITERS` in `lib/xmlscan.js`.
- Well-formedness, RELAX NG validation and Schematron evaluation (`wellformed.js`, `validate-worker.js`, `schematron.js`) pass `XML_PARSE_NONET | XML_PARSE_HUGE | XML_PARSE_BIG_LINES | XML_PARSE_SKIP_IDS` to libxml2, lifting nesting and size limits, keeping the line numbers of well-formedness faults accurate past 65,535, and letting duplicate `xml:id` values defer to schema validation.
- Word-model and text-view editing deletes whole-word selections unit by unit while preserving intervening comments, line breaks and trailing spaces before comments, handles nested word elements and indented `<choice>`/`<supplied>` whitespace inside words, protects punctuation elements against typing, snaps backward pointer drags cleanly to whole words, handles `Mod-Backspace`, `Mod-Delete`, `Tab` and `Shift-Tab` under the word model, lets the caret rest before the first word on leading dividers or `Ctrl+Home`, keeps pair-form empty `<lb></lb>` at line end outside markup, and skips hidden markup and attribute matches during `Replace All` inside the shown root while reporting skipped matches.
- Accessibility and feedback refinements keep the inactive word-attribute toolbar field keyboard-focusable with `aria-disabled`, a tooltip, a status reason and two-step `Escape` (revert, then return focus), ensure 24 by 24 CSS pixel minimum pointer targets on line numbers and page or column dividers with at least 4.5:1 muted contrast, phrase refusal messages in plain language without raw tags, and throttle repeated refusals while keeping a standing refusal visible across clean background checks.
- The action of a sign takes the whole sign where exactly its content is selected, so marking a reading before „[?]“ as uncertain leaves no „[?]“ behind the new element (TC-EDT-02).
- A plain click inside a letter part opens the card of a mark and no action menu. The part is restored from the caret with Ctrl+. (TC-EDT-13).
- The form of a new document offers a text file (.txt), and the button of the start page that opens files names text files where the edition allows new documents (TC-NFR-03).
- A triple click selects the text of its paragraph, so the menu opens and offers the parts of a letter too. Before, the selection reached into the next paragraph and was refused (TC-EDT-03).
- White space at the edges of a selection, as selecting by words takes along, stays outside the new element (TC-EDT-03).
- The buttons of the annotation dialog and of the form of a new document stay in view in a low window while the fields scroll (TC-NFR-05).
- F8 takes the open place that begins at the caret first, returns to the text view after a placeholder in the header and takes the note on the placeholder away (TC-VAL-06).
- With a system font wider than Segoe UI, as on many Linux systems, the bar of the text and the bar of the image keep one row at 1366 and 1280 px, where a button moved to a second row before. The choices above the list of comments keep a height of at least 24 px with every font (TC-NFR-05).

## 0.4.0

2026-12-17. Review state: built. Each package was examined by an independent agent with a fresh context, and its findings were corrected afterwards. These abilities are built for the Wenzelsbibel edition, which moves onto the core. No edition uses them yet.

### Edition contract

- An action wraps a passage of complete elements, such as several words with the punctuation and line breaks between them. A selection boundary with only tags between it and the text moves over the tags of each element it would cut, and a selection that still cuts an element is refused with its name (TC-EDT-03). The new slot `passages` restricts what a passage may hold. An edition that should keep the former rule, which admitted only the line-break element, sets `passages: { elements: ["lb"] }`.
- The new slot `xmlView.completeEndTags`, on when absent, set to `false` makes the XML view write exactly the typed characters without completing an end tag.
- `textView` takes `columnBreak`, `lineNumbers` with `restartAt`, `headerLine` and `placeLabels` with the places `{n}`, `{page}` and `{column}` for the layout of a manuscript (TC-EDT-14).
- The new function slot `externalTargets` places pointers of `@facs` and `@resp` that name nothing in the open document into another document of the edition, where they count as not checked and as no open work (TC-VAL-07).
- The new function slot `imageService` maps the image address of a page and its surface to an IIIF Image API description, so a page break shows the surface its `@facs` names (TC-FAC-03).
- The new slot `projectRules` (`url`, `label`, `automatic` with `phase` and `label`, `blocksAcceptance`, `onRequest`) names a Schematron file. Its automatic phase runs after a valid schema result and by default refuses acceptance on errors, never on warnings, and its other phases run on request in a dialog. The start of the editor and `tools/check-edition.mjs` refuse a file that does not load, uses Schematron outside the evaluated subset or lacks a named phase (TC-VAL-02, TC-VAL-03).
- The new slot `companions` names the roles of companion documents that a document includes through `xi:include`. The document opens with them in one editor state, one settled save writes them, project rules read them in place, and a document can be saved as new files with derived companion names (TC-EDT-15, TC-SAV-08).
- The new slot `facsimileZones` (`lineBreak`, `attribute`, `type`) draws the zones of the page shown over its image, marks the zones of the selected lines and puts the caret on the line of a clicked zone (TC-FAC-04).
- The new slot `acceptance` keeps the working state per division in `change` records with `@target`, and its options `inside`, `read`, `withdraw`, `withdrawalNote`, `withdrawalWho` and `onlyIncluded` write the records of an earlier editor (TC-SAV-09).
- The new slot `goTo` adds a field that goes to a passage by an identifier the edition names (TC-EDT-16).
- The new slot `folder` lets the document list open a folder and list its documents with their working state, and saving writes into the folder (TC-EDT-17).
- The new slot `words` (with `element`, `punctuation`, `readings`, `firstChild`, `keep`, `join`, `newId`, `breakInside`, `reserved`) lets the text view edit running word elements. Selections snap to whole words, joins and splits keep the edition's readings, and `newId` receives the identifiers of the document and the reserved indices of a JSON file beside it (TC-EDT-18). `textView.enterWrites`, `textView.writeEmpty` and `xmlView.fold` belong to it.
- The new slot `apparatus` (with `word`, `anchorForm`, `indent` and per text `always`) lists, creates, edits and deletes the entries of a stand-off apparatus pointing to anchors, in the open document or a companion (TC-EDT-19).
- A register slot takes `local`, `prefix`, `fields`, `kinds`, `newEntry` and `panel`. The right column shows the register with the references of the open document, and new entries are written into a register file of the data through the save path (TC-REG-03, TC-REG-04).
- Every passage holding markup is checked at the root the text view shows and, apart from line breaks alone, against the schema in every edition.

### Changes

- A save interrupted between files is reported at the next opening through companion pointers that name nothing in the files, and an include given twice or an identifier declared in two files is reported.
- A timed-out check of a passage hands over to the dialog with its reason and the marker intact, and a mismatched end tag in a selection gets its own message.
- Save messages name divisions where a document is partly accepted.
- Enter beside a line break inside a word is refused, and the XML view refuses an edit that would remove folded attributes unseen.
- A line break that stands between two page or column breaks in the same stretch of markup gets a line of its own in the text view, so the caret can rest on it.
- The test of `tools/update-core.mjs` reads the version of the earlier core from its own `VERSION.json`.

## 0.3.0

2026-12-17. Review state: built. An independent agent examined the change, and its findings were corrected afterwards, so the corrected state has passed the executable checks and no further independent examination.

### Edition contract

- The menu offers the elements around the caret or the selection whose attributes the registry lists, such as a paragraph, a stanza or a table row, each with the value it has. Choosing one opens the same dialog as the card of a mark and changes only the tag of that element. Every entry that is switched on and has `attributes` gives this in both views, for elements the text view does not draw as marks. An edition whose registry has such entries finds them in the menu without a change of its own.
- The new key `wraps` of an entry, set to `false`, makes the entry describe only elements the text already holds. The menu then offers it around the caret, in the views it names, and never for wrapping a passage, and no proposal writes it. Such an entry needs `attributes` and takes no `replaces`, `resolves` or `suggest`.

### Changes

- A mark is kept from being removed also where the document points to its `xml:id` through a pointer scheme such as `#range(a,b)`, percent-encoded or with character references.
- An HTML page is refused as a document on every way a file is opened. A server that answers a missing path with a page of its own and status 200 had that page opened as the document.
- Changing the values of a mark without a difference writes nothing.
- A menu that is open while the view changes keeps the entries that do not apply switched off and the focus.
- A menu opened at the caret no longer shows an empty quotation, and the dialog shortens a long text to its beginning and its end.
- The example edition gives a stanza the attribute `rhyme`.

## 0.2.0

2026-12-17. Review state: built. Independent agents examined the state, and their findings were corrected afterwards, so the corrected state has passed the executable checks and no further independent examination.

The first working state from which a project builds the editor of its edition with a coding agent. On 2026-12-14 the product changed from a general TEI application to an editor core, formed from the editor of the Stefan Zweig Digital edition at its commit `2db102b` ([decision record](knowledge/variant-common-core.md)).

### Edition contract

- An edition is the folder `docs/edition/` beside its documents in `docs/data/`. The default export of `edition.js` fills named slots, which `docs/core/edition.schema.json` describes. `docs/core/js/boot.js` alone imports it and checks it before the editor starts, and it names each problem with slot, reason and hint. A slot left out switches its feature off. `newDocument` and `otherElements` are the two slots that are on when left out.
- The registry `actions.json` describes a kind of mark by its element and, where needed, fixed attribute values (`fixed`). It serves the marks it creates and the marks found in a file, and the most specific matching entry applies. Each attribute rule names the attribute and, where the edition decides it, a label, a kind (`text`, `list`, `reference`, `date`, `number`), allowed values with their meaning, the registers or authorities a reference points into, whether the value is required and whether the dialog asks for it at once. `requireOne` names a group of attributes of which one suffices. What a rule leaves out, the kind, one value or several, the allowed values and the description, is taken from the RELAX NG schema of the edition, and a rule that contradicts the schema is refused with its reason. An unknown key in an entry is refused, so a misspelt key cannot switch a rule off quietly.
- An entry with `replaces` and `within` turns a whole paragraph into a part inside a parent element, such as a salutation inside `opener`. Only the tags change, the result is checked against the schema before it is written, and removing the part turns it back into the paragraph.
- One dialog with an editor per kind of value replaces the dialogs for persons, organisations, places and dates. The slots `person`, `organisation`, `place` and `authoritySearch` gave way to `registers` and `authorities`. A register is either a JSON file of the edition or the elements with `xml:id` that the open document lists, such as the `person` elements of a `listPerson`. An authority supplies its search and the form of its identifiers as functions, and it is asked only when the person asks. Each register and authority may carry an `explain` text, shown behind an (i) beside its search.
- A mark that lacks a required value is open work. `openWork.missing` names it, in place of the former rule for unlinked names, `openWork.unlinked`.
- `otherElements` decides whether the action menu ends with an entry for any other element of the schema. Such an element is written only where the schema allows it at that place.
- `newDocument` gives the template of a new document with named fields, the placeholder texts that count as open work, and how a plain text file becomes the main text. `false` switches new documents off.
- `language` sets the interface to English (the default) or German, and with it the language of the page and the form of numbers and dates. `labels` replaces single texts by their key in `docs/core/labels/en.json`. Texts the edition writes itself, such as the labels of its actions, stay as written.
- `footer` gives the links of the site that serves the editor, `dateWords` month names of further languages, and `textView.cells` the elements drawn as cells of a table row.
- Marks in the text view carry `data-el` with the element name and `data-action` with the id of their registry entry, so an edition can give a kind of mark a look of its own in a stylesheet that its `index.html` links.

### Changes

- The core lies in `docs/core/` with `VERSION.json` and `MANIFEST.sha256`, a hash list of its files. The Stefan Zweig Digital edition moved to `test/editions/szd/` as the larger test edition, and the frozen application, the paused library and their tooling left the repository. They stay in Git history, last whole at commit `0c0922a`.
- `docs/edition/` and `docs/data/` hold a small example edition, the poem "Song" by William Wordsworth with stanzas, verse lines and personal names. `template/knowledge/` is the knowledge skeleton a project copies, filled for the poem under `template/example/knowledge/`. [guide.md](guide.md) leads a project from its sources to its editor.
- `node tools/check-edition.mjs` checks with one command the copy of the core in an edition repository, its slots, the registry against the schema and against the annotation document of the project, and the document index. `node tools/update-core.mjs` replaces the core of an edition repository and stops on a changed, missing or added core file.
- The interface is available in English and German.
- Saving was corrected where it could change a document without a deliberate edit, each correction with a test that failed before it. Every place where the editor writes is read through one XML scanner, a save is planned on the text and read back before it counts, and the checks run in workers with a time limit. An independent program in Python compares the bytes of an unedited save with the file.
- In the XML view a typed start tag, or a typed `</`, is completed by its end tag where no text follows on the line, as an undo step of its own. Otherwise typing adds nothing the person did not type.
- The text view draws the cells of a table row on one line and refuses typing across their border. It shows the page images a document names in its own `facsimile`, from the server or from a folder the person opens.
- A new document is created from the template of the edition, empty or from a plain text file, and nothing is written before the first save.
- Wherever the editor proposes or computes a value, an (i) beside it says how. This holds for the reading of a date, the register and authority search, the suggestion in the action menu, the open spots, the check and the proposals. An overview of the keyboard shortcuts opens from the footer and names the way out of the editor, Escape and then Tab.
- The interface was redesigned, with a blue header, a reading version for small touch screens, an icon button for another facsimile and one button for the font size.

### Checked

- The executable checks, `npm run unit`, `npm run browser` in Chromium and `npm run fidelity` with its planted normalisations, run in the workflow `.github/workflows/checks.yml` on every push.
- Each package that changed where or when the editor writes was read before its commit by an LLM agent with a fresh context, and its findings were reproduced and corrected ([journal](knowledge/journal.md)).
- On 2026-12-17 LLM agents with a fresh context ran the test suites on commit `6691361`, exercised the example and the SZD edition in Chromium and reviewed the state with a trial change of the core in a copy. The faults they found were corrected in commit `a15088f`.
- On the same day two agents who did not know teiCrafter each built an editor from the [guide](guide.md) alone, for an account book of 1896 and for a corpus with word annotation, and two further agents made three prepared corrections in each in Chromium. An unchanged save kept every byte, and five of the six corrections made in the text view gave the expected file. The sixth lacked an attribute that the registry of that trial edition did not write, and gave the expected file once the registry named it. What misled them in the guide and the core was corrected ([journal](knowledge/journal.md)).

### Not checked

- Browsers other than Chromium, including the download path in Firefox.
- Real file handles of the operating system, input methods on a real keyboard and documents larger than the working set.
- Work of an edition team with this version.

## 0.1.0, not released

The version number 0.1.0 stood in the package metadata of the earlier browser application under `docs/` from 2026-08-24 (`d9cf3de`), and the citation metadata of 2026-07-10 carried it as a commented placeholder for a first release. No tag and no release were made, and no review state was recorded. That application and the library under `src/` left the repository with version 0.2.0 and are last whole at commit `0c0922a`.
