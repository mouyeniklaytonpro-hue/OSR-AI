import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { test } from "node:test";
import postgres from "postgres";
import { canonicalExternalActionParameters } from "../external-action-policy.server";
import { authorizeConfiguredDatabaseTarget } from "../../../scripts/db-target-guard.cjs";

const databaseUrl = process.env.TEST_DATABASE_URL;
const authorizedDatabaseTarget = databaseUrl
  ? authorizeConfiguredDatabaseTarget("TEST_DATABASE_URL")
  : undefined;
const baseURL = process.env.TEST_ACTION_GOVERNANCE_API_URL;
const secret = process.env.TEST_ACTION_GOVERNANCE_API_SECRET;
if ((baseURL || secret) && !(databaseUrl && baseURL && secret)) {
  throw new Error("TEST_DATABASE_URL, TEST_ACTION_GOVERNANCE_API_URL et TEST_ACTION_GOVERNANCE_API_SECRET sont requis.");
}

function assertLocalURL(value: string) {
  const hostname = new URL(value).hostname;
  if (!["localhost", "127.0.0.1", "[::1]"].includes(hostname)) {
    throw new Error("Le test HTTP de gouvernance exige un serveur local.");
  }
}

test("HTTP local: authentification, décisions humaines et effets tenant-scopés", {
  skip: !(databaseUrl && baseURL && secret),
}, async () => {
  assert.ok(databaseUrl && baseURL && secret);
  const testBaseURL = baseURL!;
  const testSecret = secret!;
  assertLocalURL(testBaseURL);
  assert.ok(authorizedDatabaseTarget);
  const db = postgres(authorizedDatabaseTarget.connectionString, {
    max: 1,
    prepare: false,
    ssl: authorizedDatabaseTarget.ssl,
  });
  const tenantId = randomUUID();
  const otherTenantId = randomUUID();
  const ownerId = randomUUID();
  const adminId = randomUUID();
  const memberId = randomUUID();
  const otherOwnerId = randomUUID();
  const workspaceId = randomUUID();
  const missionId = randomUUID();
  const taskId = randomUUID();
  const runId = randomUUID();
  const agentId = randomUUID();
  const tokens = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const parameters = { to: "api-test@example.test", subject: "HTTP governance", body: "Exact payload" };
  const payloadHash = canonicalExternalActionParameters(parameters).sha256;

  function cookie(index: number, activeTenant = tenantId) {
    const signature = createHmac("sha256", testSecret).update(tokens[index]).digest("base64");
    const signedToken = encodeURIComponent(`${tokens[index]}.${signature}`);
    return `osr_ai.session_token=${signedToken}; __Secure-osr_ai.session_token=${signedToken}; osr_active_tenant=${activeTenant}`;
  }

  async function post(index: number | null, body: Record<string, unknown>, activeTenant = tenantId) {
    const response = await fetch(new URL("/api/workspace/action-governance", testBaseURL), {
      method: "POST",
      headers: {
        ...(index === null ? {} : { cookie: cookie(index, activeTenant) }),
        origin: testBaseURL,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    await response.arrayBuffer();
    return response;
  }

  async function savedStatus() {
    return db.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenantId}, true),
        set_config('app.user_id', ${ownerId}, true),
        set_config('app.tenant_membership_verified', 'true', true)`;
      const [row] = await tx`
        select status from external_action_approvals
        where tenant_id = ${tenantId} and id = ${approvalId}
      `;
      return row?.status as string | undefined;
    });
  }

  let approvalId = "";
  try {
    for (const [index, id] of [ownerId, adminId, memberId, otherOwnerId].entries()) {
      await db`insert into users (id, email, name, email_verified)
        values (${id}, ${`${randomUUID()}-${index}@example.test`}, ${"Action governance"}, true)`;
      await db`insert into auth_sessions (id, token, user_id, expires_at)
        values (${randomUUID()}, ${tokens[index]}, ${id}, now() + interval '1 hour')`;
    }
    for (const [currentTenantId, userId] of [[tenantId, ownerId], [otherTenantId, otherOwnerId]]) {
      await db.begin(async (tx) => {
        await tx`select set_config('app.tenant_id', ${currentTenantId}, true),
          set_config('app.user_id', ${userId}, true),
          set_config('app.tenant_membership_verified', '', true)`;
        await tx`insert into tenants (id, name, slug) values (${currentTenantId}, 'Action test', ${currentTenantId})`;
        await tx`insert into tenant_memberships (tenant_id, user_id, role) values (${currentTenantId}, ${userId}, 'owner')`;
      });
    }
    await db.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenantId}, true), set_config('app.user_id', ${adminId}, true)`;
      await tx`insert into tenant_memberships (tenant_id, user_id, role) values (${tenantId}, ${adminId}, 'admin')`;
      await tx`select set_config('app.user_id', ${memberId}, true)`;
      await tx`insert into tenant_memberships (tenant_id, user_id, role) values (${tenantId}, ${memberId}, 'member')`;
    });
    await db.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenantId}, true),
        set_config('app.user_id', ${ownerId}, true),
        set_config('app.tenant_membership_verified', 'true', true)`;
      await tx`insert into workspaces (id, tenant_id, name, slug)
        values (${workspaceId}, ${tenantId}, 'Action test', 'action-test')`;
      await tx`insert into missions (id, tenant_id, workspace_id, request, created_by_user_id, lifecycle)
        values (${missionId}, ${tenantId}, ${workspaceId}, 'Action test mission', ${ownerId}, 'in_progress')`;
      await tx`insert into workspace_agents (id, tenant_id, workspace_id, profile_key, name)
        values (${agentId}, ${tenantId}, ${workspaceId}, 'marketing-seo', 'Alex')`;
      await tx`insert into mission_tasks (id, tenant_id, workspace_id, mission_id, assigned_agent_id, description, status)
        values (${taskId}, ${tenantId}, ${workspaceId}, ${missionId}, ${agentId}, 'Proposal test', 'running')`;
      await tx`insert into agent_runs (id, tenant_id, workspace_id, mission_id, workspace_agent_id,
        requested_by_user_id, status, task_id, lease_expires_at)
        values (${runId}, ${tenantId}, ${workspaceId}, ${missionId}, ${agentId}, ${ownerId},
          'running', ${taskId}, now() + interval '5 minutes')`;
      await tx`insert into external_action_grants (tenant_id, workspace_id, workspace_agent_id,
        agent_profile, integration, service, operation, level, granted_by_user_id)
        values (${tenantId}, ${workspaceId}, ${agentId}, 'marketing-seo',
          'google', 'gmail', 'send', 'sensitive', ${ownerId})`;
      await tx`insert into external_action_approvals (tenant_id, workspace_id, mission_id, agent_run_id,
        workspace_agent_id, requested_by_user_id, agent_profile, integration, service, operation,
        level, parameters, payload_sha256, status, expires_at)
        values (${tenantId}, ${workspaceId}, ${missionId}, ${runId}, ${agentId}, ${ownerId},
          'marketing-seo', 'google', 'gmail', 'send', 'sensitive',
          ${JSON.stringify(parameters)}::text::jsonb, ${payloadHash}, 'pending', now() + interval '15 minutes')
        returning id`;
      const [row] = await tx`select id from external_action_approvals
        where tenant_id = ${tenantId} and agent_run_id = ${runId}`;
      approvalId = row.id as string;
    });

    assert.equal((await post(null, { action: "approve", approvalId })).status, 401);
    assert.equal((await post(2, { action: "approve", approvalId })).status, 403);
    assert.equal((await post(3, { action: "approve", approvalId }, otherTenantId)).status, 403);
    for (const forged of [
      { tenantId: otherTenantId },
      { decidedByUserId: adminId },
      { actorUserId: adminId },
      { agentId: "jarvis" },
      { role: "owner" },
      { permissions: ["approve_external_actions"] },
      { status: "approved" },
    ]) {
      assert.equal((await post(1, { action: "approve", approvalId, ...forged })).status, 400);
      assert.equal(await savedStatus(), "pending");
    }
    assert.equal((await post(1, { action: "approve", approvalId })).status, 200);
    assert.equal(await savedStatus(), "approved");
    const [approved] = await db.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenantId}, true),
        set_config('app.user_id', ${ownerId}, true),
        set_config('app.tenant_membership_verified', 'true', true)`;
      return tx`
        select decided_by_user_id, decider_role, decider_permissions
        from external_action_approvals where tenant_id = ${tenantId} and id = ${approvalId}
      `;
    });
    assert.equal(approved.decided_by_user_id, adminId);
    assert.equal(approved.decider_role, "admin");
    assert.deepEqual(approved.decider_permissions, ["approve_external_actions"]);
    assert.equal((await post(1, { action: "approve", approvalId })).status, 409);
    assert.equal(await savedStatus(), "approved");
    assert.equal((await post(1, { action: "revoke_approval", approvalId, agentId: "jarvis" })).status, 400);
    assert.equal((await post(1, { action: "revoke_approval", approvalId })).status, 200);
    assert.equal(await savedStatus(), "revoked");
  } finally {
    await db.end();
  }
});
