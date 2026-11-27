import { createInterface } from "node:readline";
import { createReadStream } from "node:fs";

const reference = process.argv[2];
if (!reference || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(reference)) {
  console.error("Usage : node scripts/mission-diagnostics.mjs <référence UUID>");
  process.exitCode = 1;
} else {
  const marker = "OSR_SERVER_ERROR ";
  let found = false;
  try {
    const lines = createInterface({ input: createReadStream(".next/dev/logs/next-development.log") });
    for await (const line of lines) {
      let message;
      try {
        message = JSON.parse(line).message;
      } catch {
        continue;
      }
      if (typeof message !== "string" || !message.startsWith(marker)) continue;
      let entry;
      try {
        entry = JSON.parse(message.slice(marker.length));
      } catch {
        continue;
      }
      if (entry.reference !== reference) continue;
      const routes = [
        "/api/missions",
        "/api/session",
        "/api/workspace/control-center",
        "/api/integrations/google",
      ];
      if (!routes.includes(entry.route) ||
          typeof entry.operation !== "string" || !/^(GET|POST)( [a-z_]+)?$/.test(entry.operation) ||
          !["Error", "TypeError", "NonError"].includes(entry.type) ||
          typeof entry.timestamp !== "string" || !Number.isFinite(Date.parse(entry.timestamp)) ||
          (entry.code !== null && (typeof entry.code !== "string" ||
            !/^(?:[0-9A-Z]{5}|ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|EHOSTUNREACH)$/.test(entry.code)))) continue;
      console.log(JSON.stringify({
        reference, timestamp: entry.timestamp, route: entry.route,
        operation: entry.operation, type: entry.type, code: entry.code,
      }));
      found = true;
    }
    if (!found) {
      console.error("Référence absente du journal de développement accessible.");
      process.exitCode = 1;
    }
  } catch {
    console.error("Journal de développement inaccessible.");
    process.exitCode = 1;
  }
}
