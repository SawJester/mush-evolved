// The Vitest config for `npm run test:seeds` (#408): run with `--root <workspace>`, it adds only the salting setup
// file, so the workspace's tests otherwise run as `npm test` runs them (neither `shared` nor `server` has a config).
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { setupFiles: [fileURLToPath(new URL("./setup.ts", import.meta.url))] },
});
