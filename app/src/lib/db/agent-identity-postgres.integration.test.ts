import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { config } from "dotenv";
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import {
  consumeAgentExecutionIdentity,
  withAgentExecutionIdentity,
  type ExecutionCapability,
} from "../agent-execution-identity.server";
import { TenantAccessError, closeDatabase, withTenantContext } from "./database";
import {
  claimAssignedTaskInTransaction, persistAgentTaskResultInTransaction, prepareReconciledAgentTaskInTransaction,
  runAgentTaskWorkerBatch,
} from "../mission-service.server";
import { recordRunReconciliationInTransaction } from "../run-reconciliation.server";
import { MissionConflictError } from "../mission-lifecycle";
import { consolidateJarvisMissionInTransaction } from "../jarvis-consolidation.server";
import * as schema from "./schema";
import { authorizeConfiguredDatabaseTarget } from "../../../scripts/db-target-guard.cjs";

config({ path: process.env.ENV_FILE ?? ".env.test", quiet: true });

const databaseUrl = process.env.TEST_DATABASE_URL;
if (process.env.REQUIRE_TEST_DATABASE === "1" && !databaseUrl) {
  throw new Error("TEST_DATABASE_URL is required for PostgreSQL identity tests.");
}
const authorizedDatabaseTarget = databaseUrl
  ? authorizeConfiguredDatabaseTarget("TEST_DATABASE_URL")
  : undefined;
if (databaseUrl) process.env.DATABASE_URL = databaseUrl;

after(async () => closeDatabase());

