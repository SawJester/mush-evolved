---
name: housekeeping
description: Run the housekeeping scan (npm run housekeeping), judge its top candidates as real problems or noise, and write a short ranked report - what, why it matters, effort, first step - noting what is new since the last run. Report only; never fixes anything. Offers to file the items the owner picks as GitHub issues. Use only when the owner types /housekeeping.
disable-model-invocation: true
---

# Housekeeping report

The scan finds candidates; you judge them. **Never fix anything in this skill**, not even a one-line doc edit. The
output is a report and, if the owner asks, issues.

Do the judging inline (owner preference: no forked review subagents). Only for an unusually long list (more than
about 15 candidates left after the noise rules) suggest a fan-out and ask first.

## 1. Run the scan

```bash
npm run housekeeping -- --top 30
```

About 6s. For more of one section, rerun with `--top 60` or `--json` and filter; don't read the whole JSON into
context.

## 2. Drop known noise before judging

Skip these without reading anything. They are expected and were judged once already.

### Hotspots

- A hotspot is a prompt, not a finding. Size or commit count alone is never an item.
- Long CSS files (`web/src/styles/*.css`, `web/src/hud/*.css`), data tables (`web/src/art/assets.ts`,
  `web/src/i18n/names.ts`, `shared/src/types/config.ts`) and `shared/src/config.ts` (small, touched by every rule
  change) are fine.
- Only raise a hotspot if reading it shows a concrete, nameable problem: two unrelated concerns that could be split
  along an obvious seam, a function far too long to follow, or duplicated logic. Name the seam.

### Docs

- `docs/rules/rules-design.md` and `docs/assets/mush-assets.md` name eMush and original-game things on purpose
  (`RetrieveOxygen`, `src/common`, `DataAction`, ...). Skip their identifiers and paths.
- `index.json` and `moderation.json` are R2 object names, not repo files (any doc).
- The `play` skill's screenshot names (`01-game.png`, `m05-inventory.png`, ...) are output files.
- `docs/assets/design-catalog.md`, `docs/assets/tab-icons.md` and the `asset` skill name files inside `Mush/` by
  short or ranged names (`sensor01–04.png`). Skip.
- Drift alone ("N commits to files it names since") is not a finding, especially for skills, `CLAUDE.md` and
  `docs/code-map/README.md`, which name the busiest files. Only judge a doc that also has missing names.
- `docs/plans/archive/**` is history; stale names there are fine.

### TODOs

- `tools/src/housekeeping/*` counts its own marker regex and comments. Skip.
- `TODO(preview)` in `web/src/hud/ChatInput.tsx` is a deliberate stub.

### Knip

- `server/src/bots/goals/repairPilgred.ts` is unused on purpose (owner, 2026-11-01; comment in
  `server/src/bots/goals/index.ts`).
- Unused exports and types are usually named constants or shapes that are fine to export. Lowest priority; group
  them as one item at most ("N unused exports, mostly constants") unless a whole module's exports are dead.
- `ITRACKIE_MIN_REM = DEFAULT_ITRACKIE_REM` style duplicates may be intentional aliases; check the use sites before
  raising.

If you find new noise while judging, say so in the report and propose a line for this list (the owner decides).

## 3. Pick and judge

Pick the top 5 to 8 candidates across all sections, favouring things that can mislead a future session or break a
build (a doc naming a function that no longer exists, an undeclared dependency) over cosmetic ones.

For each, read just enough to decide:

- A missing identifier or path: `git log -S'<name>' --oneline -3` to see whether it was renamed or removed, and
  `grep -rn` for the new name.
- A dead file: check `git log -1 --format='%h %ar %s' -- <file>` and grep for references, including dynamic ones
  (`import.meta.glob`, npm scripts, skills, docs).
- A hotspot: skim its outline (`grep -n '^export'`), not the whole file.

Verdicts: **real** (worth an item) or **noise** (drop it, and add it to the noise proposals if it will recur).

## Exclusions

- Never read `reference/**` (denied); use `npm run emush`.
- Never read `ship-art.json` or `ship-map.json`; use `npm run layout-query`.
- Don't open `Mush/` art.
- Never read a month of the AI diary (`docs/process/ai-workflow/<YYYY-MM>.md`) whole; `grep` the folder if you must.
- Ignore `docs/scratchpad/` except the last report below.

## 4. Report

Print to the terminal, ranked most useful first:

```text
## Housekeeping 2026-12-20

1. [new] Missing dependency: tools/tests/ops/releaseInfo.test.ts imports github-slugger, not in tools/package.json.
   Why: works only because another package hoists it; a clean install of tools alone fails.
   Effort: S. First step: add github-slugger to tools devDependencies (ask first: it's a dependency change).
2. [again x3] ...

Dropped as noise: 4 (proposed for the noise list: ...)
```

Every item names a file, says why it matters in one line, gives effort (S: under an hour, M: a session, L: needs
its own issue or a split) and a concrete first step. Mark each `[new]`, `[again xN]` or, under a separate heading,
list items from the last report that are now gone ("Fixed since last run").

Then save the report (the numbered items only, with their counts) to `docs/scratchpad/housekeeping-last.md`,
overwriting the previous one. Read that file at the start of the next run to fill in the markers. It is untracked
on purpose; don't commit it.

## 5. Offer issues

End with one question: which items, if any, should become GitHub issues. File only the ones the owner names.

Each issue follows CLAUDE.md: an **Invariants** section first, with the acceptance criteria as behaviour ("No doc
under `docs/code-map/` names an identifier that doesn't exist in the code"), then an "Implementation sketch" heading
saying it was the plan at time of writing. Keep each small enough for one session. Add the `needs-staging` label.
Link every issue you mention as `[#N](https://github.com/nearbear/mush-evolved/issues/N)`.
