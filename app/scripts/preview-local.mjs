import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const preview = join(app, "preview");
if (process.env.NODE_ENV && process.env.NODE_ENV !== "development") {
  throw new Error("La prévisualisation ne peut être lancée qu'en développement.");
}
for (const name of [".env", ".env.local", ".env.development", ".env.development.local"]) {
  if (existsSync(join(preview, name))) {
    throw new Error(`Prévisualisation refusée : ${name} ne doit pas exister dans app/preview.`);
  }
}
const env = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: process.env.HOME ?? "/tmp",
  NODE_ENV: "development",
  NEXT_TELEMETRY_DISABLED: "1",
};
const child = spawn(process.execPath, [
  join(app, "node_modules/next/dist/bin/next"),
  "dev", preview, "--webpack", "--hostname", "127.0.0.1", "--port", "3000",
], { cwd: preview, env, stdio: "inherit" });
let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    child.kill(signal);
  });
}
child.on("error", (error) => {
  console.error("Impossible de démarrer la prévisualisation :", error.message);
  process.exitCode = 1;
});
child.on("exit", (code, signal) => {
  process.exitCode = signal === "SIGINT" ? 130 : code ?? 1;
});