test("PostgreSQL: identité d'exécution, permissions et concurrence", { skip: !databaseUrl }, async (t) => {
  assert.ok(databaseUrl);
  assert.ok(authorizedDatabaseTarget);
  const client = postgres(authorizedDatabaseTarget.connectionString, {
    max: 3,
    prepare: false,
    ssl: authorizedDatabaseTarget.ssl,
  });
  const db = drizzle(client, { schema });
  const tenant = randomUUID();
  const otherTenant = randomUUID();
  const owner = randomUUID();
  const otherOwner = randomUUID();
  const member = randomUUID();
  const secondOwner = randomUUID();
  const workspace = randomUUID();
  const mission = randomUUID();
  const task = randomUUID();
  const run = randomUUID();
  const agent = randomUUID();
  const otherAgent = randomUUID();
  const scope = { workspaceId: workspace, missionId: mission };
  const until = new Date(Date.now() + 300_000);
  try {
    const [role] = await db.execute<{ rolsuper: boolean; rolbypassrls: boolean }>(sql`
      select rolsuper, rolbypassrls from pg_roles where rolname = current_user
    `);
    assert.equal(role.rolsuper, false);
    assert.equal(role.rolbypassrls, false);
    await db.insert(schema.users).values([owner, otherOwner, member, secondOwner].map((id) => ({
      id, email: `${id}@example.test`, name: "fixture",
    })));
    for (const [tenantId, userId] of [[tenant, owner], [otherTenant, otherOwner]]) {
      await db.transaction(async (tx) => {
        await tx.execute(sql`
          select set_config('app.tenant_id', ${tenantId}, true),
            set_config('app.user_id', ${userId}, true),
            set_config('app.tenant_membership_verified', '', true)
        `);
        await tx.insert(schema.tenants).values({ id: tenantId, name: "fixture", slug: tenantId });
        await tx.insert(schema.tenantMemberships).values({ tenantId, userId, role: "owner" });
      });
    }
    await db.transaction(async (tx) => {
      await tx.execute(sql`
        select set_config('app.tenant_id', ${tenant}, true),
          set_config('app.user_id', ${member}, true)
      `);
      await tx.insert(schema.tenantMemberships).values({ tenantId: tenant, userId: member, role: "member" });
    });
    await db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.tenant_id', ${tenant}, true), set_config('app.user_id', ${secondOwner}, true)`);
      await tx.insert(schema.tenantMemberships).values({ tenantId: tenant, userId: secondOwner, role: "owner" });
    });
    await withTenantContext(owner, tenant, async (tx) => {
      await tx.insert(schema.workspaces).values({ id: workspace, tenantId: tenant, name: "fixture", slug: "fixture" });
      await tx.insert(schema.missions).values({
        id: mission, tenantId: tenant, workspaceId: workspace, request: "fixture",
        createdByUserId: owner, lifecycle: "in_progress",
      });
      await tx.insert(schema.workspaceAgents).values([
        { id: agent, tenantId: tenant, workspaceId: workspace, profileKey: "marketing-seo", name: "fixture" },
        { id: otherAgent, tenantId: tenant, workspaceId: workspace, profileKey: "jarvis", name: "fixture" },
      ]);
      await tx.insert(schema.missionTasks).values({
        id: task, tenantId: tenant, workspaceId: workspace, missionId: mission,
        assignedAgentId: agent, description: "fixture", status: "running",
      });
      await tx.insert(schema.agentRuns).values({
        id: run, tenantId: tenant, workspaceId: workspace, missionId: mission,
        taskId: task, workspaceAgentId: agent, requestedByUserId: owner, status: "running", leaseExpiresAt: until,
      });
      await tx.insert(schema.agentCapabilityGrants).values([
        { tenantId: tenant, workspaceId: workspace, missionId: mission, beneficiaryAgentId: agent,
          family: "data", permission: "read_mission", grantedByUserId: owner },
        ...(["execute_task", "prepare_contribution"] as const).map((permission) => ({
          tenantId: tenant, workspaceId: workspace, missionId: mission, beneficiaryAgentId: agent,
          family: "operational" as const, permission, grantedByUserId: owner,
        })),
      ]);
    });

    await t.test("l'identité est celle de l'agent affecté et ne peut pas être réutilisée", async () => {
      let saved: ExecutionCapability | undefined;
      await withTenantContext(owner, tenant, (tx, actor) =>
        withAgentExecutionIdentity(tx, actor, scope, run, async (capability) => {
          saved = capability;
          await assert.rejects(consumeAgentExecutionIdentity(tx, capability, randomUUID()), TenantAccessError);
          await withTenantContext(owner, tenant, async (otherTx) => {
            await assert.rejects(consumeAgentExecutionIdentity(otherTx, capability, run), TenantAccessError);
          });
          const identity = await consumeAgentExecutionIdentity(tx, capability, run);
          assert.equal(identity.agentId, agent);
          assert.equal(identity.agentProfile, "marketing-seo");
          assert.equal(identity.missionCreatorUserId, owner);
          assert.equal(identity.requestingUserId, owner);
          assert.equal(identity.executingUserId, owner);
          await assert.rejects(consumeAgentExecutionIdentity(tx, capability, run), TenantAccessError);
        }));
      const expired = saved;
      assert.ok(expired);
      await withTenantContext(owner, tenant, async (tx) =>
        assert.rejects(consumeAgentExecutionIdentity(tx, expired, run), TenantAccessError));
    });
    await t.test("le worker refuse avant de récupérer ou modifier un lease expiré", async () => {
      const expiredAt = new Date(Date.now() - 1000);
      await withTenantContext(owner, tenant, async (tx) => {
        await tx.update(schema.agentRuns).set({ leaseExpiresAt: expiredAt }).where(eq(schema.agentRuns.id, run));
      });
      await assert.rejects(runAgentTaskWorkerBatch({
        tenantId: tenant, userId: owner, maxTasks: 1,
      }), MissionConflictError);
      await withTenantContext(owner, tenant, async (tx) => {
        const [current] = await tx.select({
          status: schema.agentRuns.status,
          leaseExpiresAt: schema.agentRuns.leaseExpiresAt,
        }).from(schema.agentRuns).where(eq(schema.agentRuns.id, run));
        const [currentTask] = await tx.select({ status: schema.missionTasks.status })
          .from(schema.missionTasks).where(eq(schema.missionTasks.id, task));
        assert.equal(current.status, "running");
        assert.equal(current.leaseExpiresAt?.getTime(), expiredAt.getTime());
        assert.equal(currentTask.status, "running");
        await tx.update(schema.agentRuns).set({ leaseExpiresAt: until }).where(eq(schema.agentRuns.id, run));
      });
    });
    await t.test("le contexte ne survit pas à l'expiration du bail", async () => {
      await withTenantContext(owner, tenant, async (tx, actor) => {
        await tx.update(schema.agentRuns).set({ leaseExpiresAt: new Date(Date.now() + 2000) })
          .where(eq(schema.agentRuns.id, run));
        await withAgentExecutionIdentity(tx, actor, scope, run, async (capability) => {
          await tx.execute(sql`select pg_sleep(2.2)`);
          await assert.rejects(consumeAgentExecutionIdentity(tx, capability, run), TenantAccessError);
        });
        await tx.update(schema.agentRuns).set({ leaseExpiresAt: until }).where(eq(schema.agentRuns.id, run));
      });
    });
    await t.test("mauvais tenant, mission ou utilisateur sont refusés", async () => {
      await assert.rejects(withTenantContext(otherOwner, otherTenant, (tx, actor) =>
        withAgentExecutionIdentity(tx, actor, scope, run, async () => null)), TenantAccessError);
      await assert.rejects(withTenantContext(owner, tenant, (tx, actor) =>
        withAgentExecutionIdentity(tx, actor, { ...scope, missionId: randomUUID() }, run, async () => null)), TenantAccessError);
      await assert.rejects(withTenantContext(member, tenant, (tx, actor) =>
        withAgentExecutionIdentity(tx, actor, scope, run, async () => null)), TenantAccessError);
      await assert.rejects(withTenantContext(owner, tenant, (tx, actor) =>
        withAgentExecutionIdentity(tx, { ...actor, userId: member }, scope, run, async () => null)), TenantAccessError);
    });
    await t.test("un agent non affecté et un bail expiré sont refusés", async () => {
      await withTenantContext(owner, tenant, async (tx, actor) => {
        await tx.update(schema.missionTasks).set({ assignedAgentId: otherAgent }).where(eq(schema.missionTasks.id, task));
        await assert.rejects(withAgentExecutionIdentity(tx, actor, scope, run, async () => null), TenantAccessError);
        await tx.update(schema.missionTasks).set({ assignedAgentId: agent }).where(eq(schema.missionTasks.id, task));
        await tx.update(schema.agentRuns).set({ leaseExpiresAt: new Date(Date.now() - 1000) }).where(eq(schema.agentRuns.id, run));
        await assert.rejects(withAgentExecutionIdentity(tx, actor, scope, run, async () => null), TenantAccessError);
        await tx.update(schema.agentRuns).set({ leaseExpiresAt: until }).where(eq(schema.agentRuns.id, run));
      });
    });
    await t.test("un demandeur absent ou différent ne peut pas être remplacé par le créateur", async () => {
      await withTenantContext(owner, tenant, async (tx, actor) => {
        for (const requestedByUserId of [null, member]) {
          await tx.update(schema.agentRuns).set({ requestedByUserId }).where(eq(schema.agentRuns.id, run));
          await assert.rejects(withAgentExecutionIdentity(tx, actor, scope, run, async () => null), TenantAccessError);
        }
        await tx.update(schema.agentRuns).set({ requestedByUserId: owner }).where(eq(schema.agentRuns.id, run));
      });
    });
    await t.test("un run historique sans demandeur reste intact mais ne peut pas être exécuté", async () => {
      const legacyTask = randomUUID();
      const legacyRun = randomUUID();
      const legacyOutput = { summary: "résultat historique", deliverables: ["livrable conservé"] };
      await withTenantContext(owner, tenant, async (tx) => {
        await tx.insert(schema.missionTasks).values({
          id: legacyTask, tenantId: tenant, workspaceId: workspace, missionId: mission,
          assignedAgentId: agent, description: "tâche historique", status: "running",
        });
        await tx.insert(schema.agentRuns).values({
          id: legacyRun, tenantId: tenant, workspaceId: workspace, missionId: mission,
          taskId: legacyTask, workspaceAgentId: agent, requestedByUserId: null,
          status: "running", leaseExpiresAt: until, output: legacyOutput,
        });
        await assert.rejects(withAgentExecutionIdentity(tx, {
          tenantId: tenant, userId: owner, role: "owner",
        }, scope, legacyRun, async () => null), TenantAccessError);
        const [persisted] = await tx.select({
          requestedByUserId: schema.agentRuns.requestedByUserId,
          output: schema.agentRuns.output,
          status: schema.agentRuns.status,
        }).from(schema.agentRuns).where(eq(schema.agentRuns.id, legacyRun));
        assert.equal(persisted.requestedByUserId, null);
        assert.deepEqual(persisted.output, legacyOutput);
        assert.equal(persisted.status, "running");
      });
    });
    await t.test("le demandeur est distinct du créateur et doit rester autorisé", async () => {
      await withTenantContext(owner, tenant, async (tx) => {
        await tx.update(schema.agentRuns).set({ requestedByUserId: secondOwner }).where(eq(schema.agentRuns.id, run));
      });
      await withTenantContext(secondOwner, tenant, (tx, actor) =>
        withAgentExecutionIdentity(tx, actor, scope, run, async (capability) => {
          const identity = await consumeAgentExecutionIdentity(tx, capability, run);
          assert.equal(identity.missionCreatorUserId, owner);
          assert.equal(identity.requestingUserId, secondOwner);
        }));
      await assert.rejects(withTenantContext(owner, tenant, (tx, actor) =>
        withAgentExecutionIdentity(tx, actor, scope, run, async () => null)), TenantAccessError);
      await withTenantContext(owner, tenant, async (tx) => {
        await tx.update(schema.agentRuns).set({ requestedByUserId: owner }).where(eq(schema.agentRuns.id, run));
      });
    });
    await t.test("Jarvis refuse une capacité d'un autre run ou d'une autre mission et sa réutilisation", async () => {
      const jarvisTask = randomUUID();
      const jarvisRun = randomUUID();
      const foreignMissionId = randomUUID();
      await withTenantContext(owner, tenant, async (tx) => {
        await tx.insert(schema.missionTasks).values({
          id: jarvisTask, tenantId: tenant, workspaceId: workspace, missionId: mission,
          assignedAgentId: otherAgent, description: "consolidation", status: "running",
        });
        await tx.insert(schema.agentRuns).values({
          id: jarvisRun, tenantId: tenant, workspaceId: workspace, missionId: mission,
          taskId: jarvisTask, workspaceAgentId: otherAgent, requestedByUserId: owner,
          status: "running", leaseExpiresAt: until,
          output: { phase: "jarvis-consolidation-dispatched" },
        });
        await tx.insert(schema.agentCapabilityGrants).values([
          { tenantId: tenant, workspaceId: workspace, missionId: mission, beneficiaryAgentId: otherAgent,
            family: "data", permission: "read_mission", grantedByUserId: owner },
          ...(["execute_task", "prepare_contribution"] as const).map((permission) => ({
            tenantId: tenant, workspaceId: workspace, missionId: mission, beneficiaryAgentId: otherAgent,
            family: "operational" as const, permission, grantedByUserId: owner,
          })),
        ]);
      });
      await withTenantContext(owner, tenant, (tx, actor) =>
        assert.rejects(consolidateJarvisMissionInTransaction(
          tx, actor, scope, jarvisTask, "missing-capability", jarvisRun,
        ), TenantAccessError));
      await withTenantContext(owner, tenant, async (tx, actor) => {
        await withAgentExecutionIdentity(tx, actor, scope, jarvisRun, async (capability) => {
          await assert.rejects(consolidateJarvisMissionInTransaction(
            tx, actor, { ...scope, missionId: foreignMissionId }, jarvisTask,
            "foreign-mission", jarvisRun, capability,
          ), TenantAccessError);
          await assert.rejects(consolidateJarvisMissionInTransaction(
            tx, actor, scope, jarvisTask, "reused", jarvisRun, capability,
          ), TenantAccessError);
        });
        const [row] = await tx.select({ count: sql<number>`count(*)::int` })
          .from(schema.jarvisConsolidations).where(eq(schema.jarvisConsolidations.missionId, mission));
        assert.equal(row.count, 0);
      });
      await withTenantContext(owner, tenant, async (tx, actor) =>
        withAgentExecutionIdentity(tx, actor, scope, run, async (capability) => {
          await assert.rejects(consolidateJarvisMissionInTransaction(
            tx, actor, scope, jarvisTask, "wrong-agent", run, capability,
          ), TenantAccessError);
        }));
    });
    await t.test("une réservation humaine conserve son véritable demandeur et son agent", async () => {
      const anotherTask = randomUUID();
      await withTenantContext(owner, tenant, async (tx) => {
        await tx.insert(schema.missionTasks).values({
          id: anotherTask, tenantId: tenant, workspaceId: workspace, missionId: mission,
          assignedAgentId: agent, description: "autre demande", status: "pending",
        });
      });
      const claim = await withTenantContext(secondOwner, tenant, (tx, actor) =>
        claimAssignedTaskInTransaction(tx, actor, scope, anotherTask, "marketing-seo", randomUUID()));
      assert.equal(claim.run.requestedByUserId, secondOwner);
      assert.equal(claim.run.workspaceAgentId, agent);
      await withTenantContext(secondOwner, tenant, (tx, actor) =>
        withAgentExecutionIdentity(tx, actor, scope, claim.run.id, async (capability) => {
          const identity = await consumeAgentExecutionIdentity(tx, capability, claim.run.id);
          assert.equal(identity.missionCreatorUserId, owner);
          assert.equal(identity.requestingUserId, secondOwner);
          assert.equal(identity.agentId, agent);
        }));
    });
    await t.test("une révocation concurrente attend le verrou puis le prochain contrôle refuse", async () => {
      await withTenantContext(owner, tenant, async (tx, actor) =>
        withAgentExecutionIdentity(tx, actor, scope, run, async (capability) => {
          await assert.rejects(withTenantContext(owner, tenant, async (otherTx) => {
            await otherTx.execute(sql`set local lock_timeout = '300ms'`);
            await otherTx.update(schema.agentCapabilityGrants).set({ revokedAt: new Date(), revokedByUserId: owner })
              .where(and(eq(schema.agentCapabilityGrants.missionId, mission), eq(schema.agentCapabilityGrants.permission, "execute_task")));
          }), (error: unknown) => {
            for (let e = error; e instanceof Error; e = e.cause) {
              if ("code" in e && e.code === "55P03") return true;
            }
            return false;
          });
          assert.equal((await consumeAgentExecutionIdentity(tx, capability, run)).agentId, agent);
        }));
      await withTenantContext(owner, tenant, async (tx) => {
        await tx.update(schema.agentCapabilityGrants).set({ revokedAt: new Date(), revokedByUserId: owner })
          .where(and(eq(schema.agentCapabilityGrants.missionId, mission), eq(schema.agentCapabilityGrants.permission, "execute_task")));
      });
      await assert.rejects(withTenantContext(owner, tenant, (tx, actor) =>
        withAgentExecutionIdentity(tx, actor, scope, run, async () => null)), TenantAccessError);
    });
    await t.test("un résultat ne peut pas être enregistré après révocation", async () => {
      await assert.rejects(withTenantContext(owner, tenant, (tx, actor) =>
        persistAgentTaskResultInTransaction(tx, actor, scope, run, {
          summary: "résultat", workDone: [], conclusions: [], recommendations: [],
          deliverables: [{ title: "test", content: "test" }],
          missingInformation: [], blockers: [], approvalsRequired: [],
        })), TenantAccessError);
      await withTenantContext(owner, tenant, async (tx) => {
        const [current] = await tx.select({ status: schema.agentRuns.status }).from(schema.agentRuns)
          .where(eq(schema.agentRuns.id, run));
        const deliverables = await tx.select({ id: schema.missionDeliverables.id }).from(schema.missionDeliverables)
          .where(eq(schema.missionDeliverables.missionId, mission));
        assert.equal(current.status, "running");
        assert.equal(deliverables.length, 0);
      });
    });
    await t.test("une autorisation humaine de reprise ne rétablit pas une permission révoquée", async () => {
      await withTenantContext(owner, tenant, async (tx) => {
        await tx.update(schema.agentRuns).set({ status: "failed", leaseExpiresAt: null }).where(eq(schema.agentRuns.id, run));
        await tx.update(schema.missionTasks).set({ status: "blocked", blockedReason: "fixture" }).where(eq(schema.missionTasks.id, task));
      });
      const evidence = { runId: run, classification: "confirmed_failure" as const,
        evidence: "preuve de test", failureEvidenceKind: "provider_confirmed_failure" as const };
      await assert.rejects(withTenantContext(member, tenant, (tx, actor) =>
        recordRunReconciliationInTransaction(tx, actor, scope, evidence)), TenantAccessError);
      await withTenantContext(secondOwner, tenant, (tx, actor) =>
        recordRunReconciliationInTransaction(tx, actor, scope, evidence));
      const decision = await withTenantContext(secondOwner, tenant, (tx, actor) =>
        recordRunReconciliationInTransaction(tx, actor, scope, {
          runId: run, classification: "resume_authorized", evidence: "décision de test",
        }));
      await assert.rejects(withTenantContext(owner, tenant, (tx, actor) =>
        prepareReconciledAgentTaskInTransaction(tx, actor, scope, { previousRunId: run, decisionId: decision.id })), TenantAccessError);
      await withTenantContext(owner, tenant, async (tx) => {
        const [event] = await tx.select({ actorUserId: schema.missionEvents.actorUserId })
          .from(schema.missionEvents).where(eq(schema.missionEvents.id, decision.id));
        assert.equal(event.actorUserId, secondOwner);
        const runs = await tx.select({ id: schema.agentRuns.id }).from(schema.agentRuns)
          .where(and(eq(schema.agentRuns.missionId, mission), eq(schema.agentRuns.taskId, task)));
        assert.equal(runs.length, 1);
      });
    });
  } finally {
    for (const [tenantId, userId] of [[tenant, owner], [otherTenant, otherOwner]]) {
      await db.transaction(async (tx) => {
        await tx.execute(sql`
          select set_config('app.tenant_id', ${tenantId}, true),
            set_config('app.user_id', ${userId}, true),
            set_config('app.tenant_membership_verified', 'true', true)
        `);
        await tx.delete(schema.tenants).where(eq(schema.tenants.id, tenantId));
      });
    }
    await db.delete(schema.users).where(sql`${schema.users.id} in (${owner}, ${otherOwner}, ${member}, ${secondOwner})`);
    await client.end();
  }
});
