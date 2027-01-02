import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { userInfo } from "node:os";
import { defineConfig, type Plugin } from "vite";
import type { Plugin as VitestPlugin } from "vitest/config";
import react from "@vitejs/plugin-react";
import { shipMapEditor } from "../tools/src/editor/vitePlugin.ts";

// The dev server and `vite preview` forward the Worker's routes to wrangler, so
// the client is on one origin as in production: cookies just work, no CORS.
// Port from tools/src/dev (per worktree); locally Host is kept so the Worker sees
// this origin (cookie names carry the port). When MUSH2_API_TARGET points at a
// remote deployment (`npm run dev:staging` etc.), changeOrigin rewrites Host for it.
const remote = process.env.MUSH2_API_TARGET;
const worker = remote || `http://localhost:${process.env.MUSH2_SERVER_PORT ?? 8787}`;
const changeOrigin = Boolean(remote);
const proxy = {
  "/auth": { target: worker, changeOrigin },
  "/api": { target: worker, changeOrigin },
  "/parties": { target: worker, ws: true, changeOrigin },
};

/**
 * The build's `RULES_VERSION`, as the deploy script stamps it (tools/src/ops/deploy.ts passes it in): the commit, so a
 * replay frame recorded by another build gets a badge (#369). "dev" on the dev server, like the server's own default.
 * `--exclude '*'` keeps it a commit hash once release tags exist (#702).
 */
function rulesVersion(command: string): string {
  if (command === "serve") return "dev";
  if (process.env.RULES_VERSION) return process.env.RULES_VERSION;
  try {
    return execSync("git describe --exclude '*' --always --dirty --abbrev=40", { encoding: "utf8" }).trim();
  } catch {
    return "dev";
  }
}

/**
 * The release this build ships as (the release tag, which is also the GitHub Release's title), as the deploy script
 * stamps it (tools/src/ops/deploy.ts passes RELEASE_TAG for `--tag`). "" for any other build, including the dev server.
 */
function releaseTag(command: string): string {
  return command === "serve" ? "" : (process.env.RELEASE_TAG ?? "");
}

/**
 * The security headers a deployment sends, from the built `dist/_headers` (the game's `public/_headers` plus the wiki's
 * `/wiki/*` rule, written by wiki/scripts/headers.ts), applied per path as Cloudflare does, so `vite preview` sends them
 * too and a CSP break shows locally. Supports what that file uses: `/*`-style splat paths, and `! Name` to detach a
 * header an earlier rule set. Not the dev server: React's refresh preamble is an inline script.
 */
function staticHeaders(): Plugin {
  type Rule = { prefix: string; exact: boolean; set: [string, string][]; detach: string[] };
  const rules: Rule[] = [];
  return {
    name: "mush2-static-headers",
    configurePreviewServer(server) {
      const built = new URL("dist/_headers", import.meta.url);
      const file = existsSync(built) ? built : new URL("public/_headers", import.meta.url);
      for (const line of readFileSync(file, "utf8").split("\n")) {
        if (!line.trim() || line.startsWith("#")) continue;
        if (!/^\s/.test(line)) {
          const path = line.trim();
          rules.push({ prefix: path.replace(/\*$/, ""), exact: !path.endsWith("*"), set: [], detach: [] });
          continue;
        }
        const rule = rules.at(-1);
        if (!rule) continue;
        const text = line.trim();
        if (text.startsWith("!")) rule.detach.push(text.slice(1).trim());
        else {
          const colon = text.indexOf(":");
          rule.set.push([text.slice(0, colon).trim(), text.slice(colon + 1).trim()]);
        }
      }
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? "/").split("?")[0] ?? "/";
        for (const rule of rules) {
          if (rule.exact ? path !== rule.prefix : !path.startsWith(rule.prefix)) continue;
          for (const name of rule.detach) res.removeHeader(name);
          for (const [name, value] of rule.set) res.setHeader(name, value);
        }
        next();
      });
    },
  };
}

/**
 * Keeps files that list others with `import.meta.glob` out of the tests' `--fsModuleCache`: the cached code holds the
 * file list, so a new icon would stay missing until `assets.ts` itself changed. Vitest does this only for the plain
 * `import.meta.glob(`, not for the typed `import.meta.glob<string>(`.
 */
function uncachedGlobs(): VitestPlugin {
  return {
    name: "mush2-uncached-globs",
    configureVitest({ defineCacheKeyGenerator }) {
      defineCacheKeyGenerator(({ sourceCode }) => (sourceCode.includes("import.meta.glob") ? false : undefined));
    },
  };
}

export default defineConfig(({ command }) => ({
  // shipMapEditor: the ship map editor's save (dev server only; web/src/editor/).
  plugins: [react(), shipMapEditor(), staticHeaders(), uncachedGlobs()],
  // The OS username prefills the dev sign-in box (#287). Dev server only: a production build never embeds it.
  define: {
    __DEV_SIGN_IN_NAME__: JSON.stringify(command === "serve" ? userInfo().username : ""),
    __RULES_VERSION__: JSON.stringify(rulesVersion(command)),
    __RELEASE_TAG__: JSON.stringify(releaseTag(command)),
  },
  server: { proxy },
  preview: { proxy },
  build: {
    // Never inline Mush/ art as base64: 152 small item icons alone doubled the JS bundle.
    // Everything else keeps Vite's default (inline under 4 KB).
    assetsInlineLimit: (file) => (file.includes("/Mush/") ? false : undefined),
  },
}));
