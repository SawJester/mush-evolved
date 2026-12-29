---
name: rule
description: Add or change a game rule (actions, costs, visibility, win conditions, anything in shared/src/rules.ts). Enforces this project's loop - resolve every ambiguity with the user first, implement as pure code in shared, test it including hidden-information checks, verify end to end, and log the decision. Use whenever a request would change what players can do or see.
---

# Add or change a game rule

The rules are the core of the game and the place where hidden information can leak. Follow these steps in order.

## 1. Pin down the rule before writing code

CLAUDE.md: **do not invent game rules.** Before coding, list every question the request leaves open and ask them in **one** AskUserQuestion call (at most 4 questions, with concrete options). Typical gaps:

- **Numbers:** costs, caps, starting values, and whether they reset each cycle.
- **Who can do it:** which role, alive or dead, which room, any target requirements.
- **Who sees it:** public room history, private to the actor, or secret (witnessed). See the log helpers below.
- **Edge cases:** not enough AP/MP, the target leaves, the game is over.

Check the rule's GitHub issue and `docs/rules/rules-design.md` ("Decisions received") first, since they may already have the answer. Find the issue with `gh issue list --label rule-decision --search "<keyword>"` and read it, including comments, with `gh issue view <n> --comments` (the owner may answer there). Don't read `rules-design.md` whole: `grep -n -i "<keyword>" docs/rules/rules-design.md`, then read only the matching lines. The original game's values are in `Mush/data/*.ods` and `Mush/src/common/Gameplay.hx`; grep for the specific constant instead of opening them. The French wiki, eMushpedia, is searchable with `npm run wiki` (see the `wiki` skill). Use all of these as suggestions to offer, never as decisions.

Skip a question only if the user's message, CLAUDE.md, the issue (body or comments), or `docs/rules/rules-design.md` already answers it. An open checklist item in an issue body is a question, not an answer.

## 2. Implement in `shared`, purely

