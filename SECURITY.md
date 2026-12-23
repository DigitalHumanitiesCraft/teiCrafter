# Security and data handling

This document describes what the teiCrafter editor core keeps in the browser, which requests it makes to other hosts, and how to report a vulnerability. It covers the present version of the core under `docs/core/` with an edition under `docs/edition/`. Its requirements on network, files and edition code stand under trust boundaries in the [specification](knowledge/specification.md#trust-boundaries) and the [architecture](knowledge/architecture.md#trust-boundaries).

## How the code is written

LLM agents write the code of teiCrafter under the direction of a person ([how teiCrafter is developed](README.md#how-teicrafter-is-developed)). Automated tests and other agents check it. No independent security audit by a person is recorded.

## Scope

The editor is a set of static files without a backend, account system or telemetry, and no service operated by teiCrafter receives data. Opening, editing and saving a document happen in the browser and on the local file system. The browser calls no model service and takes no key.

## Requests to other hosts

Without any code of the edition, the core reaches another host in two cases. A document whose facsimile names page images by an http or https address loads them from there, in the default edition as well. And a person can type the address of a IIIF manifest or image, whose image services may lie on further hosts. Every other request to another host comes from an address or a function the edition names, and the default edition names none.

| Request | Sent | Destination | Trigger |
|--------|------|-------------|---------|
| Documents, document index, action registry, registers, schemas, project rules, the template of a new document, companion documents and the file of reserved word indices | Normal HTTP request metadata | The addresses `edition.js` names, usually the same site. Companion documents and the file of reserved indices are read from the folder of the document | The editor starts, a document is opened or a new document is made |
| Page images | Image and IIIF requests with normal HTTP request metadata | The address the document names, the address the slot `manifestFor` or `imageService` of the edition returns, the image services a manifest names, or a manifest or image address a person types | A document is opened that names images or whose identifier the edition maps, or a person loads another facsimile |
| Authority search | The search term and the kind of entity | The service that the search function of an authority in the slot `authorities` calls | A person asks for a search in a dialog |

The code of an edition runs with the rights of the page and is not contained by the core. Whoever sets up an edition answers for the requests its functions make. The page of the editor carries no Content Security Policy, so the browser does not restrict which hosts the page can reach. A policy built from the hosts an edition declares is required for version 1.0 (TC-SEC-01).

## Browser storage

| Data | Storage | Purpose |
|------|---------|---------|
| Choices of display, namely view, layout and width of the panes, content of the right column, sheet of the image descriptions and the kinds of zones shown | `localStorage` under the prefix the slot `storageKey` names | Restores the layout in the same browser |
| Name or initials of the writer of a comment, as typed, which can be a real name | `localStorage` under the same prefix | Offered again with the next comment |
| Signs inserted last | `localStorage` under the same prefix | Offered first when a sign is inserted |
| Editor code | `localStorage` under the same prefix | Recorded only where the edition fills the slot `editorRecord`, so a pseudonymous code need not be typed again |
| Where a text opened without a file of its own was saved, namely the names of the files and a checksum of the last saved state, under the address of a document of the site or under the name and a checksum of a given file | `localStorage` under the same prefix | Says when an older version is opened again, asks before it replaces the saved file, and proposes no name used before |
| Declined request for an editor code | `sessionStorage` | Asks once per browser session |

The entry on where a text was saved can show others with access to the profile which documents were edited and how the files are called. It holds no folder and no text. The editor deletes no such entry. Once the site shows the saved state, the checksum is dropped and the names stay, since the files stay as well. All entries go when the data of the site are deleted in the browser, and those of a private window go when it is closed.

The interface keeps no document text in browser storage. The module `draft.js`, which the interface does not use yet, keeps the unfinished text of a document that is handed in to a server in IndexedDB until the caller removes it after handing in. The access to such a server is held in memory or in `sessionStorage` and in no other place. Storage is local to the browser profile and the address of the site, so editions served under the same address share it, and others with access to the profile can read it.

## Files

- A document opened from the computer is read through one strict path, and only UTF-8 with or without byte order mark is opened. A file in another encoding or with invalid bytes is refused before editing, because saving would change it silently. The same path reads companion documents, the documents of an opened folder and a register file of the computer. A document names its companions only by a bare file name in `xi:include`, so no include reaches a file outside the folder of the document.
- In a Chromium-based browser the editor asks for permission to write the file it saves. It asks for write permission for a whole folder in four cases: when a person opens a folder for its documents (slot `folder`), when a document with companions is saved that has no place on the disk yet, when a document is saved as new files with its companions, and when the action registry is saved from the settings. A save writes only its own files, which are the document, its companions, a changed register file and a changed attached file. In an opened folder the editor also writes the work file when an open note changes, and every file that a confirmed change of a register entry concerns. The last three cases ask for more than version 1.0 is to allow (TC-SEC-04).
- Other browsers save each file as a download, which does not replace the original, and read an opened folder without write permission. The editor keeps its access to files and folders only while the page is open.
- The document index and the registers the site serves are read without validation and without size limits, companion documents have no size limit, and the image description of a facsimile service reaches the viewer unfiltered. A register file of the computer is checked when it is opened, and the file of reserved word indices is checked and has a size limit. Validation of the rest is required for version 1.0 (TC-SEC-03). The [known deviations](knowledge/specification.md#known-deviations) list the rest.
- Project rules in Schematron are evaluated in a worker. A rules file outside the supported subset is refused when the editor starts.

## Data in the repository

`docs/` is published as it stands on the main branch through GitHub Pages. Research data whose licence does not permit redistribution stays out of the repository, and every folder of documents carries a `NOTICE.md` with source and rights.

## Reporting a vulnerability

Report a security problem by e-mail to office@dhcraft.org with enough detail to reproduce it, and do not open a public issue for a vulnerability that is not yet fixed.
