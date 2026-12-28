// The config `npm run verify` runs `web`'s tests with (`tools/src/dev/verify.ts`): test files share their worker's
// modules instead of importing them again for each file, except the ones that can't. `npm test`, and so CI, doesn't use
// it, and keeps every file isolated.

import { globSync, readFileSync } from "node:fs";
import { mergeConfig } from "vitest/config";
import viteConfig from "./vite.config.ts";

/** Replacing or reloading a module works only if nothing in the worker has loaded it, and would leak to later files. */
const REPLACES_MODULES = /\bvi\.(mock|doMock|resetModules)\(/;

/** Other files that need modules of their own, and why. */
const ISOLATED: Record<string, string> = {
  "tests/hud/hunterDeath.test.tsx": "React picks its animation event names when it loads, so AnimationEvent must be defined before that",
};

/** Files that ask for a DOM. A shared worker is replaced whenever the next file needs another environment, so these run together. */
const NEEDS_DOM = /@vitest-environment jsdom/;

const source = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
const files = globSync("{src,tests}/**/*.test.{ts,tsx}", { cwd: import.meta.dirname }).map((f) => f.replaceAll("\\", "/"));
const isolated = files.filter((f) => f in ISOLATED || REPLACES_MODULES.test(source(f)));
const shared = files.filter((f) => !isolated.includes(f));
const sharedDom = shared.filter((f) => NEEDS_DOM.test(source(f)));
const sharedNode = shared.filter((f) => !sharedDom.includes(f));
const sharing = { isolate: false, setupFiles: ["tests/sharedWorker.setup.ts"] };

export default mergeConfig(viteConfig({ command: "serve", mode: "test" }), {
  test: {
    // Vitest runs projects in name order.
    projects: [
      { extends: true, test: { name: "isolated", include: isolated, isolate: true } },
      { extends: true, test: { name: "shared-dom", include: sharedDom, ...sharing } },
      { extends: true, test: { name: "shared-node", include: sharedNode, ...sharing } },
    ],
  },
});