- Don't read `rules.ts` whole. Find where things live in `docs/code-map/<package>.md` (index: `docs/code-map/README.md`; or grep for `legalActions`, `applyAction`, `logPublic`, etc.) and read only those ranges. Open `modifiers.ts` and `protocol.ts` only when a step below needs them.
- `shared/src/rules.ts` and the modules next to it. No I/O, no clocks, no `Math.random`; randomness goes through the seeded RNG in state.
- New player-visible text (log lines, action labels, errors) goes through the `i18n` skill: don't hard-code English strings.
- State must stay plain JSON (it's persisted and cloned with JSON).
- **Numbers that items or skills might change** go through the modifier registry in `shared/src/modifiers.ts`: add a hook type to `Modifier`, fold it like `movementRules`, and compute the result in one function (like `moveCost`). Don't hard-code a value that the user says can vary.
- **Log entries:** use `logPublic(state, room, text)` (the room's history), `logPrivate(state, actor, text)` (only the actor ever sees it), or `logSecret(state, actor, text)` (room history only if another living player is in the room). Never push to `state.log` directly.
- **Actions are classes, one file each** in `shared/src/actions/` (`bond.ts`, `punch.ts`, ...), extending `Action` from `actions/action.ts` and registered in `ACTIONS` in `shared/src/actions.ts`. Copy a small one (`punch.ts`, `pick_skill.ts`) as the template. Declare its data shape (`export type XyzActionData = { type: "xyz"; target: string }`) and pass the constructor a check for each field (`super("xyz", { target: isString })`; the compiler requires one per field). Override `getCandidates` (what to offer), `validate` (a reason code, or null; the base `check` runs it and then the price check, so never override `check` or call `canAfford` yourself), `getCost` (free by default), and `apply` (mutates the already-cloned state). Optional: `getSuccessChance` (0 to 1; `applyAction` rolls it once with the seeded RNG and skips the roll at 1), `fail` (the effect when the roll fails; the cost stays paid), and `parse`, only for a shape a flat field list can't express (see `dismantle.ts`, `attack.ts`). Set `terminal = true` on an action done in a terminal's window. Use `peopleHere` from `action.ts` for "living others in my room".
- **Costs and odds come from `state.config`** (`getCost` returns `{ ap: state.config.xyz.cost.ap, mp: 0 }`), never from constants, so they stay tunable and the existing config-driven tests keep working.
- **What a new action touches:** its file in `actions/`, its entry in `ACTIONS` (`actions.ts`), its name in `ACTION_NAME_KEYS` (`web/src/i18n/names.ts`), its sample in `SAMPLES` (`shared/tests/protocol.test.ts`), its config, the en/fr/es locales, tests, and docs. The compiler flags a missing `ACTIONS`, `ACTION_NAME_KEYS` or `SAMPLES` entry. Everything else follows from the registry and the action's fields: the `Action` union (`actions.ts`), client-message parsing (`protocol.ts`, through the action's `parse`), legality and `applyAction`, walking up to the target (`actionTarget.ts`), and which panel shows it (`web/src/hud/targets.ts`). Free-form input like chat is not an `Action`: give it its own rules function, and have the server moderate it first.
- **Stored shape** (#384; the rules are in the header of `shared/src/normalizeState.ts`). A live game survives deploys: on load its snapshot runs through the upgrade steps and the normalizers, then continues. So:
  - **A new field** (in `GameState`, a nested struct, or `ConfigOverrides`; required or optional) gets a default in its normalizer with `added(raw, key, default)`, chosen for a game already in progress, from the game's own data or `ctx.config`, never from a fresh game; a new `next*` counter is rebuilt from its data. No `STATE_VERSION` change. The compiler flags a normalizer that doesn't list the field (`AllKeys`). Never use `??` in that file: it would turn a stored `null` into the default.
  - **A new struct** gets its own normalizer, called from its parent. **A union** stored in the state carries a `kind`/`type` discriminant and its normalizer is a `switch` with the exhaustiveness check, so a new variant gets a case. Add a sample for a new variant to the union round trip in `shared/tests/normalizeState.test.ts`.
  - **A removal, a rename, a move, a changed type or meaning, a renamed or removed registry id, or a change to what `resolveConfig` derives from an override key** bumps `STATE_VERSION` and adds an `upgradeTo<N>` step to `UPGRADE_STEPS` (`shared/src/upgradeSteps.ts`) that rewrites the old shape, declaring its `paths` and `ids`. Always, even when no test asks: a field added after the fixtures were taken isn't in them. Tell the user: a breaking step must land in a deploy of its own (`docs/ops/deploy.md`).
  - **Registry keys** (`ITEM_TYPES`, `SKILLS`, `MODIFIERS`, statuses, rooms, log keys, ...) are permanent internal ids. To change what players see, edit `names.*.json` and the locales, not the id.
  - `GameConfig` isn't stored with the game (a live game resolves it from `DEFAULT_CONFIG` and its overrides on each load), so a new or changed config knob needs nothing. `state.config` is read-only; state a rule changes goes in `GameState`. The action queue is dropped on load, so a changed `Action` shape needs no step.
  - `server/tests/storedRooms.test.ts` fails when a stored value is lost on load, a registry id is gone, or a nested struct is copied without its normalizer, against the committed fixtures (never refreshed) and a game generated at test time. Ending every live game on purpose (raising `MIN_STATE_VERSION`) is the owner's call; ask.

## 3. Test it

In `shared/tests/<feature>.test.ts`:

- Use the helpers in `shared/tests/support.ts` (`makeSeats`, `player`, `must`, `mustApply`, `nextCycle`, `nextDay`, `offered`, `option`, `costOf`) rather than copying them or reading view fields directly, so an API change is fixed there once. Scenario setup (`ship()`) stays in the test file.
- Pin the confirmed numbers once, in one test that checks the config against the literals (`expect([cost.ap, effect.hp]).toEqual([2, 3])`). Everywhere else, derive from config (`config.startAp - config.heal.cost.apOther`), so retuning a number breaks one test, not every test that happens to pay that cost.
- The happy path, each limit or edge case from step 1, and "illegal action leaves state unchanged".
- **Hidden information:** whenever `PlayerView` or the log changes, extend the `viewFor` tests to show that other players' roles, other rooms' history, and private entries do not appear in anyone else's view. A new state field must also be listed in `shared/tests/leakFields.ts` (the tests fail until it is), with a sentinel in `shared/tests/leaks.test.ts` when its value can be made unique. This is the project's most important architecture rule.
- **Replays (#167):** a new `Input` type, or a new kind of state change the server drives (a timer, a schedule), goes through `applyInput` and gets generated in `randomInput` in `shared/tests/replay.test.ts`, with its type in that test's list. The same goes for a new source of randomness: it must come from the seeded RNG in state, or the replay test diverges. Nothing may write `GameState` outside `applyInput` (the server's `stampEntries` is the one exception, and `rebuildGame` repeats it).
- While iterating, run only what you need: `npm test -w shared -- rules.test.ts -t "name"`. Run `npm run verify` once, at the end.

## 4. Check it end to end

- If the client needs to show something new, add it to `PlayerView` in `viewFor` (the only place hidden info is stripped), then render it. Components never compute legality; they use `view.actions`.
- Make sure `WanderBot` (`server/src/bots.ts`) still acts legally.
- The action must be reachable on a phone too. Actions aimed at a target go through `optionsOn` in `web/src/hud/targets.ts`, so they appear in both the Inspect panel and the phone peek bar; their label is `names.action`. Anything else needs a deliberate place in the phone layout (never hover- or double-click-only).
- For a UI change, mention that the `play` skill is available; run it only if the user asks.

## 5. Record it

- `docs/rules/implemented-rules.md`: add or update the rule's bullet; `docs/code-map/<package>.md`: add a line for any new file. In `CLAUDE.md`, update "Open decisions" only if one was settled.
- `docs/rules/changes-from-emush.md`: update when a change adds, modifies or removes a **significant, player-facing** difference from eMush. Use the `emush-changes` skill: it says what belongs there and how to word it.
- `docs/rules/rules-design.md`: add the decision to "Decisions received". Grep for the line and use `Edit`; don't re-read the file.
- The GitHub issue: handled by the `wrap-up` skill (tick answered questions, close or comment).
- `docs/process/ai-workflow/<YYYY-MM>.md` (this month's file): a dated entry with the decision, who decided it, what worked, and anything that needed correction. Only ever append with `cat >>`, and never read the file first (it is large); do not rewrite existing entries.
