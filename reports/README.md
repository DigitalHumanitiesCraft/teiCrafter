# Project reports

This folder holds dated reports. A report certifies only the checks and the environment it records, and a later report is linked instead of rewriting an earlier failure as a pass. The current knowledge about the editor core stands in [knowledge/INDEX.md](../knowledge/INDEX.md).

## Editor core

| Document | Role |
| --- | --- |
| [Conceptual model of the editor core, 2026-12-16](core-model-inventory-2026-12-16.md) | Assumptions of the core code, the account book and corpus datasets, a measurement of the unchanged core with them and walk-throughs, as evidence for the [conceptual model](../knowledge/architecture.md#conceptual-model) |

## Frozen application

Every other report describes the frozen application under `docs/` and the paused library under `src/`, which left the tree with version 0.2.0 of the core ([frozen documents](../knowledge/INDEX.md#frozen-application-and-paused-library)). Paths they name are read at commit `0c0922a`, and their scripts, JSON files and images do not run against the present tree. The release scope in `implementation-plan-0.2.0.md` is that of the frozen application and not the version 0.2.0 of the core.

| Document | Role |
| --- | --- |
| [HEDIT demo protocol run, 2026-10-02](hedit-demo-run-2026-10-02.md) | SZD conversion, output gate and recorded role proposals as workshop demo material |
| [Local SZD mapping closeout, 2026-09-19](szd-mapping-closeout-2026-09-19.md) | Recorded proposals, exact source mapping, page-level TEI drafts and the local editor handoff |
| [Editorial completion and evaluation, 2026-09-11](editorial-completion-2026-09-11.md) | Witnesses, entries, batch changes and project packages, with the September evaluation |
| [Knowledge consolidation, 2026-09-11](documentation-report-2026-09-11.md) | Reconciliation of the knowledge folder and compaction of the journal |
| [Wenzelsbibel workflow, 2026-09-11](wenzelsbibel-workflow-2026-09-11.md) | Initial specialisation, branch integration and findings on real sources |
| [Session close and re-entry, 2026-09-05](session-close-2026-09-05.md) | Development checkpoint |
| [Input and persistence refactoring, 2026-09-05](refactoring-status-2026-09-05.md) | Implementation and browser observations, among them the validator latency that led to the worker |
| [Documentation audit, 2026-09-05](documentation-audit-2026-09-05.md) | Markdown inventory, resolved contradictions and link checks |
| [Release plan of the frozen application](implementation-plan-0.2.0.md) | Release requirements and acceptance catalogue of the frozen application |
| [Workflows and adaptive interface](workflows-and-adaptive-ui-0.2.0.md) | User tasks, examples, genre distinctions and intended interface depth |
| [First implementation increment, 2026-09-05](implementation-status-2026-09-05.md) | Initial safety and starter changes |
| [Assessment baseline, 2026-09-05](project-assessment-2026-09-05.md) | Findings against the inspected baseline before implementation, kept as evidence and not as a list of present defects |
| [Frontend knowledge pilot, 2026-09-05](frontend-knowledge-pilot-2026-09-05.md) | Frontend architecture guidance applied to one feature, a filter of the Markup navigator, with its scripts under `frontend-knowledge-pilot/` |
| [Handoff, 2026-07-10](handoff-2026-07-10.md) | Branch, tooling and action state of that day |
| [Demo inspection, 2026-07-08](eval-2026-07-08-demo-sightcheck.md) | Source-browser observations and rights-local material |

A new report names the command, the runtime, the fixtures, the result of each check including skipped ones, and its limits.
