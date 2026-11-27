import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { test } from "node:test";
import postgres from "postgres";
import { authorizeConfiguredDatabaseTarget } from "../../../scripts/db-target-guard.cjs";

const databaseUrl = process.env.TEST_DATABASE_URL;
const authorizedDatabaseTarget = databaseUrl
  ? authorizeConfiguredDatabaseTarget("TEST_DATABASE_URL")
  : undefined;
const baseURL = process.env.TEST_MISSION_API_URL;
const secret = process.env.TEST_MISSION_API_SECRET;

function assertLocalTestURL(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("The mission API integration test requires a valid local URL.");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  ) {
    throw new Error("The mission API integration test requires a local server.");
  }
}

if ((baseURL || secret) && !(databaseUrl && baseURL && secret)) {
  throw new Error("TEST_DATABASE_URL, TEST_MISSION_API_URL et TEST_MISSION_API_SECRET sont requis pour le test API.");
}
if (baseURL) assertLocalTestURL(baseURL);

test("l'API des missions applique les permissions et persiste le cycle complet", {
  skip: !(databaseUrl && baseURL && secret),
}, async () => {
  assert.ok(databaseUrl && baseURL && secret);
  assert.ok(authorizedDatabaseTarget);
  const db = postgres(authorizedDatabaseTarget.connectionString, {
    max: 1,
    prepare: false,
    ssl: authorizedDatabaseTarget.ssl,
  });
  const owner = randomUUID();
  const validator = randomUUID();
  const outsider = randomUUID();
  const tenant = randomUUID();
  const otherTenant = randomUUID();
  const workspace = randomUUID();
  const suffix = randomUUID();
  const tokens = [randomUUID(), randomUUID(), randomUUID()];

  function cookie(index: number, activeTenant = tenant) {
    const signature = createHmac("sha256", secret!).update(tokens[index]).digest("base64");
    const signedToken = encodeURIComponent(`${tokens[index]}.${signature}`);
    return `osr_ai.session_token=${signedToken}; __Secure-osr_ai.session_token=${signedToken}; osr_active_tenant=${activeTenant}`;
  }
  async function call(index: number | null, body?: Record<string, unknown>, activeTenant = tenant, missionId?: string, view?: string) {
    const url = new URL("/api/missions", baseURL);
    if (!body) {
      url.searchParams.set("workspaceId", workspace);
      if (missionId) url.searchParams.set("missionId", missionId);
      if (view) url.searchParams.set("view", view);
    }
    return fetch(url, {
      method: body ? "POST" : "GET",
      headers: {
        ...(index === null ? {} : { cookie: cookie(index, activeTenant) }),
        ...(body ? { origin: baseURL!, "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify({ workspaceId: workspace, ...body }) : undefined,
    });
  }

  try {
    for (const [index, id] of [owner, validator, outsider].entries()) {
      await db`insert into users (id, email, name, email_verified) values (${id}, ${`${suffix}-${index}@example.test`}, ${"Mission test"}, true)`;
      await db`insert into auth_sessions (id, token, user_id, expires_at) values (${randomUUID()}, ${tokens[index]}, ${id}, now() + interval '1 hour')`;
    }
    for (const [tenantId, userId] of [[tenant, owner], [otherTenant, outsider]]) {
      await db.begin(async (tx) => {
        await tx`select set_config('app.tenant_id', ${tenantId}, true), set_config('app.user_id', ${userId}, true)`;
        await tx`insert into tenants (id, name, slug) values (${tenantId}, 'Mission test', ${tenantId})`;
        await tx`insert into tenant_memberships (tenant_id, user_id, role) values (${tenantId}, ${userId}, 'owner')`;
      });
    }
    await db.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenant}, true), set_config('app.user_id', ${validator}, true)`;
      await tx`insert into tenant_memberships (tenant_id, user_id, role) values (${tenant}, ${validator}, 'member')`;
    });
    await db.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenant}, true), set_config('app.user_id', ${owner}, true), set_config('app.tenant_membership_verified', 'true', true)`;
      await tx`insert into workspaces (id, tenant_id, name, slug) values (${workspace}, ${tenant}, 'Mission test', 'mission-test')`;
    });

    const sessionURL = new URL("/api/session", baseURL);
    assert.equal((await fetch(sessionURL)).status, 401);
    const invalidSession = await fetch(sessionURL, {
      headers: { cookie: "osr_ai.session_token=invalid; __Secure-osr_ai.session_token=invalid" },
    });
    assert.equal(invalidSession.status, 401);
    const session = await fetch(sessionURL, { headers: { cookie: cookie(0) } });
    assert.equal(session.status, 200);
    const sessionBody = await session.json() as {
      activeTenantId: string | null;
      workspaces: { id: string; name: string }[];
    };
    assert.equal(sessionBody.activeTenantId, tenant);
    assert.deepEqual(sessionBody.workspaces, [{ id: workspace, name: "Mission test" }]);
    const noActiveSession = await fetch(sessionURL, {
      headers: { cookie: cookie(0).split(";").slice(0, 2).join(";") },
    });
    assert.equal(noActiveSession.status, 200);
    const noActiveBody = await noActiveSession.json() as {
      activeTenantId: string | null;
      workspaces: unknown[];
    };
    assert.equal(noActiveBody.activeTenantId, null);
    assert.deepEqual(noActiveBody.workspaces, []);
    const foreignSession = await fetch(sessionURL, {
      headers: { cookie: cookie(0, otherTenant) },
    });
    assert.equal(foreignSession.status, 200);
    const foreignBody = await foreignSession.json() as {
      activeTenantId: string | null;
      workspaces: unknown[];
    };
    assert.equal(foreignBody.activeTenantId, null);
    assert.deepEqual(foreignBody.workspaces, []);

    assert.equal((await call(null)).status, 401);
    const wrongOrigin = await fetch(new URL("/api/missions", baseURL), {
      method: "POST",
      headers: { cookie: cookie(0), origin: "https://example.test", "content-type": "application/json" },
      body: JSON.stringify({ action: "create", workspaceId: workspace, request: "x", objective: "y" }),
    });
    assert.equal(wrongOrigin.status, 403);
    const creation = { action: "create", request: "Demande du dirigeant", objective: "Objectif" };
    assert.equal((await call(1, creation)).status, 403);
    if (process.env.TEST_MOCK_OPENAI_PLAN === "true") {
      const endpoint = new URL(baseURL);
      if (!["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname)) {
        throw new Error("Le test de planification simulée exige une API locale.");
      }
      const planned = await call(0, { action: "plan", request: "Mission synthétique marketing et contenu." });
      assert.equal(planned.status, 201, await planned.clone().text());
      const plan = await planned.json() as {
        mission: { id: string; lifecycle: string };
        tasks: { id: string; assignedAgentId: string }[];
        plan: { analysisMethod: string };
      };
      assert.equal(plan.plan.analysisMethod, "external-engine");
      assert.equal(plan.mission.lifecycle, "draft");
      assert.equal(plan.tasks.length, 3);
      const plannedView = await call(0, undefined, tenant, plan.mission.id);
      assert.equal(plannedView.status, 200);
      const saved = await plannedView.json() as {
        dependencies: Array<{ taskId: string; dependsOnTaskId: string }>;
      };
      assert.deepEqual(new Set(saved.dependencies.filter((item) => item.taskId === plan.tasks[2].id)
        .map((item) => item.dependsOnTaskId)), new Set(plan.tasks.slice(0, 2).map((task) => task.id)));

      const manualMission = await call(0, { action: "create", request: "Mission manuelle fictive", objective: "Résultat fictif" });
      assert.equal(manualMission.status, 201);
      const manualId = (await manualMission.json() as { id: string }).id;
      const manual = (index: number | null, data: Record<string, unknown>, activeTenant = tenant) =>
        call(index, { missionId: manualId, ...data }, activeTenant);
      const specialistResponse = await manual(0, { action: "add_task", description: "Analyse fictive", agentId: "marketing-seo" });
      const jarvisResponse = await manual(0, { action: "add_task", description: "Coordination fictive", agentId: "jarvis" });
      assert.equal(specialistResponse.status, 201);
      assert.equal(jarvisResponse.status, 201);
      const specialist = await specialistResponse.json() as { id: string; assignedAgentId: string };
      const jarvis = await jarvisResponse.json() as { id: string; assignedAgentId: string };
      for (const status of ["assigned", "in_progress"]) {
        assert.equal((await manual(0, { action: "transition", status })).status, 200);
      }
      const key = randomUUID();
      const execution = { action: "execute_task", taskId: specialist.id, idempotencyKey: key };
      const missionRunCount = async () => {
        const [row] = await db.begin(async (tx) => {
          await tx`select set_config('app.tenant_id', ${tenant}, true), set_config('app.user_id', ${owner}, true), set_config('app.tenant_membership_verified', 'true', true)`;
          return tx`select count(*)::int as count from agent_runs where mission_id = ${manualId}`;
        });
        return row.count as number;
      };
      assert.equal((await manual(null, execution)).status, 401);
      assert.equal(await missionRunCount(), 0);
      assert.equal((await manual(0, execution)).status, 403);
      assert.equal((await manual(1, execution)).status, 403);
      assert.equal((await manual(2, execution, otherTenant)).status, 403);
      assert.equal(await missionRunCount(), 0);
      for (const forged of [
        { agentId: "jarvis" }, { tenantId: otherTenant }, { actorUserId: owner },
        { executionIdentity: { agentId: jarvis.assignedAgentId, runId: randomUUID() } },
        { runId: randomUUID() }, { role: "owner", permissions: ["execute_task"] },
      ]) {
        assert.equal((await manual(0, { ...execution, ...forged })).status, 400);
        assert.equal(await missionRunCount(), 0);
      }
      const [before] = await db.begin(async (tx) => {
        await tx`select set_config('app.tenant_id', ${tenant}, true), set_config('app.user_id', ${owner}, true), set_config('app.tenant_membership_verified', 'true', true)`;
        return tx`select count(*)::int as count from agent_runs where mission_id = ${manualId}`;
      });
      assert.equal(before.count, 0);
      let specialistExecutionGrant = "";
      for (const agent of [specialist, jarvis]) {
        for (const permission of ["read_mission", "execute_task", "prepare_contribution"]) {
          const granted = await manual(0, {
            action: "grant_agent_capability", beneficiaryAgentId: agent.assignedAgentId, permission,
          });
          assert.equal(granted.status, 201);
          const grant = await granted.json() as { id: string };
          if (agent === specialist && permission === "execute_task") specialistExecutionGrant = grant.id;
        }
      }
      assert.ok(specialistExecutionGrant);
      assert.equal((await manual(0, { action: "revoke_agent_capability", grantId: specialistExecutionGrant })).status, 200);
      assert.equal((await manual(0, execution)).status, 403);
      assert.equal((await manual(0, { ...execution, agentId: "jarvis" })).status, 400);
      const [afterRevocation] = await db.begin(async (tx) => {
        await tx`select set_config('app.tenant_id', ${tenant}, true), set_config('app.user_id', ${owner}, true), set_config('app.tenant_membership_verified', 'true', true)`;
        return tx`select count(*)::int as count from agent_runs where mission_id = ${manualId}`;
      });
      assert.equal(afterRevocation.count, 0);
      assert.equal((await manual(0, {
        action: "grant_agent_capability", beneficiaryAgentId: specialist.assignedAgentId, permission: "execute_task",
      })).status, 201);
      const deniedJarvis = await manual(0, { action: "execute_task", taskId: jarvis.id, idempotencyKey: randomUUID() });
      assert.equal(deniedJarvis.status, 409);
      const jarvisView = await (await call(0, undefined, tenant, manualId, "supervision")).json() as {
        tasks: { id: string; status: string; runs: unknown[]; agent: { id?: string } }[];
      };
      const jarvisTask = jarvisView.tasks.find((item) => item.id === jarvis.id);
      assert.equal(jarvisTask?.status, "pending");
      assert.equal(jarvisTask?.runs.length, 0);
      assert.equal(jarvisTask?.agent.id, jarvis.assignedAgentId);
      const executed = await manual(0, execution);
      assert.equal(executed.status, 200, await executed.clone().text());
      const run = await executed.json() as { runId: string; status: string; idempotentReplay: boolean };
      assert.equal(run.status, "succeeded");
      assert.equal(run.idempotentReplay, false);
      const [storedRun] = await db.begin(async (tx) => {
        await tx`select set_config('app.tenant_id', ${tenant}, true), set_config('app.user_id', ${owner}, true), set_config('app.tenant_membership_verified', 'true', true)`;
        return tx`select requested_by_user_id, workspace_agent_id from agent_runs where id = ${run.runId}`;
      });
      assert.equal(storedRun.requested_by_user_id, owner);
      assert.equal(storedRun.workspace_agent_id, specialist.assignedAgentId);
      assert.equal((await manual(0, { ...execution, runId: run.runId })).status, 400);
      const replay = await manual(0, execution);
      assert.equal(replay.status, 200);
      assert.deepEqual(await replay.json(), { runId: run.runId, status: "succeeded", idempotentReplay: true });
      assert.equal((await manual(0, { ...execution, idempotencyKey: randomUUID() })).status, 409);
      const afterExecution = await (await call(0, undefined, tenant, manualId, "supervision")).json() as {
        tasks: { id: string; status: string; runs: { resultAvailable: boolean }[] }[];
      };
      const completedTask = afterExecution.tasks.find((item) => item.id === specialist.id);
      assert.equal(completedTask?.status, "succeeded");
      assert.equal(completedTask?.runs.length, 1);
      assert.equal(completedTask?.runs[0].resultAvailable, true);
    }
    const created = await call(0, creation);
    assert.equal(created.status, 201, await created.clone().text());
    const { id: missionId } = await created.json() as { id: string };
    await db.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenant}, true), set_config('app.user_id', ${owner}, true), set_config('app.tenant_membership_verified', 'true', true)`;
      await tx`update missions set result = '{"private":"OSR-PRIVATE-LEGACY-RESULT"}'::jsonb where id = ${missionId}`;
    });
    const action = (index: number, data: Record<string, unknown>) => call(index, { missionId, ...data });
    assert.equal((await call(1, undefined, tenant, missionId)).status, 403);
    assert.equal((await call(2, undefined, otherTenant, missionId)).status, 403);
    assert.equal((await call(2, undefined, otherTenant, missionId, "deliverables")).status, 403);
    assert.equal((await call(null, undefined, tenant, missionId, "deliverables")).status, 401);
    assert.equal((await action(0, { action: "transition", status: "delivered" })).status, 409);

    const task = await action(0, { action: "add_task", description: "Analyse", agentId: "marketing-seo" });
    assert.equal(task.status, 201);
    const { id: taskId } = await task.json() as { id: string };
    const persistedOutput = {
      summary: "OSR-PRIVATE-AGENT-OUTPUT",
      workDone: ["Analyse simulée."],
      conclusions: ["Conclusion simulée."],
      recommendations: ["À valider."],
      deliverables: [{ title: "Résultat", content: "Contenu privé du spécialiste." }],
      missingInformation: [],
      blockers: [],
      approvalsRequired: [],
    };
    const agentDeliverableId = randomUUID();
    const agentVersionId = randomUUID();
    const agentResource = await db.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenant}, true), set_config('app.user_id', ${owner}, true), set_config('app.tenant_membership_verified', 'true', true)`;
      const [agent] = await tx`select id from workspace_agents where tenant_id = ${tenant} and workspace_id = ${workspace} and profile_key = 'marketing-seo'`;
      const [run] = await tx`
        insert into agent_runs (tenant_id, workspace_id, mission_id, task_id, workspace_agent_id, status, attempt, output, completed_at)
        values (${tenant}, ${workspace}, ${missionId}, ${taskId}, ${agent.id}, 'succeeded', 1, ${JSON.stringify(persistedOutput)}::jsonb, now())
        returning id
      `;
      await tx`
        insert into mission_deliverables (id, tenant_id, workspace_id, mission_id, task_id, title, required, status)
        values (${agentDeliverableId}, ${tenant}, ${workspace}, ${missionId}, ${taskId}, 'OSR-PRIVATE-AGENT-TITLE', false, 'submitted')
      `;
      await tx`
        insert into mission_deliverable_versions
          (id, tenant_id, workspace_id, mission_id, deliverable_id, version, content, submitted_by_agent_run_id)
        values (${agentVersionId}, ${tenant}, ${workspace}, ${missionId}, ${agentDeliverableId}, 1, 'OSR-PRIVATE-AGENT-DELIVERABLE', ${run.id})
      `;
      return { agentId: agent.id as string, runId: run.id as string };
    });
    const [legacyAgentRun] = await db.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenant}, true), set_config('app.user_id', ${owner}, true), set_config('app.tenant_membership_verified', 'true', true)`;
      return tx`select requested_by_user_id, output from agent_runs where id = ${agentResource.runId}`;
    });
    assert.equal(legacyAgentRun.requested_by_user_id, null);
    assert.deepEqual(
      typeof legacyAgentRun.output === "string" ? JSON.parse(legacyAgentRun.output) : legacyAgentRun.output,
      persistedOutput,
    );
    const ownerSupervisionResponse = await call(0, undefined, tenant, missionId, "supervision");
    assert.equal(ownerSupervisionResponse.status, 200);
    const ownerSupervision = await ownerSupervisionResponse.text();
    assert.match(ownerSupervision, /"resultAvailable":true/);
    assert.equal(ownerSupervision.includes("OSR-PRIVATE-AGENT-OUTPUT"), false);
    assert.equal(ownerSupervision.includes("Contenu privé du spécialiste."), false);
    assert.equal((await call(2, undefined, otherTenant, missionId, "supervision")).status, 403);
    for (const status of ["assigned", "in_progress"]) {
      assert.equal((await action(0, { action: "transition", status })).status, 200);
    }
    const ids: string[] = [];
    const humanVersionIds: string[] = [];
    for (const title of ["Premier", "Second"]) {
      const response = await action(0, { action: "create_deliverable", title, required: true });
      assert.equal(response.status, 201);
      ids.push((await response.json() as { id: string }).id);
      const submitted = await action(0, { action: "submit_deliverable", deliverableId: ids.at(-1), content: title });
      assert.equal(submitted.status, 201);
      humanVersionIds.push((await submitted.json() as { id: string }).id);
    }
    assert.equal((await action(0, { action: "transition", status: "in_review" })).status, 200);
    const review = (index: number, deliverableId: string, decision: string, comment = "Avis") =>
      action(index, { action: "review_deliverable", deliverableId, decision, comment });
    const ownerDeliverables = await (await call(0, undefined, tenant, missionId, "deliverables")).json() as {
      deliverables: { id: string; canReview: boolean; versions: { id: string; agentName: string | null; isLatest: boolean }[] }[];
    };
    const agentItem = ownerDeliverables.deliverables.find((item) => item.id === agentDeliverableId);
    assert.equal(agentItem?.versions[0].agentName, "Alex");
    assert.equal(agentItem?.canReview, true);
    assert.equal(ownerDeliverables.deliverables.find((item) => item.id === ids[0])?.canReview, false);
    assert.equal((await review(0, ids[0], "accepted")).status, 403);
    assert.equal((await action(0, { action: "review_deliverable", deliverableId: agentDeliverableId,
      versionId: randomUUID(), decision: "accepted", comment: "Avis" })).status, 409);
    assert.equal((await review(0, agentDeliverableId, "correction_requested", "  ")).status, 400);
    assert.equal((await call(null, { missionId, action: "review_deliverable", deliverableId: agentDeliverableId,
      decision: "accepted", comment: "Avis" })).status, 401);
    assert.equal((await call(2, { missionId, action: "review_deliverable", deliverableId: agentDeliverableId,
      decision: "accepted", comment: "Avis" }, otherTenant)).status, 403);
    assert.equal((await action(0, { action: "share", userId: validator, canValidate: false })).status, 200);
    assert.equal((await call(1, undefined, tenant, missionId)).status, 200);
    const sharedMission = await (await call(1, undefined, tenant, missionId)).text();
    assert.equal(sharedMission.includes("OSR-PRIVATE-AGENT-DELIVERABLE"), false);
    assert.equal(sharedMission.includes("OSR-PRIVATE-AGENT-TITLE"), false);
    assert.equal(sharedMission.includes("OSR-PRIVATE-LEGACY-RESULT"), false);
    assert.equal(sharedMission.includes('"content":"Premier"'), false);
    assert.equal((await (await call(1)).text()).includes("OSR-PRIVATE-LEGACY-RESULT"), false);
    const ownerMission = await (await call(0, undefined, tenant, missionId)).text();
    assert.equal(ownerMission.includes("OSR-PRIVATE-AGENT-DELIVERABLE"), true);
    assert.equal(ownerMission.includes("OSR-PRIVATE-AGENT-TITLE"), true);
    assert.equal(ownerMission.includes("OSR-PRIVATE-LEGACY-RESULT"), true);
    const sharedSupervision = await call(1, undefined, tenant, missionId, "supervision");
    assert.equal(sharedSupervision.status, 200);
    const sharedSupervisionText = await sharedSupervision.text();
    assert.equal(sharedSupervisionText.includes("OSR-PRIVATE-AGENT-TITLE"), false);
    assert.equal(sharedSupervisionText.includes(agentResource.agentId), false);
    assert.equal((await review(1, ids[0], "accepted")).status, 403);
    assert.equal((await action(0, { action: "share", userId: validator, canValidate: true })).status, 200);
    assert.equal((await review(1, agentDeliverableId, "accepted")).status, 403);
    assert.equal((await action(1, {
      action: "grant_agent_capability", beneficiaryAgentId: agentResource.agentId, permission: "read_run", actorUserId: owner,
    })).status, 403);
    assert.equal((await action(1, {
      action: "read_agent_contribution", beneficiaryAgentId: agentResource.agentId, runId: agentResource.runId,
    })).status, 400);
    const capabilityResponse = await action(0, {
      action: "grant_agent_capability", beneficiaryAgentId: agentResource.agentId, permission: "read_run",
    });
    assert.equal(capabilityResponse.status, 201);
    const capabilityGrant = await capabilityResponse.json() as { id: string };
    assert.equal((await action(0, { action: "revoke_agent_capability", grantId: capabilityGrant.id })).status, 200);
    assert.equal((await action(0, {
      action: "grant_agent_capability", beneficiaryAgentId: agentResource.agentId, permission: "manage_shares",
    })).status, 403);
    const contributionResponse = await action(0, {
      action: "grant_agent_contribution", beneficiaryAgentId: agentResource.agentId,
      runId: agentResource.runId, versionId: agentVersionId,
    });
    assert.equal(contributionResponse.status, 201);
    const contributionGrant = await contributionResponse.json() as { id: string };
    const listed = await call(0, undefined, tenant, missionId, "agent_permissions");
    assert.equal(listed.status, 200);
    const listedText = await listed.text();
    assert.ok(listedText.includes(contributionGrant.id));
    assert.ok(listedText.includes("agent_permission_capability_grant_denied"));
    assert.ok(listedText.includes("human_version_review_denied"));
    assert.equal(listedText.includes("contentHash"), false);
    assert.equal(listedText.includes("OSR-PRIVATE-AGENT-DELIVERABLE"), false);
    assert.equal((await call(1, undefined, tenant, missionId, "agent_permissions")).status, 403);
    assert.equal((await action(0, { action: "revoke_agent_contribution", grantId: contributionGrant.id })).status, 200);
    const completeGrant = await action(0, {
      action: "grant_complete_agent_contribution", beneficiaryAgentId: agentResource.agentId, runId: agentResource.runId,
      versionIds: [agentVersionId],
    });
    assert.equal(completeGrant.status, 201);
    const completeIds = await completeGrant.json() as { runGrantId: string; versionGrantIds: string[] };
    assert.equal(completeIds.versionGrantIds.length, 1);
    const completeReplay = await action(0, {
      action: "grant_complete_agent_contribution", beneficiaryAgentId: agentResource.agentId, runId: agentResource.runId,
      versionIds: [agentVersionId],
    });
    assert.deepEqual(await completeReplay.json(), completeIds);
    const laterDeliverable = randomUUID();
    const laterVersion = randomUUID();
    await db.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenant}, true), set_config('app.user_id', ${owner}, true), set_config('app.tenant_membership_verified', 'true', true)`;
      await tx`insert into mission_deliverables (id, tenant_id, workspace_id, mission_id, task_id, title, required) values (${laterDeliverable}, ${tenant}, ${workspace}, ${missionId}, ${taskId}, 'Nouvelle version', false)`;
      await tx`insert into mission_deliverable_versions (id, tenant_id, workspace_id, mission_id, deliverable_id, version, content, submitted_by_agent_run_id) values (${laterVersion}, ${tenant}, ${workspace}, ${missionId}, ${laterDeliverable}, 1, 'Nouvelle donnée privée', ${agentResource.runId})`;
    });
    assert.equal((await action(0, {
      action: "grant_complete_agent_contribution", beneficiaryAgentId: agentResource.agentId,
      runId: agentResource.runId, versionIds: [agentVersionId],
    })).status, 403);
    const [laterGrants] = await db.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenant}, true), set_config('app.user_id', ${owner}, true), set_config('app.tenant_membership_verified', 'true', true)`;
      return tx`select count(*)::int as count from agent_contribution_grants where version_id = ${laterVersion}`;
    });
    assert.equal(laterGrants.count, 0);
    assert.equal((await action(1, { action: "grant_version_share", versionId: agentVersionId, userId: validator })).status, 403);
    const versionShare = await action(0, { action: "grant_version_share", versionId: agentVersionId, userId: validator });
    assert.equal(versionShare.status, 201);
    const versionGrant = await versionShare.json() as { id: string };
    assert.equal((await (await call(1, undefined, tenant, missionId)).text()).includes("OSR-PRIVATE-AGENT-DELIVERABLE"), true);
    await db.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenant}, true), set_config('app.user_id', ${owner}, true), set_config('app.tenant_membership_verified', 'true', true)`;
      await tx`update mission_deliverable_versions set content = 'OSR-CHANGED-PRIVATE-CONTENT' where id = ${agentVersionId}`;
    });
    const changed = await (await call(1, undefined, tenant, missionId)).text();
    assert.equal(changed.includes("OSR-CHANGED-PRIVATE-CONTENT"), false);
    assert.equal((await review(1, agentDeliverableId, "accepted")).status, 403);
    await db.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenant}, true), set_config('app.user_id', ${owner}, true), set_config('app.tenant_membership_verified', 'true', true)`;
      await tx`update mission_deliverable_versions set content = 'OSR-PRIVATE-AGENT-DELIVERABLE' where id = ${agentVersionId}`;
    });
    assert.equal((await action(0, { action: "revoke_version_share", grantId: versionGrant.id })).status, 200);
    assert.equal((await review(1, agentDeliverableId, "accepted")).status, 403);
    assert.equal((await action(0, { action: "grant_version_share", versionId: agentVersionId, userId: validator })).status, 201);
    const sharedProjection = await (await call(1, undefined, tenant, missionId, "deliverables")).json() as {
      deliverables: { id: string; title: string; canReview: boolean; versions: { id: string }[] }[];
    };
    assert.equal(sharedProjection.deliverables.find((item) => item.id === agentDeliverableId)?.canReview, true);
    assert.equal(sharedProjection.deliverables.find((item) => item.id === ids[0])?.versions.length, 0);
    assert.equal((await review(1, agentDeliverableId, "accepted", "OSR-PRIVATE-REVIEW")).status, 200);
    const reviewedProjection = await (await call(1, undefined, tenant, missionId, "deliverables")).text();
    assert.ok(reviewedProjection.includes("OSR-PRIVATE-REVIEW"));
    assert.equal((await (await call(1, undefined, tenant, missionId)).text()).includes("OSR-PRIVATE-REVIEW"), false);
    assert.equal((await review(1, ids[0], "accepted")).status, 403);
    for (const versionId of humanVersionIds) {
      assert.equal((await action(0, { action: "grant_version_share", versionId, userId: validator })).status, 201);
    }
    assert.equal((await review(1, ids[0], "accepted")).status, 200);
    assert.equal((await action(0, { action: "transition", status: "completed" })).status, 409);
    assert.equal((await review(1, ids[1], "correction_requested")).status, 200);
    const corrected = await action(0, { action: "submit_deliverable", deliverableId: ids[1], content: "Corrigé" });
    assert.equal(corrected.status, 201);
    const correctedVersion = await corrected.json() as { id: string };
    const historyBeforeShare = await (await call(1, undefined, tenant, missionId, "deliverables")).json() as {
      deliverables: { id: string; versions: { id: string }[]; decisions: { details: { comment: string } }[] }[];
    };
    const oldVisible = historyBeforeShare.deliverables.find((item) => item.id === ids[1]);
    assert.deepEqual(oldVisible?.versions.map((version) => version.id), [humanVersionIds[1]]);
    assert.equal(oldVisible?.decisions[0]?.details.comment, "Avis");
    assert.equal((await action(0, { action: "transition", status: "in_review" })).status, 200);
    assert.equal((await review(1, ids[1], "accepted")).status, 403);
    assert.equal((await action(0, { action: "grant_version_share", versionId: correctedVersion.id, userId: validator })).status, 201);
    assert.equal((await review(1, ids[1], "accepted")).status, 200);
    for (const status of ["completed", "delivered", "archived"]) {
      assert.equal((await action(0, { action: "transition", status })).status, 200);
    }
    const result = await (await call(0, undefined, tenant, missionId)).json() as {
      mission: { lifecycle: string };
      versions: { deliverableId: string; version: number }[];
      events: { action: string; details: { decision?: string; comment?: string } }[];
    };
    assert.equal(result.mission.lifecycle, "archived");
    assert.deepEqual(result.versions.filter((version) => version.deliverableId === ids[1]).map((version) => version.version).sort(), [1, 2]);
    assert.ok(result.events.some((event) => event.action === "deliverable_reviewed" &&
      event.details.decision === "correction_requested" && event.details.comment === "Avis"));
    assert.ok(result.events.some((event) => event.action === "status_changed"));
    assert.equal((await action(0, { action: "revoke_share", userId: validator })).status, 200);
    assert.equal((await call(1, undefined, tenant, missionId)).status, 403);
    assert.equal((await call(1, undefined, tenant, missionId, "deliverables")).status, 403);
    assert.equal((await action(0, { action: "share", userId: validator, canValidate: true })).status, 200);
    const reshared = await (await call(1, undefined, tenant, missionId)).text();
    assert.equal(reshared.includes("OSR-PRIVATE-AGENT-DELIVERABLE"), false);
    assert.equal(reshared.includes('"content":"Premier"'), false);
  } finally {
    for (const [tenantId, userId] of [[tenant, owner], [otherTenant, outsider]]) {
      await db.begin(async (tx) => {
        await tx`select set_config('app.tenant_id', ${tenantId}, true), set_config('app.user_id', ${userId}, true), set_config('app.tenant_membership_verified', 'true', true)`;
        await tx`delete from tenants where id = ${tenantId}`;
      });
    }
    await db`delete from users where id in (${owner}, ${validator}, ${outsider})`;
    await db.end();
  }
});
