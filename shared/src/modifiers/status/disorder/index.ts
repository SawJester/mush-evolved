import type { Modifier } from "../../../modifiers.ts";
import { agoraphobia_disorder } from "./agoraphobia_disorder.ts";
import { aquaphobia_disorder } from "./aquaphobia_disorder.ts";
import { depression_disorder } from "./depression_disorder.ts";
import { kinesiophobia_disorder } from "./kinesiophobia_disorder.ts";
import { kleptophobia_disorder } from "./kleptophobia_disorder.ts";
import { pyromania_disorder } from "./pyromania_disorder.ts";
import { scopophobia_disorder } from "./scopophobia_disorder.ts";
import { sud_disorder } from "./sud_disorder.ts";

/**
 * Disorder modifiers: one file per disorder in this folder, registered here under the disorder's id and spread into
 * `MODIFIERS` via `STATUS_MODIFIERS` (../index.ts).
 */
export const DISORDER_MODIFIERS: Record<string, Modifier> = {
  agoraphobia_disorder,
  aquaphobia_disorder,
  depression_disorder,
  kinesiophobia_disorder,
  kleptophobia_disorder,
  pyromania_disorder,
  scopophobia_disorder,
  sud_disorder,
};
