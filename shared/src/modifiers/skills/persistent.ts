import type { Modifier } from "../../modifiers.ts";

// Skill "persistent" (Determined), reworked by the owner 2026-12-20: once a day, the free private action Determination
// (actions/become_determined.ts) gives the `determination` status, and the holder's next action with odds below 99% rolls
// at 99% (actions/action.ts `chance`, rules.ts `performAction`). The old faster failure streak (x1.5 a miss) is gone.
export const persistent: Modifier = {};
