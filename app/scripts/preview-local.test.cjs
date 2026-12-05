/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const ts = require("typescript");

const filename = path.resolve(__dirname, "../preview/app/api/[...path]/route.ts");
const compiled = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const routeModule = new Module(filename, module);
routeModule.filename = filename;
routeModule.paths = module.paths;
routeModule._compile(compiled, filename);
const route = routeModule.exports;
const context = (path) => ({ params: Promise.resolve({ path: path.split("/") }) });

test("preview returns only fictional read data", async () => {
  const session = await route.GET(new Request("http://localhost/api/session"), context("session"));
  assert.equal(session.status, 200);
  assert.equal(session.headers.get("x-osr-preview"), "fictional-read-only");
  assert.equal((await session.json()).user.email, "demo@example.invalid");

  const mission = await route.GET(
    new Request("http://localhost/api/missions?workspaceId=demo-workspace&missionId=demo-mission&view=supervision"),
    context("missions"),
  );
  assert.equal(mission.status, 200);
  assert.equal((await mission.json()).tasks[0].status, "succeeded");
  const deliverables = await route.GET(
    new Request("http://localhost/api/missions?workspaceId=demo-workspace&missionId=demo-mission&view=deliverables"),
    context("missions"),
  );
  const examples = (await deliverables.json()).deliverables;
  assert.equal(examples.length, 3);
  assert.ok(examples.every((item) => item.title.startsWith("Exemple fictif") && !item.canReview));
  const list = await route.GET(new Request("http://localhost/api/missions?workspaceId=demo-workspace"), context("missions"));
  const missions = await list.json();
  assert.equal(missions.length, 3);
  for (const item of missions) {
    assert.match(item.objective, /Exemple fictif/);
    const details = await route.GET(
      new Request(`http://localhost/api/missions?workspaceId=demo-workspace&missionId=${item.id}&view=supervision`),
      context("missions"),
    );
    assert.equal(details.status, 200);
    assert.equal((await details.json()).mission.id, item.id);
  }
});

test("preview blocks real and unknown API requests and every mutation", async () => {
  for (const path of ["auth/session", "integrations/google", "business-brain", "internal/unknown"]) {
    assert.equal((await route.GET(new Request(`http://localhost/api/${path}`), context(path))).status, 403);
  }
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    assert.equal(route[method]().status, 403);
  }
  const wrongWorkspace = await route.GET(
    new Request("http://localhost/api/missions?workspaceId=other"),
    context("missions"),
  );
  assert.equal(wrongWorkspace.status, 403);
});

test("launcher rejects production", () => {
  const result = spawnSync(process.execPath, [path.join(__dirname, "preview-local.mjs")], {
    env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8",
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /réservée|développement/);
});
