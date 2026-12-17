# Security and data handling

This document describes what the teiCrafter editor core keeps in the browser, which requests it makes to other hosts, and how to report a vulnerability. It covers version 0.3.0 of the core under `docs/core/` with an edition under `docs/edition/`. Its requirements on network, files and edition code stand under trust boundaries in the [specification](knowledge/specification.md#trust-boundaries) and the [architecture](knowledge/architecture.md#trust-boundaries).

## Scope

The editor is a set of static files without a backend, account system or telemetry, and no service operated by teiCrafter receives data. Opening, editing and saving a document happen in the browser and on the local file system. The browser calls no model service and takes no key.

## Requests to other hosts

The core requests nothing from another host by itself. The edition decides which requests can arise, and the default edition makes none.

| Request | Sent | Destination | Trigger |
|--------|------|-------------|---------|
| Documents, document index, action registry, registers and schemas | Normal HTTP request metadata | The addresses `edition.js` names, usually the same site | The editor starts or a document is opened |
| Page images | Image and IIIF requests with normal HTTP request metadata | The address the slot `manifestFor` of the edition returns, or a manifest or image address a person types | A document with a matching identifier is opened, or a person loads another facsimile |
| Authority search | The search term and the kind of entity | The service the slot `authoritySearch` of the edition calls | A person asks for a search in a dialog |

The code of an edition runs with the rights of the page and is not contained by the core. Whoever sets up an edition answers for the requests its functions make. In version 0.3.0 the page carries no Content Security Policy, so the browser does not restrict which hosts the page can reach. A policy built from the hosts an edition declares is required for version 1.0 (TC-SEC-01).

## Browser storage

| Data | Storage | Purpose |
|------|---------|---------|
| Choice of view, layout of the panes and width of the facsimile | `localStorage` under the prefix the slot `storageKey` names | Restores the layout in the same browser |
| Editor code | `localStorage` under the same prefix | Recorded only where the edition fills the slot `editorRecord`, so a pseudonymous code need not be typed again |
| Declined request for an editor code | `sessionStorage` | Asks once per browser session |

The core keeps no document text in browser storage. Storage is local to the browser profile and the address of the site, so editions served under the same address share it, and others with access to the profile can read it.

## Files

- A document opened from the computer is read through one strict path, and only UTF-8 with or without byte order mark is opened. A file in another encoding or with invalid bytes is refused before editing, because saving would change it silently.
- In a Chromium-based browser the editor asks for permission to write the file it saves. Saving the action registry from the settings asks for write permission for a whole folder, a deviation to be corrected for version 1.0 (TC-SEC-04). Other browsers save by download, which does not replace the original.
- Files beside the document, such as the action registry, the document index and the registers, are read without validation and without size limits in version 0.3.0, and the image description of a facsimile service reaches the viewer unfiltered. Their validation is required for version 1.0 (TC-SEC-03). The [known deviations](knowledge/specification.md#known-deviations-of-the-starting-state) list the rest.

## Data in the repository

`docs/` is published as it stands on the main branch through GitHub Pages. Research data whose licence does not permit redistribution stays out of the repository, and every folder of documents carries a `NOTICE.md` with source and rights.

## Reporting a vulnerability

Report a security problem by e-mail to office@dhcraft.org with enough detail to reproduce it, and do not open a public issue for a vulnerability that is not yet fixed.
