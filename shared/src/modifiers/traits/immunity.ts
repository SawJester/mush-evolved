import type { Modifier } from "../../modifiers.ts";

// Chun's Immunity trait (owner, 2026-10-18; spores: 2026-12-28): she never converts, but carries the spores she
// receives, without limit, and can pass them on by STT or DTT. A pure marker with no hooks: `contaminate` and
// `passCarriedSpore` (infection.ts) and Transfer check for it. Shown as the public, permanent `immunity` status.
export const immunity: Modifier = {};
