// The game catalog with the rules' numbers filled in (#801). A module of its own so index.ts loads it, and the config
// behind it, together with `game.json` instead of at startup.
import { DEFAULT_CONFIG, fillEffectText } from "@mush2/shared";

export const fillGameText = (catalog: Record<string, unknown>, locale: string): Record<string, unknown> => fillEffectText(catalog, locale, DEFAULT_CONFIG);
