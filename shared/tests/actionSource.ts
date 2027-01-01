// Reads the rules' source for the wiki tests that check a page lists every action the rules treat a certain way.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { ActionType } from "../src/actions.ts";

/** A file under shared/src. */
export const src = (path: string) => readFileSync(fileURLToPath(new URL(`../src/${path}`, import.meta.url)), "utf8");

/**
 * Each action type's source, without comments, found through the registry's own imports in actions.ts: its file less the
 * other action classes in it, so shared helpers count for every action of the file.
 */
export function actionSource(): (type: ActionType) => string {
  const registry = src("actions.ts");
  const fileOf = new Map<string, string>();
  for (const [, names, file] of registry.matchAll(/import \{([^}]*)\} from "\.\/(actions\/\w+\.ts)"/g)) {
    for (const name of names!.split(",")) fileOf.set(name.trim().replace(/^type /, ""), file!);
  }
  const classes = new Map([...registry.matchAll(/^ {2}(\w+): new (\w+)\(/gm)].map(([, type, cls]) => [type!, cls!]));
  return (type) => {
    const file = fileOf.get(classes.get(type)!)!;
    const code = src(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    return code.replace(/^export class (\w+)[\s\S]*?^\}$/gm, (whole, name: string) => (name === classes.get(type) ? whole : ""));
  };
}
