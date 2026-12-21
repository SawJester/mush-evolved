// `npm run dev`: wrangler plus Vite on this checkout's ports (see ports.ts).
// In the main checkout that is :8787 and :5173, as before.
// `--env <staging|test|production>` (`npm run dev:staging` etc.) runs Vite alone,
// proxying /api, /auth and /parties to that deployment's Worker (no local wrangler).

import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { adminBase, ENVS, isTarget, type Target } from "../ops/adminClient.ts";
import { devPorts, ensureDevVars } from "./ports.ts";

function parseEnv(argv: readonly string[]): Target {
  const idx = argv.indexOf("--env");
  if (idx === -1) return "dev";
  const value = argv[idx + 1];
  if (isTarget(value)) return value;
  console.error(`Unknown --env ${value ?? "(missing)"}; expected one of: ${ENVS.join(", ")}`);
  process.exit(1);
}

const env = parseEnv(process.argv.slice(2));
const p = devPorts();
const root = resolve(import.meta.dirname, "../../..");

const child =
  env === "dev"
    ? (() => {
        ensureDevVars();
        console.log(`dev: web http://localhost:${p.web}  server http://localhost:${p.server}${p.slot ? "  (worktree)" : ""}`);
        return spawn(
          "npx",
          [
            "concurrently",
            "-k",
            "-n",
            "server,web",
            "-c",
            "blue,green",
            `npm run dev -w server -- --port ${p.server} --inspector-port ${p.inspector}`,
            `npm run dev -w web -- --port ${p.web} --strictPort`,
          ],
          { stdio: "inherit", cwd: root, env: { ...process.env, MUSH2_SERVER_PORT: String(p.server) } },
        );
      })()
    : (() => {
        const target = adminBase(env);
        console.log(`dev:${env}: web http://localhost:${p.web}  proxy -> ${target}${p.slot ? "  (worktree)" : ""}`);
        return spawn("npm", ["run", "dev", "-w", "web", "--", "--port", String(p.web), "--strictPort"], {
          stdio: "inherit",
          cwd: root,
          env: { ...process.env, MUSH2_API_TARGET: target },
        });
      })();

child.on("exit", (code) => process.exit(code ?? 1));
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => child.kill(sig));
