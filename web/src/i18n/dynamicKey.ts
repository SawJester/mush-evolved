import type { SelectorKey } from "i18next";

/**
 * Explicit escape hatch for genuinely dynamic translation keys (such as server error codes or
 * runtime-assembled keys) that cannot be expressed as a typed selector.
 * Prefer `t(($) => $.group[typedKey])` whenever the key's type is known.
 */
export const dynamicKey = (key: string): SelectorKey => key as SelectorKey;
