@AGENTS.md

# Claude Code

- Load the skill `writing-style` before prose, `web-style` before frontend work and `promptotyping` before work in `knowledge/`, and name the skill in every brief to a subagent.
- A package that changes where or when the editor writes is read by a subagent with a fresh context before its commit, and its findings are checked against the files ([plan](knowledge/plan.md#how-a-work-package-proceeds)).
- teiCrafter is edited directly as a lane of the operator's research lab. Work in sibling repositories (szd-htr, zbz-ocr-tei) goes out as orders and is never edited from here. szd-teiCrafter receives a change of the core as a new copy of the core, hersch-teiCrafter follows after version 1.0 by agreement with its team, and wenzelsbibel-teiCrafter becomes an edition of the core once the core carries its abilities (operator, 2026-12-17). teiCrafter is an independent tool and no module of EditionCrafter.
- Securing is decoupled from approval. Commits to this lane's own paths push to main on their own, except the push rule for `docs/` in AGENTS.md, and tags and releases stay with the operator.
- The operator's private vault holds the research steering (milestone register, backlog, paper material), and none of it enters this repository.
