import type { Modifier } from "../../modifiers.ts";
import { antisocial } from "./antisocial.ts";
import { chronic_vertigo } from "./chronic_vertigo.ts";
import { first_time } from "./first_time.ts";
import { germaphobe } from "./germaphobe.ts";
import { hyperactive } from "./hyperactive.ts";
import { immunity } from "./immunity.ts";
import { mankind_only_hope } from "./mankind_only_hope.ts";
import { pacifist } from "./pacifist.ts";
import { wheelchair } from "./wheelchair.ts";

/**
 * Character trait modifiers: one file per trait in this folder, registered here under the trait's id and spread into
 * `MODIFIERS` (modifiers.ts).
 */
export const TRAIT_MODIFIERS: Record<string, Modifier> = {
  antisocial,
  chronic_vertigo,
  first_time,
  germaphobe,
  hyperactive,
  immunity,
  mankind_only_hope,
  pacifist,
  wheelchair,
};
