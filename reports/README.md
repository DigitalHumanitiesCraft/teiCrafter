# Project reports

Use [knowledge/INDEX.md](../knowledge/INDEX.md) for current product and technical contracts. This directory holds plans, dated observations and working-state reports. A plan describes intended scope; a report certifies only the checks and environment it records.

## Current entry points

| Document | Role |
| --- | --- |
| [Conceptual model of the editor core](core-model-inventory-2026-12-16.md) | Assumptions of the core code, account book and corpus datasets, a measurement of the unchanged core with them, walk-throughs and derived packages, as evidence for the conceptual model in the architecture. |
| [HEDIT demo protocol run](hedit-demo-run-2026-10-02.md) | SZD conversion, editor output gate and recorded role proposals checked as workshop demo material; public-deployment limits of the examples. |
| [Local SZD mapping closeout](szd-mapping-closeout-2026-09-19.md) | Recorded proposals, exact source mapping, page-level TEI drafts and local editor handoff; bounded technical checks and remaining scholarly review. |
| [Editorial completion and evaluation](editorial-completion-2026-09-11.md) | Follow-up implementation of witnesses, entries, batch changes and persistent project packages; September evaluation. See the [letter and page index](../test/README.md#letter-and-page-index) for later regression checks. |
| [Knowledge consolidation](documentation-report-2026-09-11.md) | Complete knowledge-folder reconciliation, decision-journal compaction, process inbox and reproducible documentation checks. |
| [Wenzelsbibel workflow](wenzelsbibel-workflow-2026-09-11.md) | Initial specialization, branch integration and real-source findings before the editorial-completion follow-up. |
| [Session close and re-entry](session-close-2026-09-05.md) | Earlier development checkpoint; the editorial completion report supplies current implementation and verification evidence. |
| [Input and persistence refactoring](refactoring-status-2026-09-05.md) | Earlier implementation and browser observations, including the validator latency that prompted the worker investigation. |
| [Documentation audit](documentation-audit-2026-09-05.md) | Markdown inventory, resolved contradictions, preservation decisions and local link checks. |
| [0.2.0 implementation plan](implementation-plan-0.2.0.md) | Release requirements and acceptance catalogue; implementation status is recorded in the editorial completion report. |
| [Workflows and adaptive interface](workflows-and-adaptive-ui-0.2.0.md) | User tasks, examples, genre distinctions and intended interface depth. |

## Earlier evidence

| Document | Boundary |
| --- | --- |
| [First implementation increment, 2026-09-05](implementation-status-2026-09-05.md) | Initial safety and starter changes. Its toolchain failures and source-browser counts describe that earlier increment; the refactoring report supersedes their current status. |
| [Assessment baseline, 2026-09-05](project-assessment-2026-09-05.md) | Findings against the inspected baseline, before implementation. Findings are preserved as evidence, not a list of currently reproducible defects. |
| [Handoff, 2026-07-10](handoff-2026-07-10.md) | Historical branch, tooling and action state. Its paths and next steps are not current instructions. |
| [Demo inspection, 2026-07-08](eval-2026-07-08-demo-sightcheck.md) | Historical source-browser observations and rights-local material. |

Supporting scripts, JSON and images retain the date of their observation. `source-browser-check.config.mjs` is a diagnostic source-server configuration; the root Playwright configuration tests the built artifact. New verification outcomes should identify the command, runtime, fixture availability, pass/fail/skip status and limitations. Do not replace earlier failures with later passes.
