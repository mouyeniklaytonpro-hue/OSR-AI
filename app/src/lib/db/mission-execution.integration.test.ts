import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { config } from "dotenv";
import { and, eq, inArray, sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import {
  failAgentTaskRunInTransaction,
  claimAssignedTaskInTransaction,
  persistAgentTaskResultInTransaction,
  recoverExpiredAgentRunsInTransaction,
  prepareReconciledAgentTaskInTransaction,
  runAgentTaskWorkerBatch,
} from "../mission-service.server";
import { MissionConflictError } from "../mission-lifecycle";
import { AGENT_IDS, AGENT_PROFILES, type AgentId } from "../agents";
import {
  grantAgentCapabilityInTransaction,
  grantAgentContributionInTransaction,
  readAgentContributionInTransaction,
  revokeAgentCapabilityInTransaction,
  revokeAgentContributionInTransaction,
} from "../agent-permissions.server";
import type { AgentPermission } from "../mission-permissions";
import {
  TenantAccessError,
  closeDatabase,
  withTenantContext,
  type TenantMembershipContext,
  type TenantTransaction,
} from "./database";
import { getJarvisContributionsInTransaction } from "../jarvis-contributions.server";
import { consolidateJarvisMissionInTransaction } from "../jarvis-consolidation.server";
import { inspectBlockedRunInTransaction, recordRunReconciliationInTransaction } from "../run-reconciliation.server";
import { readMissionAuditInTransaction } from "../mission-audit.server";
import { acknowledgeMissionAlertInTransaction, scanMissionAlertsInTransaction } from "../operational-alerts.server";
import {
  acknowledgeWorkerAlertInTransaction, readWorkerAlertHistoryInTransaction,
  recordWorkerPulse, scanWorkerHealthInTransaction,
} from "../worker-health.server";
import { authorizeConfiguredDatabaseTarget } from "../../../scripts/db-target-guard.cjs";
import { planBusinessMission } from "../openai-business-brain";
import { toPlannedMissionTasks } from "../business-brain";
import {
  consumeAgentExecutionIdentity,
  withAgentExecutionIdentity,
  type ExecutionCapability,
} from "../agent-execution-identity.server";
import * as schema from "./schema";

config({ path: process.env.ENV_FILE ?? ".env.test" });

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (process.env.REQUIRE_TEST_DATABASE === "1" && !testDatabaseUrl) {
  throw new Error("TEST_DATABASE_URL is required for mission execution integration tests.");
}
const authorizedTestTarget = testDatabaseUrl
  ? authorizeConfiguredDatabaseTarget("TEST_DATABASE_URL")
  : undefined;
const authorizedAdminTarget = process.env.TEST_E4_ADMIN_DATABASE_URL
  ? authorizeConfiguredDatabaseTarget("TEST_E4_ADMIN_DATABASE_URL")
  : undefined;
if (testDatabaseUrl) process.env.DATABASE_URL = testDatabaseUrl;

let client: ReturnType<typeof postgres> | undefined;
let database: PostgresJsDatabase<typeof schema> | undefined;

function getTestDatabase(): PostgresJsDatabase<typeof schema> {
  if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required.");
  if (!authorizedTestTarget) throw new Error("TEST_DATABASE_URL is required.");
  client ??= postgres(authorizedTestTarget.connectionString, {
    max: 6,
    prepare: false,
    ssl: authorizedTestTarget.ssl,
  });
  database ??= drizzle(client, { schema });
  return database;
}

async function setTenant(
  transaction: TenantTransaction,
  tenantId: string,
  userId: string,
  verified: boolean,
) {
  await transaction.execute(sql`
    select
      set_config('app.tenant_id', ${tenantId}, true),
      set_config('app.user_id', ${userId}, true),
      set_config('app.tenant_membership_verified', ${verified ? "true" : ""}, true)
  `);
}

async function withOwner<Result>(
  db: PostgresJsDatabase<typeof schema>,
  tenantId: string,
  userId: string,
  operation: (
    tx: TenantTransaction,
    actor: TenantMembershipContext,
  ) => Promise<Result>,
): Promise<Result> {
  return db.transaction(async (tx) => {
    await setTenant(tx, tenantId, userId, true);
    return operation(tx, { tenantId, userId, role: "owner" });
  });
}

const structuredOutput = {
  summary: "Résultat textuel persistant du test.",
  workDone: ["La sous-tâche a été traitée à partir du contexte autorisé."],
  conclusions: ["Aucune action externe n’a été exécutée."],
  recommendations: ["Faire valider le livrable par la direction."],
  deliverables: [{ title: "Livrable textuel", content: "Contenu de test à valider." }],
  missingInformation: [],
  blockers: [],
  approvalsRequired: [],
};

after(async () => {
  await client?.end();
  await closeDatabase();
});

test(
  "la réclamation transactionnelle vérifie affectation, dépendances, idempotence, concurrence et reprise",
  { skip: !testDatabaseUrl || "Automatic worker execution is disabled until every run has an explicit human requester." },
  async () => {
    assert.ok(testDatabaseUrl);
    const db = getTestDatabase();
    const ownerId = randomUUID();
    const otherOwnerId = randomUUID();
    const tenantId = randomUUID();
    const otherTenantId = randomUUID();
    const workspaceId = randomUUID();
    const missionId = randomUUID();
    const suffix = randomUUID();

    await db.insert(schema.users).values([
      {
        id: ownerId,
        email: `execution-owner-${suffix}@example.test`,
        name: "Execution owner",
        emailVerified: true,
      },
      {
        id: otherOwnerId,
        email: `execution-other-${suffix}@example.test`,
        name: "Other owner",
        emailVerified: true,
      },
    ]);

    try {
      for (const [tenant, user, slug] of [
        [tenantId, ownerId, `execution-${suffix}`],
        [otherTenantId, otherOwnerId, `execution-other-${suffix}`],
      ]) {
        await db.transaction(async (tx) => {
          await setTenant(tx, tenant, user, false);
          await tx.insert(schema.tenants).values({
            id: tenant,
            name: slug,
            slug,
          });
          await tx.insert(schema.tenantMemberships).values({
            tenantId: tenant,
            userId: user,
            role: "owner",
          });
          await tx.insert(schema.tenantSettings).values({ tenantId: tenant });
        });
      }
      const ids = await withOwner(db, tenantId, ownerId, async (tx) => {
        const [workspace] = await tx.insert(schema.workspaces).values({
          id: workspaceId,
          tenantId,
          name: "Execution tests",
          slug: `execution-${suffix}`,
        }).returning();
        const [mission] = await tx.insert(schema.missions).values({
          id: missionId,
          tenantId,
          workspaceId: workspace.id,
          request: "Mission d’intégration",
          objective: "Tester la réclamation",
          createdByUserId: ownerId,
          lifecycle: "in_progress",
        }).returning();
        const agents = {} as Record<AgentId, string>;
        for (const agentId of AGENT_IDS) {
          const [agent] = await tx.insert(schema.workspaceAgents).values({
            tenantId,
            workspaceId: workspace.id,
            profileKey: agentId,
            name: AGENT_PROFILES[agentId].firstName,
          }).returning();
          agents[agentId] = agent.id;
        }

        const task = async (
          description: string,
          agentId: string,
          status: typeof schema.missionTaskStatus.enumValues[number] = "pending",
        ) => {
          const [row] = await tx.insert(schema.missionTasks).values({
            tenantId,
            workspaceId: workspace.id,
            missionId: mission.id,
            assignedAgentId: agentId,
            description,
            status,
          }).returning();
          return row.id;
        };
        const readyTaskId = await task("Tâche disponible", agents["marketing-seo"]);
        const dependentTaskId = await task("Tâche avec dépendance", agents["marketing-seo"]);
        const pendingDependencyId = await task("Dépendance en attente", agents["marketing-seo"]);
        const otherTaskId = await task("Autre tâche disponible", agents["marketing-seo"]);
        const concurrentTaskId = await task("Tâche concurrente", agents["marketing-seo"]);
        const outputTaskId = await task("Tâche résultat persistant", agents["marketing-seo"]);
        const retryTaskId = await task("Tâche reprise sans résultat", agents["marketing-seo"]);
        const completedTaskId = await task("Tâche terminée", agents["marketing-seo"], "succeeded");
        const cancelledTaskId = await task("Tâche annulée", agents["marketing-seo"], "cancelled");
        const blockedTaskId = await task("Tâche bloquée", agents["marketing-seo"], "blocked");
        const wrongAgentTaskId = await task("Tâche affectée à Alex", agents["marketing-seo"]);
        const disabledAgentTaskId = await task("Tâche affectée à Elena", agents["sales-analytics"]);
        const jarvisDependentTaskId = await task("Consolidation finale", agents.jarvis);
        const agentTaskIds = {} as Record<AgentId, string>;
        agentTaskIds["marketing-seo"] = readyTaskId;
        for (const agentId of AGENT_IDS.filter((id) => id !== "marketing-seo")) {
          agentTaskIds[agentId] = await task(
            agentId === "jarvis"
              ? "Préparer un brief de coordination interne sans consolider les spécialistes."
              : `Tâche attribuée à ${AGENT_PROFILES[agentId].firstName}`,
            agents[agentId],
          );

        }
        await tx.insert(schema.missionTaskDependencies).values({
          tenantId,
          workspaceId: workspace.id,
          missionId: mission.id,
          taskId: dependentTaskId,
          dependsOnTaskId: pendingDependencyId,
        });
        return {
          missionId: mission.id,
          workspaceId: workspace.id,
          agents,
          agentTaskIds,
          readyTaskId,
          dependentTaskId,
          pendingDependencyId,
          otherTaskId,
          concurrentTaskId,
          outputTaskId,
          retryTaskId,
          completedTaskId,
          cancelledTaskId,
          blockedTaskId,
          wrongAgentTaskId,
          disabledAgentTaskId,
          jarvisDependentTaskId,
        };
      });

      const scope = { workspaceId: ids.workspaceId, missionId: ids.missionId };
      const claim = (
        tenant = tenantId,
        user = ownerId,
        taskId = ids.readyTaskId,
        agentId: AgentId = "marketing-seo",
        key = `claim-${suffix}`,
      ) =>
        withOwner(db, tenant, user, (tx, actor) =>
          claimAssignedTaskInTransaction(tx, actor, scope, taskId, agentId, key),
        );

      await assert.rejects(claim(), TenantAccessError);
      for (const agentId of AGENT_IDS) {
        for (const permission of ["read_mission", "execute_task", "prepare_contribution"] as const) {
          const grant = await withOwner(db, tenantId, ownerId, (tx, actor) =>
            grantAgentCapabilityInTransaction(tx, actor, scope, ids.agents[agentId], permission),
          );
          assert.equal(grant.allowed, true);
        }
      }
      const initial = await claim();
      assert.equal(initial.idempotentReplay, false);
      assert.equal(initial.run.taskId, ids.readyTaskId);
      assert.equal(initial.run.attempt, 1);
      assert.equal(initial.run.status, "running");
      let expiredCapability: ExecutionCapability | undefined;
      await withOwner(db, tenantId, ownerId, async (tx, actor) => {
        await withAgentExecutionIdentity(tx, actor, scope, initial.run.id, async (capability) => {
          expiredCapability = capability;
          await assert.rejects(consumeAgentExecutionIdentity(tx, capability, randomUUID()), TenantAccessError);
          await withOwner(db, tenantId, ownerId, async (otherTx) => {
            await assert.rejects(consumeAgentExecutionIdentity(otherTx, capability, initial.run.id), TenantAccessError);
          });
          const identity = await consumeAgentExecutionIdentity(tx, capability, initial.run.id);
          assert.equal(identity.tenantId, tenantId);
          assert.equal(identity.missionId, missionId);
          assert.equal(identity.runId, initial.run.id);
          assert.equal(identity.taskId, ids.readyTaskId);
          assert.equal(identity.agentId, ids.agents["marketing-seo"]);
          assert.equal(identity.agentProfile, "marketing-seo");
          assert.equal(identity.missionCreatorUserId, ownerId);
          assert.equal(identity.executingUserId, ownerId);
          await assert.rejects(consumeAgentExecutionIdentity(tx, capability, initial.run.id), TenantAccessError);
        });
        const closedCapability = expiredCapability;
        assert.ok(closedCapability);
        await assert.rejects(consumeAgentExecutionIdentity(tx, closedCapability, initial.run.id), TenantAccessError);
        await assert.rejects(withAgentExecutionIdentity(tx, actor, { ...scope, missionId: randomUUID() }, initial.run.id, async () => null), TenantAccessError);
        await assert.rejects(withAgentExecutionIdentity(tx, { ...actor, userId: otherOwnerId }, scope, initial.run.id, async () => null), TenantAccessError);
      });
      await assert.rejects(withOwner(db, otherTenantId, otherOwnerId, (tx, actor) =>
        withAgentExecutionIdentity(tx, actor, scope, initial.run.id, async () => null)), TenantAccessError);
      await withOwner(db, tenantId, ownerId, async (tx, actor) => {
        await tx.update(schema.agentRuns).set({ leaseExpiresAt: new Date(Date.now() - 1000) })
          .where(eq(schema.agentRuns.id, initial.run.id));
        await assert.rejects(withAgentExecutionIdentity(tx, actor, scope, initial.run.id, async () => null), TenantAccessError);
        await tx.update(schema.agentRuns).set({ leaseExpiresAt: new Date(Date.now() + 3000) })
          .where(eq(schema.agentRuns.id, initial.run.id));
        await withAgentExecutionIdentity(tx, actor, scope, initial.run.id, async (capability) => {
          await tx.execute(sql`select pg_sleep(3.1)`);
          await assert.rejects(consumeAgentExecutionIdentity(tx, capability, initial.run.id), TenantAccessError);
        });
        await tx.update(schema.agentRuns).set({ leaseExpiresAt: initial.run.leaseExpiresAt })
          .where(eq(schema.agentRuns.id, initial.run.id));
        await tx.update(schema.missionTasks).set({ assignedAgentId: ids.agents.jarvis })
          .where(eq(schema.missionTasks.id, ids.readyTaskId));
        await assert.rejects(withAgentExecutionIdentity(tx, actor, scope, initial.run.id, async () => null), TenantAccessError);
        await tx.update(schema.missionTasks).set({ assignedAgentId: ids.agents["marketing-seo"] })
          .where(eq(schema.missionTasks.id, ids.readyTaskId));
        const [grant] = await tx.update(schema.agentCapabilityGrants).set({
          revokedAt: new Date(), revokedByUserId: ownerId,
        }).where(and(
          eq(schema.agentCapabilityGrants.missionId, missionId),
          eq(schema.agentCapabilityGrants.beneficiaryAgentId, ids.agents["marketing-seo"]),
          eq(schema.agentCapabilityGrants.permission, "execute_task"),
        )).returning({ id: schema.agentCapabilityGrants.id });
        assert.ok(grant);
        await assert.rejects(withAgentExecutionIdentity(tx, actor, scope, initial.run.id, async () => null), TenantAccessError);
        await tx.update(schema.agentCapabilityGrants).set({ revokedAt: null, revokedByUserId: null })
          .where(eq(schema.agentCapabilityGrants.id, grant.id));
        await tx.update(schema.missions).set({ createdByUserId: otherOwnerId })
          .where(eq(schema.missions.id, missionId));
        await assert.rejects(withAgentExecutionIdentity(tx, actor, scope, initial.run.id, async () => null), TenantAccessError);
        await tx.update(schema.missions).set({ createdByUserId: ownerId })
          .where(eq(schema.missions.id, missionId));
      });
      const replay = await claim();
      assert.equal(replay.idempotentReplay, true);
      assert.equal(replay.run.id, initial.run.id);
      await assert.rejects(
        claim(tenantId, ownerId, ids.readyTaskId, "marketing-seo", `different-${suffix}`),
        MissionConflictError,
      );
      await assert.rejects(
        claim(tenantId, ownerId, ids.otherTaskId, "marketing-seo", `claim-${suffix}`),
        MissionConflictError,
      );
      await assert.rejects(
        claim(tenantId, ownerId, randomUUID(), "marketing-seo", `missing-${suffix}`),
        MissionConflictError,
      );
      await assert.rejects(
        claim(tenantId, ownerId, ids.wrongAgentTaskId, "content-creative", `wrong-agent-${suffix}`),
        TenantAccessError,
      );
      await withOwner(db, tenantId, ownerId, async (tx) => {
        await tx.update(schema.workspaceAgents).set({ enabled: false }).where(
          eq(schema.workspaceAgents.id, ids.agents["sales-analytics"]),
        );
      });
      await assert.rejects(
        claim(tenantId, ownerId, ids.disabledAgentTaskId, "sales-analytics", `disabled-${suffix}`),
        TenantAccessError,
      );
      await withOwner(db, tenantId, ownerId, async (tx) => {
        await tx.update(schema.workspaceAgents).set({ enabled: true }).where(
          eq(schema.workspaceAgents.id, ids.agents["sales-analytics"]),
        );
      });
      await assert.rejects(
        claim(tenantId, ownerId, ids.dependentTaskId, "marketing-seo", `dependency-${suffix}`),
        MissionConflictError,
      );
      await withOwner(db, tenantId, ownerId, async (tx) => {
        await tx.insert(schema.missionTaskDependencies).values({
          tenantId,
          workspaceId: ids.workspaceId,
          missionId: ids.missionId,
          taskId: ids.jarvisDependentTaskId,
          dependsOnTaskId: ids.pendingDependencyId,
        });
      });
      await assert.rejects(
        claim(tenantId, ownerId, ids.jarvisDependentTaskId, "jarvis", `jarvis-consolidation-${suffix}`),
        MissionConflictError,
      );
      for (const taskId of [ids.completedTaskId, ids.cancelledTaskId, ids.blockedTaskId]) {
        await assert.rejects(
          claim(tenantId, ownerId, taskId, "marketing-seo", `terminal-${taskId}`),
          MissionConflictError,
        );
      }
      await assert.rejects(
        claim(otherTenantId, otherOwnerId, ids.readyTaskId, "marketing-seo", `other-tenant-${suffix}`),
        TenantAccessError,
      );

      const concurrentClaims = await Promise.allSettled([
        claim(tenantId, ownerId, ids.concurrentTaskId, "marketing-seo", `race-a-${suffix}`),
        claim(tenantId, ownerId, ids.concurrentTaskId, "marketing-seo", `race-b-${suffix}`),
      ]);
      assert.equal(
        concurrentClaims.filter((result) => result.status === "fulfilled").length,
        1,
      );
      assert.equal(
        concurrentClaims.filter((result) => result.status === "rejected").length,
        1,
      );

      await assert.rejects(
        withOwner(db, tenantId, ownerId, (tx, actor) =>
          persistAgentTaskResultInTransaction(
            tx,
            actor,
            scope,
            initial.run.id,
            { ...structuredOutput, deliverables: [] },
          ),
        ),
        TypeError,
      );
      const beforeValidResult = await withOwner(db, tenantId, ownerId, async (tx) => {
        const [run] = await tx.select().from(schema.agentRuns).where(
          eq(schema.agentRuns.id, initial.run.id),
        );
        const [task] = await tx.select().from(schema.missionTasks).where(
          eq(schema.missionTasks.id, ids.readyTaskId),
        );
        return { run, task };
      });
      assert.equal(beforeValidResult.run.status, "running");
      assert.equal(beforeValidResult.run.output, null);
      assert.equal(beforeValidResult.task.status, "running");

      const savedMarketingRun = await withOwner(db, tenantId, ownerId, (tx, actor) =>
        persistAgentTaskResultInTransaction(
          tx,
          actor,
          scope,
          initial.run.id,
          structuredOutput,
        ),
      );
      assert.equal(savedMarketingRun.expired, false);
      assert.equal(savedMarketingRun.run.status, "succeeded");
      assert.equal(savedMarketingRun.deliverables.length, 1);
      assert.equal(
        savedMarketingRun.deliverables[0].version.submittedByAgentRunId,
        initial.run.id,
      );
      assert.equal(savedMarketingRun.deliverables[0].version.submittedByUserId, null);

      const beneficiary = ids.agents["content-creative"];
      const beneficiaryTask = ids.agentTaskIds["content-creative"];
      const versionId = savedMarketingRun.deliverables[0].version.id;
      await withOwner(db, tenantId, ownerId, (tx) =>
        tx.insert(schema.missionTaskDependencies).values({
          tenantId, workspaceId, missionId, taskId: beneficiaryTask, dependsOnTaskId: ids.readyTaskId,
        }),
      );
      const readContribution = (
        taskId = beneficiaryTask,
        runId = initial.run.id,
        versionIds: string[] = [],
        tenant = tenantId,
        user = ownerId,
        readScope = scope,
      ) => withOwner(db, tenant, user, (tx, actor) =>
        readAgentContributionInTransaction(tx, actor, readScope, { taskId, runId, versionIds }),
      );
      const grantCapability = (permission: AgentPermission) =>
        withOwner(db, tenantId, ownerId, (tx, actor) =>
          grantAgentCapabilityInTransaction(tx, actor, scope, beneficiary, permission),
        );
      const grantContribution = (runId: string, version: string | null) =>
        withOwner(db, tenantId, ownerId, (tx, actor) =>
          grantAgentContributionInTransaction(tx, actor, scope, {
            beneficiaryAgentId: beneficiary, runId, versionId: version,
          }),
        );

      assert.equal((await readContribution()).allowed, false);
      assert.equal((await grantCapability("manage_agent_permissions")).allowed, false);
      await assert.rejects(withOwner(db, tenantId, ownerId, (tx) =>
        tx.insert(schema.agentCapabilityGrants).values({
          tenantId, workspaceId, missionId, beneficiaryAgentId: beneficiary,
          family: "administrative", permission: "manage_shares", grantedByUserId: ownerId,
        }),
      ));
      const capabilityIds = new Map<AgentPermission, string>();
      for (const permission of [
        "read_mission", "read_contribution", "read_run", "read_deliverable", "read_version",
      ] as const) {
        const grant = await grantCapability(permission);
        assert.equal(grant.allowed, true);
        if (grant.allowed) capabilityIds.set(permission, grant.value.id);
      }
      assert.equal((await readContribution()).allowed, false);
      const runGrant = await grantContribution(initial.run.id, null);
      assert.equal(runGrant.allowed, true);
      assert.deepEqual(await grantContribution(initial.run.id, null), runGrant);
      const runOnly = await readContribution();
      assert.equal(runOnly.allowed, true);
      if (runOnly.allowed) {
        assert.equal(runOnly.value.output.summary, structuredOutput.summary);
        assert.equal(JSON.stringify(runOnly.value).includes(structuredOutput.deliverables[0].content), false);
      }
      assert.equal((await readContribution(beneficiaryTask, initial.run.id, [versionId])).allowed, false);
      const versionGrant = await grantContribution(initial.run.id, versionId);
      assert.equal(versionGrant.allowed, true);
      const authorized = await readContribution(beneficiaryTask, initial.run.id, [versionId]);
      assert.equal(authorized.allowed, true);
      if (authorized.allowed) {
        assert.equal(authorized.value.versions[0].content, structuredOutput.deliverables[0].content);
        assert.equal(authorized.value.beneficiaryAgentId, beneficiary);
      }
      assert.equal((await readContribution(ids.readyTaskId)).allowed, false);
      await withOwner(db, tenantId, ownerId, (tx) =>
        tx.insert(schema.missionTaskDependencies).values({
          tenantId, workspaceId, missionId, taskId: ids.wrongAgentTaskId, dependsOnTaskId: ids.readyTaskId,
        }),
      );
      const spoofedInput = {
        taskId: ids.wrongAgentTaskId, runId: initial.run.id, versionIds: [] as string[],
        beneficiaryAgentId: beneficiary,
      };
      assert.equal((await withOwner(db, tenantId, ownerId, (tx, actor) =>
        readAgentContributionInTransaction(tx, actor, scope, spoofedInput),
      )).allowed, false);
      const spoofEvents = await withOwner(db, tenantId, ownerId, (tx) =>
        tx.select({ agentId: sql<string>`${schema.auditEvents.metadata}->>'beneficiaryAgentId'` })
          .from(schema.auditEvents).where(and(
            eq(schema.auditEvents.tenantId, tenantId),
            eq(schema.auditEvents.action, "agent_permission_contribution_read_denied"),
            sql`${schema.auditEvents.metadata}->>'taskId' = ${ids.wrongAgentTaskId}`,
          )),
      );
      assert.equal(spoofEvents.at(-1)?.agentId, ids.agents["marketing-seo"]);
      await withOwner(db, tenantId, ownerId, (tx) =>
        tx.delete(schema.missionTaskDependencies).where(and(
          eq(schema.missionTaskDependencies.tenantId, tenantId),
          eq(schema.missionTaskDependencies.missionId, missionId),
          eq(schema.missionTaskDependencies.taskId, ids.wrongAgentTaskId),
          eq(schema.missionTaskDependencies.dependsOnTaskId, ids.readyTaskId),
        )),
      );
      assert.equal((await readContribution(beneficiaryTask, randomUUID())).allowed, false);
      assert.equal((await readContribution(beneficiaryTask, initial.run.id, [randomUUID()])).allowed, false);
      assert.equal((await readContribution(beneficiaryTask, initial.run.id, [], otherTenantId, otherOwnerId)).allowed, false);
      assert.equal((await readContribution(beneficiaryTask, initial.run.id, [], tenantId, ownerId, {
        workspaceId: randomUUID(), missionId: scope.missionId,
      })).allowed, false);
      const foreignGrantRows = await withOwner(db, otherTenantId, otherOwnerId, (tx) =>
        tx.select().from(schema.agentContributionGrants).where(eq(schema.agentContributionGrants.runId, initial.run.id)),
      );
      assert.deepEqual(foreignGrantRows, []);
      await assert.rejects(withOwner(db, otherTenantId, otherOwnerId, (tx) =>
        tx.insert(schema.agentContributionGrants).values({
          tenantId, workspaceId, missionId, beneficiaryAgentId: beneficiary,
          producerAgentId: ids.agents["marketing-seo"], runId: initial.run.id,
          contentHash: "0".repeat(64), grantedByUserId: otherOwnerId,
        }),
      ));
      await assert.rejects(withOwner(db, tenantId, ownerId, (tx) =>
        tx.insert(schema.agentContributionGrants).values({
          tenantId, workspaceId, missionId, beneficiaryAgentId: ids.agents.jarvis,
          producerAgentId: ids.agents.jarvis, runId: initial.run.id,
          contentHash: "0".repeat(64), grantedByUserId: ownerId,
        }),
      ));
      const newRunId = randomUUID();
      await withOwner(db, tenantId, ownerId, (tx) =>
        tx.insert(schema.agentRuns).values({
          id: newRunId, tenantId, workspaceId, missionId, taskId: ids.readyTaskId,
          workspaceAgentId: ids.agents["marketing-seo"], status: "succeeded", attempt: 2,
          output: { ...structuredOutput, summary: "Nouvelle exécution privée" },
        }),
      );
      assert.equal((await readContribution(beneficiaryTask, newRunId)).allowed, false);
      await assert.rejects(withOwner(db, tenantId, ownerId, (tx) =>
        tx.insert(schema.agentContributionGrants).values({
          tenantId, workspaceId, missionId, beneficiaryAgentId: ids.agents.jarvis,
          producerAgentId: ids.agents["marketing-seo"], runId: newRunId, versionId,
          contentHash: "0".repeat(64), grantedByUserId: ownerId,
        }),
      ));
      await withOwner(db, tenantId, ownerId, (tx) =>
        tx.delete(schema.agentRuns).where(eq(schema.agentRuns.id, newRunId)),
      );
      await withOwner(db, tenantId, ownerId, async (tx) => {
        await tx.update(schema.workspaceAgents).set({ enabled: false }).where(eq(schema.workspaceAgents.id, beneficiary));
      });
      assert.equal((await readContribution()).allowed, false);
      await withOwner(db, tenantId, ownerId, async (tx) => {
        await tx.update(schema.workspaceAgents).set({ enabled: true }).where(eq(schema.workspaceAgents.id, beneficiary));
        await tx.update(schema.agentRuns).set({ output: { ...structuredOutput, summary: "Résultat modifié" } })
          .where(eq(schema.agentRuns.id, initial.run.id));
      });
      assert.equal((await readContribution()).allowed, false);
      await withOwner(db, tenantId, ownerId, async (tx) => {
        await tx.update(schema.agentRuns).set({ output: structuredOutput }).where(eq(schema.agentRuns.id, initial.run.id));
        await tx.update(schema.missionDeliverableVersions).set({ content: "Contenu modifié" })
          .where(eq(schema.missionDeliverableVersions.id, versionId));
      });
      assert.equal((await readContribution(beneficiaryTask, initial.run.id, [versionId])).allowed, false);
      const newVersionId = randomUUID();
      await withOwner(db, tenantId, ownerId, async (tx) => {
        await tx.update(schema.missionDeliverableVersions).set({ content: structuredOutput.deliverables[0].content })
          .where(eq(schema.missionDeliverableVersions.id, versionId));
        await tx.insert(schema.missionDeliverableVersions).values({
          id: newVersionId,
          tenantId,
          workspaceId,
          missionId,
          deliverableId: savedMarketingRun.deliverables[0].deliverable.id,
          version: 2,
          content: "Nouvelle version privée",
          submittedByAgentRunId: initial.run.id,
        });
      });
      assert.equal((await readContribution(beneficiaryTask, initial.run.id, [versionId])).allowed, true);
      assert.equal((await readContribution(beneficiaryTask, initial.run.id, [newVersionId])).allowed, false);
      assert.equal((await grantContribution(initial.run.id, newVersionId)).allowed, true);
      assert.equal((await readContribution(beneficiaryTask, initial.run.id, [newVersionId])).allowed, true);
      const capabilityId = capabilityIds.get("read_run");
      assert.ok(capabilityId);
      await withOwner(db, tenantId, ownerId, (tx, actor) =>
        revokeAgentCapabilityInTransaction(tx, actor, scope, capabilityId),
      );
      assert.equal((await readContribution()).allowed, false);
      assert.equal((await grantCapability("read_run")).allowed, true);
      if (versionGrant.allowed) {
        assert.equal((await withOwner(db, tenantId, ownerId, (tx, actor) =>
          revokeAgentContributionInTransaction(tx, actor, scope, versionGrant.value.id),
        )).allowed, true);
      }
      assert.equal((await readContribution(beneficiaryTask, initial.run.id, [versionId])).allowed, false);
      const permissionEvents = await withOwner(db, tenantId, ownerId, (tx) =>
        tx.select().from(schema.auditEvents).where(eq(schema.auditEvents.tenantId, tenantId)),
      );
      assert.ok(permissionEvents.some((event) => event.action === "agent_permission_contribution_read_denied"));
      assert.ok(permissionEvents.some((event) => event.action === "agent_permission_contribution_read_allowed"));
      assert.ok(permissionEvents.some((event) => event.action === "agent_permission_contribution_revoke_allowed"));
      assert.equal(JSON.stringify(permissionEvents).includes(structuredOutput.deliverables[0].content), false);

      for (const agentId of AGENT_IDS.filter((id) => id !== "marketing-seo")) {
        const run = await claim(
          tenantId,
          ownerId,
          ids.agentTaskIds[agentId],
          agentId,
          `${agentId}-${suffix}`,
        );
        assert.equal(run.run.workspaceAgentId, ids.agents[agentId]);
        const saved = await withOwner(db, tenantId, ownerId, (tx, actor) =>
          persistAgentTaskResultInTransaction(
            tx,
            actor,
            scope,
            run.run.id,
            structuredOutput,
          ),
        );
        assert.equal(saved.run.status, "succeeded");
        assert.equal(saved.deliverables[0].version.submittedByAgentRunId, run.run.id);
      }

      const failedRun = await claim(
        tenantId,
        ownerId,
        ids.otherTaskId,
        "marketing-seo",
        `failed-${suffix}`,
      );
      const failureTime = new Date();
      const failure = await withOwner(db, tenantId, ownerId, (tx, actor) =>
        failAgentTaskRunInTransaction(
          tx,
          actor,
          scope,
          failedRun.run.id,
          "openai-503",
          failureTime,
          true,
        ),
      );
      assert.equal(failure.failed, true);
      assert.equal(failure.run.status, "failed");
      const failedState = await withOwner(db, tenantId, ownerId, async (tx) => {
        const [run] = await tx.select().from(schema.agentRuns).where(
          eq(schema.agentRuns.id, failedRun.run.id),
        );
        const [task] = await tx.select().from(schema.missionTasks).where(
          eq(schema.missionTasks.id, ids.otherTaskId),
        );
        return { run, task };
      });
      assert.equal(failedState.run.status, "failed");
      assert.equal(failedState.run.output, null);
      assert.equal(failedState.run.retryable, true);
      assert.equal(failedState.task.status, "failed");
      assert.ok(failedState.task.nextAttemptAt);
      assert.ok(failedState.task.nextAttemptAt > failureTime);
      const failedReplay = await claim(
        tenantId,
        ownerId,
        ids.otherTaskId,
        "marketing-seo",
        `failed-${suffix}`,
      );
      assert.equal(failedReplay.idempotentReplay, true);
      assert.equal(failedReplay.run.status, "failed");
      await withOwner(db, tenantId, ownerId, async (tx) => {
        await tx.update(schema.missionTasks).set({
          nextAttemptAt: new Date(failureTime.getTime() - 1),
        }).where(eq(schema.missionTasks.id, ids.otherTaskId));
      });
      const retryAttempt = await claim(
        tenantId,
        ownerId,
        ids.otherTaskId,
        "marketing-seo",
        `failed-retry-${suffix}`,
      );
      assert.equal(retryAttempt.run.attempt, 2);
      await withOwner(db, tenantId, ownerId, (tx, actor) =>
        failAgentTaskRunInTransaction(
          tx,
          actor,
          scope,
          retryAttempt.run.id,
          "test-cleanup",
        ),
      );

      const outputRun = await claim(
        tenantId,
        ownerId,
        ids.outputTaskId,
        "marketing-seo",
        `output-${suffix}`,
      );
      const retryRun = await claim(
        tenantId,
        ownerId,
        ids.retryTaskId,
        "marketing-seo",
        `retry-${suffix}`,
      );
      const expiredAt = new Date(Date.now() - 60_000);
      await withOwner(db, tenantId, ownerId, async (tx) => {
        await tx.update(schema.agentRuns).set({
          leaseExpiresAt: expiredAt,
          output: { phase: "agent-task-dispatched" },
        }).where(eq(schema.agentRuns.id, outputRun.run.id));
        await tx.update(schema.agentRuns).set({
          leaseExpiresAt: expiredAt,
        }).where(eq(schema.agentRuns.id, retryRun.run.id));
      });
      const recovered = await withOwner(db, tenantId, ownerId, (tx, actor) =>
        recoverExpiredAgentRunsInTransaction(tx, actor, scope),
      );
      assert.deepEqual(
        recovered.map(({ recovery }) => recovery).sort(),
        ["manual-review", "retryable"],
      );
      const recoveredTasks = await withOwner(db, tenantId, ownerId, async (tx) =>
        tx.select({
          id: schema.missionTasks.id,
          status: schema.missionTasks.status,
        }).from(schema.missionTasks).where(and(
          eq(schema.missionTasks.tenantId, tenantId),
          eq(schema.missionTasks.workspaceId, ids.workspaceId),
          eq(schema.missionTasks.missionId, ids.missionId),
        )),
      );
      assert.equal(
        recoveredTasks.find(({ id }) => id === ids.outputTaskId)?.status,
        "blocked",
      );
      assert.equal(
        recoveredTasks.find(({ id }) => id === ids.retryTaskId)?.status,
        "failed",
      );
      const events = await withOwner(db, tenantId, ownerId, (tx) =>
        tx.select({ action: schema.missionEvents.action })
          .from(schema.missionEvents)
          .where(and(
            eq(schema.missionEvents.tenantId, tenantId),
            eq(schema.missionEvents.workspaceId, ids.workspaceId),
            eq(schema.missionEvents.missionId, ids.missionId),
          )),
      );
      assert.ok(events.some(({ action }) => action === "agent_run_claimed"));
      assert.equal(
        events.filter(({ action }) => action === "agent_run_recovered").length,
        2,
      );

      await withOwner(db, tenantId, ownerId, async (tx) => {
        await tx.update(schema.missionTasks).set({ status: "succeeded" }).where(
          eq(schema.missionTasks.id, ids.pendingDependencyId),
        );
      });
      const previousFetch = globalThis.fetch;
      const previousApiKey = process.env.OPENAI_API_KEY;
      let workerCalls = 0;
      let releaseBothCalls: (() => void) | undefined;
      const bothCallsStarted = new Promise<void>((resolve) => {
        releaseBothCalls = resolve;
      });
      process.env.OPENAI_API_KEY = "test-only-worker-key";
      globalThis.fetch = async () => {
        workerCalls += 1;
        if (workerCalls === 2) releaseBothCalls?.();
        await bothCallsStarted;
        return Response.json({
          choices: [{ message: { content: JSON.stringify(structuredOutput) } }],
        });
      };
      try {
        const [workerA, workerB] = await Promise.all([
          runAgentTaskWorkerBatch({
            tenantId,
            userId: ownerId,
            maxTasks: 1,
          }),
          runAgentTaskWorkerBatch({
            tenantId,
            userId: ownerId,
            maxTasks: 1,
          }),
        ]);
        assert.equal(workerCalls, 2);
        assert.equal(workerA.processed.length, 1);
        assert.equal(workerB.processed.length, 1);
        assert.notEqual(workerA.processed[0].taskId, workerB.processed[0].taskId);
        assert.equal(workerA.processed[0].status, "succeeded");
        assert.equal(workerB.processed[0].status, "succeeded");
        assert.ok(workerA.withSatisfiedDependencies >= 2);
        assert.ok(workerB.withSatisfiedDependencies >= 2);
        const dependentRuns = await withOwner(db, tenantId, ownerId, (tx) =>
          tx.select({ taskId: schema.agentRuns.taskId }).from(schema.agentRuns).where(and(
            eq(schema.agentRuns.tenantId, tenantId),
            eq(schema.agentRuns.missionId, ids.missionId),
            inArray(schema.agentRuns.taskId, [ids.dependentTaskId, ids.jarvisDependentTaskId]),
          )),
        );
        assert.deepEqual(dependentRuns, []);
      } finally {
        globalThis.fetch = previousFetch;
        if (previousApiKey === undefined) delete process.env.OPENAI_API_KEY;
        else process.env.OPENAI_API_KEY = previousApiKey;
      }
      const dependentTarget = randomUUID();
      await withOwner(db, tenantId, ownerId, async (tx) => {
        await tx.update(schema.missionTasks).set({ status: "blocked" }).where(and(
          eq(schema.missionTasks.tenantId, tenantId),
          eq(schema.missionTasks.missionId, missionId),
          inArray(schema.missionTasks.status, ["pending", "failed"]),
        ));
        await tx.insert(schema.missionTasks).values({
          id: dependentTarget, tenantId, workspaceId, missionId,
          assignedAgentId: ids.agents["marketing-seo"],
          description: "Utiliser la contribution explicitement autorisée",
        });
        await tx.insert(schema.missionTaskDependencies).values({
          tenantId, workspaceId, missionId, taskId: dependentTarget, dependsOnTaskId: ids.readyTaskId,
        });
      });
      const workerConfig = { tenantId, userId: ownerId, maxTasks: 1 };
      assert.deepEqual((await runAgentTaskWorkerBatch(workerConfig)).processed, []);
      for (const permission of ["read_contribution", "read_run", "read_deliverable", "read_version"] as const) {
        const grant = await withOwner(db, tenantId, ownerId, (tx, actor) =>
          grantAgentCapabilityInTransaction(tx, actor, scope, ids.agents["marketing-seo"], permission),
        );
        assert.equal(grant.allowed, true);
      }
      const marketingGrants: string[] = [];
      for (const version of [null, versionId, newVersionId]) {
        const grant = await withOwner(db, tenantId, ownerId, (tx, actor) =>
          grantAgentContributionInTransaction(tx, actor, scope, {
            beneficiaryAgentId: ids.agents["marketing-seo"], runId: initial.run.id, versionId: version,
          }),
        );
        assert.equal(grant.allowed, true);
        if (grant.allowed) marketingGrants.push(grant.value.id);
      }
      assert.equal((await withOwner(db, tenantId, ownerId, (tx, actor) =>
        revokeAgentContributionInTransaction(tx, actor, scope, marketingGrants[2]),
      )).allowed, true);
      assert.deepEqual((await runAgentTaskWorkerBatch(workerConfig)).processed, []);
      const restoredVersionGrant = await withOwner(db, tenantId, ownerId, (tx, actor) =>
        grantAgentContributionInTransaction(tx, actor, scope, {
          beneficiaryAgentId: ids.agents["marketing-seo"], runId: initial.run.id, versionId: newVersionId,
        }),
      );
      assert.equal(restoredVersionGrant.allowed, true);

      const previousDependentFetch = globalThis.fetch;
      const previousDependentKey = process.env.OPENAI_API_KEY;
      let releaseCall: (() => void) | undefined;
      let notifyCall: (() => void) | undefined;
      const callStarted = new Promise<void>((resolve) => { notifyCall = resolve; });
      const callReleased = new Promise<void>((resolve) => { releaseCall = resolve; });
      let sentBody = "";
      process.env.OPENAI_API_KEY = "test-only-worker-key";
      globalThis.fetch = async (_url, init) => {
        sentBody = String(init?.body);
        notifyCall?.();
        await callReleased;
        return Response.json({ choices: [{ message: { content: JSON.stringify(structuredOutput) } }] });
      };
      try {
        const workerPromise = runAgentTaskWorkerBatch(workerConfig);
        await Promise.race([
          callStarted,
          workerPromise.then(() => { throw new Error("Le worker n’a pas réclamé la tâche autorisée."); }),
        ]);
        await assert.rejects(withOwner(db, tenantId, ownerId, (tx) =>
          tx.execute(sql`select id from missions where id = ${missionId} for update nowait`),
        ));
        if (!restoredVersionGrant.allowed) throw new Error("Autorisation de version absente.");
        const revokeDuringCall = withOwner(db, tenantId, ownerId, (tx, actor) =>
          revokeAgentContributionInTransaction(tx, actor, scope, restoredVersionGrant.value.id),
        );
        releaseCall?.();
        const authorizedWorker = await workerPromise;
        assert.equal((await revokeDuringCall).allowed, true);
        assert.equal(authorizedWorker.processed[0]?.taskId, dependentTarget);
        assert.equal(authorizedWorker.processed[0]?.status, "succeeded");
        assert.ok(sentBody.includes(structuredOutput.deliverables[0].content));
        assert.ok(sentBody.includes("Nouvelle version privée"));
        const [executedRun] = await withOwner(db, tenantId, ownerId, (tx) =>
          tx.select().from(schema.agentRuns).where(eq(schema.agentRuns.taskId, dependentTarget)),
        );
        assert.equal(JSON.stringify(executedRun.input).includes("Nouvelle version privée"), false);
        const nextTarget = randomUUID();
        await withOwner(db, tenantId, ownerId, async (tx) => {
          await tx.insert(schema.missionTasks).values({
            id: nextTarget, tenantId, workspaceId, missionId,
            assignedAgentId: ids.agents["marketing-seo"], description: "Reprise après révocation",
          });
          await tx.insert(schema.missionTaskDependencies).values({
            tenantId, workspaceId, missionId, taskId: nextTarget, dependsOnTaskId: ids.readyTaskId,
          });
        });
        assert.deepEqual((await runAgentTaskWorkerBatch(workerConfig)).processed, []);
        assert.equal((await withOwner(db, tenantId, ownerId, (tx, actor) =>
          grantAgentContributionInTransaction(tx, actor, scope, {
            beneficiaryAgentId: ids.agents["marketing-seo"], runId: initial.run.id, versionId: newVersionId,
          }),
        )).allowed, true);
        const staleTasks = Array.from({ length: 21 }, () => randomUUID());
        await withOwner(db, tenantId, ownerId, async (tx) => {
          await tx.update(schema.agentRuns).set({
            output: { ...structuredOutput, summary: "Résultat modifié non autorisé" },
          }).where(eq(schema.agentRuns.id, initial.run.id));
          await tx.insert(schema.missionTasks).values(staleTasks.map((id) => ({
            id, tenantId, workspaceId, missionId,
            assignedAgentId: ids.agents["marketing-seo"], description: "Dépendance périmée",
          })));
          await tx.insert(schema.missionTaskDependencies).values(staleTasks.map((taskId) => ({
            tenantId, workspaceId, missionId, taskId, dependsOnTaskId: ids.readyTaskId,
          })));
        });
        const independentTarget = randomUUID();
        await withOwner(db, tenantId, ownerId, (tx) =>
          tx.insert(schema.missionTasks).values({
            id: independentTarget, tenantId, workspaceId, missionId,
            assignedAgentId: ids.agents["marketing-seo"], description: "Tâche indépendante disponible",
          }),
        );
        const pagedWorker = await runAgentTaskWorkerBatch(workerConfig);
        assert.equal(pagedWorker.processed[0]?.taskId, independentTarget);
        assert.equal(pagedWorker.processed[0]?.status, "succeeded");
        assert.equal(sentBody.includes("Résultat modifié non autorisé"), false);
      } finally {
        releaseCall?.();
        globalThis.fetch = previousDependentFetch;
        if (previousDependentKey === undefined) delete process.env.OPENAI_API_KEY;
        else process.env.OPENAI_API_KEY = previousDependentKey;
      }
      const isolatedWorker = await runAgentTaskWorkerBatch({
        tenantId: otherTenantId,
        userId: otherOwnerId,
        maxTasks: 1,
      });
      assert.deepEqual(isolatedWorker.processed, []);
    } finally {
      for (const [tenant, user] of [
        [tenantId, ownerId],
        [otherTenantId, otherOwnerId],
      ]) {
        await db.transaction(async (tx) => {
          await setTenant(tx, tenant, user, false);
          await tx.delete(schema.tenants).where(eq(schema.tenants.id, tenant));
        });
      }
      await db.delete(schema.users).where(inArray(schema.users.id, [ownerId, otherOwnerId]));
    }
  },
);

test("Jarvis récupère uniquement les contributions et versions autorisées", {
  skip: !testDatabaseUrl || "This integration scenario depends on the disabled automatic worker.",
}, async () => {
  const db = getTestDatabase();
  const tenantId = randomUUID();
  const otherTenantId = randomUUID();
  const ownerId = randomUUID();
  const otherOwnerId = randomUUID();
  const memberId = randomUUID();
  const workspaceId = randomUUID();
  const missionId = randomUUID();
  const jarvisId = randomUUID();
  const producerId = randomUUID();
  const secondProducerId = randomUUID();
  const jarvisTaskId = randomUUID();
  const taskId = randomUUID();
  const missingTaskId = randomUUID();
  const runId = randomUUID();
  const deliverableId = randomUUID();
  const versionId = randomUUID();
  const scope = { workspaceId, missionId };
  const originalFetch = globalThis.fetch;
  const originalApiKey = process.env.OPENAI_API_KEY;
  let modelCalls = 0;
  process.env.OPENAI_API_KEY = "test-key-not-real";
  globalThis.fetch = async () => {
    modelCalls += 1;
    throw new Error("La consolidation autonome ne doit pas appeler le fournisseur.");
  };
  await db.insert(schema.users).values([
    { id: ownerId, email: `${ownerId}@example.test` },
    { id: otherOwnerId, email: `${otherOwnerId}@example.test` },
    { id: memberId, email: `${memberId}@example.test` },
  ]);
  try {
    for (const [tenant, user] of [[tenantId, ownerId], [otherTenantId, otherOwnerId]]) {
      await db.transaction(async (tx) => {
        await setTenant(tx, tenant, user, false);
        await tx.insert(schema.tenants).values({ id: tenant, name: "Test", slug: tenant });
        await tx.insert(schema.tenantMemberships).values({ tenantId: tenant, userId: user, role: "owner" });
      });

    }
    await db.transaction(async (tx) => {
      await setTenant(tx, tenantId, memberId, false);
      await tx.insert(schema.tenantMemberships).values({ tenantId, userId: memberId, role: "member" });
    });
    await withOwner(db, tenantId, ownerId, async (tx) => {
      await tx.insert(schema.workspaces).values({ id: workspaceId, tenantId, name: "Test", slug: "test" });
      await tx.insert(schema.missions).values({
        id: missionId, tenantId, workspaceId, request: "Test", objective: "Objectif réel",
        createdByUserId: ownerId, lifecycle: "in_progress",
      });
      await tx.insert(schema.missionShares).values({ tenantId, workspaceId, missionId, userId: memberId, canValidate: true });
      await tx.insert(schema.workspaceAgents).values([
        { id: jarvisId, tenantId, workspaceId, profileKey: "jarvis", name: "Jarvis" },
        { id: producerId, tenantId, workspaceId, profileKey: "marketing-seo", name: "Alex" },
        { id: secondProducerId, tenantId, workspaceId, profileKey: "content-creative", name: "Lina" },
      ]);
      await tx.insert(schema.missionTasks).values([
        { id: jarvisTaskId, tenantId, workspaceId, missionId, assignedAgentId: jarvisId, description: "Coordination" },
        { id: taskId, tenantId, workspaceId, missionId, assignedAgentId: producerId, description: "Analyse", status: "succeeded" },
        { id: missingTaskId, tenantId, workspaceId, missionId, assignedAgentId: secondProducerId, description: "Absente", status: "succeeded" },
      ]);
      await tx.insert(schema.missionTaskDependencies).values([taskId, missingTaskId].map((dependsOnTaskId) => ({
        tenantId, workspaceId, missionId, taskId: jarvisTaskId, dependsOnTaskId,
      })));
      await tx.insert(schema.agentRuns).values({
        id: runId, tenantId, workspaceId, missionId, taskId, workspaceAgentId: producerId,
        status: "succeeded", output: structuredOutput, completedAt: new Date(),
      });
      await tx.insert(schema.missionDeliverables).values({
        id: deliverableId, tenantId, workspaceId, missionId, taskId, title: "Livrable textuel", status: "submitted",
      });
      await tx.insert(schema.missionDeliverableVersions).values({
        id: versionId, tenantId, workspaceId, missionId, deliverableId,
        version: 1, content: "Contenu de test à valider.", submittedByAgentRunId: runId,
      });
    });
    const read = (tenant = tenantId, user = ownerId, targetScope = scope, task = jarvisTaskId) =>
      withTenantContext(user, tenant, (tx, actor) =>
        getJarvisContributionsInTransaction(tx, actor, targetScope, task),
      );
    const consolidate = (key: string, tenant = tenantId, user = ownerId, targetScope = scope) =>
      withTenantContext(user, tenant, (tx, actor) =>
        consolidateJarvisMissionInTransaction(tx, actor, targetScope, jarvisTaskId, key),
      );
    assert.equal((await read()).allowed, false);
    assert.equal((await consolidate("denied")).kind, "denied");
    assert.equal((await read(otherTenantId, otherOwnerId)).allowed, false);
    assert.equal((await read(tenantId, ownerId, { ...scope, workspaceId: randomUUID() })).allowed, false);
    assert.equal((await read(tenantId, ownerId, scope, taskId)).allowed, false);
    let consolidationCapabilityId: string | undefined;
    for (const permission of [
      "read_mission", "read_contribution", "read_run", "read_deliverable", "read_version", "prepare_consolidation",
    ] as const) {
      const grant = await withOwner(db, tenantId, ownerId, (tx, actor) =>
        grantAgentCapabilityInTransaction(tx, actor, scope, jarvisId, permission),
      );
      assert.equal(grant.allowed, true);
      if (grant.allowed && permission === "prepare_consolidation") consolidationCapabilityId = grant.value.id;
    }
    assert.equal((await read(tenantId, memberId)).allowed, false);
    let result = await read();
    assert.equal(result.allowed, true);
    if (!result.allowed) throw new Error("Jarvis refusé.");
    assert.equal(result.value.contributions.find((item) => item.taskId === taskId)?.status, "unauthorized");
    assert.equal(result.value.contributions.find((item) => item.taskId === missingTaskId)?.status, "missing");
    assert.equal(result.value.completeness.canConsolidate, false);
    assert.equal(JSON.stringify(result.value).includes(structuredOutput.summary), false);
    assert.equal((await consolidate("unauthorized")).kind, "incomplete");
    assert.equal((await consolidate("cross-tenant", otherTenantId, otherOwnerId)).kind, "denied");
    assert.equal((await consolidate("wrong-workspace", tenantId, ownerId, { ...scope, workspaceId: randomUUID() })).kind, "denied");
    assert.equal((await consolidate("shared-member", tenantId, memberId)).kind, "denied");
    assert.equal(modelCalls, 0);

    const grantRun = () => withOwner(db, tenantId, ownerId, (tx, actor) =>
      grantAgentContributionInTransaction(tx, actor, scope, { beneficiaryAgentId: jarvisId, runId, versionId: null }),
    );
    const grantVersion = (id: string) => withOwner(db, tenantId, ownerId, (tx, actor) =>
      grantAgentContributionInTransaction(tx, actor, scope, { beneficiaryAgentId: jarvisId, runId, versionId: id }),
    );
    const runGrant = await grantRun();
    assert.equal(runGrant.allowed, true);
    assert.equal((await grantVersion(versionId)).allowed, true);
    result = await read();
    if (!result.allowed) throw new Error("Jarvis refusé.");
    const available = result.value.contributions.find((item) => item.taskId === taskId);
    assert.equal(available?.status, "available");
    assert.equal(available.result?.output.summary, structuredOutput.summary);
    assert.equal(available.result?.deliverables[0].version, 1);
    assert.equal(available.result?.deliverables[0].validationStatus, "submitted");
    assert.equal(result.value.completeness.pendingValidation, 1);
    assert.equal(result.value.completeness.canConsolidate, false);
    assert.equal((await consolidate("missing")).kind, "incomplete");
    assert.equal(modelCalls, 0);

    for (const status of ["pending", "running", "blocked"] as const) {
      await withOwner(db, tenantId, ownerId, (tx) =>
        tx.update(schema.missionTasks).set({ status }).where(eq(schema.missionTasks.id, missingTaskId)),
      );
      result = await read();
      assert.ok(result.allowed && result.value.contributions.find((item) => item.taskId === missingTaskId)?.status === status);
      assert.ok(result.allowed && !result.value.completeness.canConsolidate);
    }
    const secondRunId = randomUUID();
    const secondDeliverableId = randomUUID();
    const secondVersionId = randomUUID();
    await withOwner(db, tenantId, ownerId, async (tx) => {
      await tx.update(schema.missionTasks).set({ status: "succeeded" }).where(eq(schema.missionTasks.id, missingTaskId));
      await tx.insert(schema.agentRuns).values({
        id: secondRunId, tenantId, workspaceId, missionId, taskId: missingTaskId,
        workspaceAgentId: secondProducerId, status: "succeeded", output: structuredOutput, completedAt: new Date(),
      });
      await tx.insert(schema.missionDeliverables).values({
        id: secondDeliverableId, tenantId, workspaceId, missionId, taskId: missingTaskId,
        title: "Deuxième livrable", status: "submitted",
      });
      await tx.insert(schema.missionDeliverableVersions).values({
        id: secondVersionId, tenantId, workspaceId, missionId, deliverableId: secondDeliverableId,
        version: 1, content: "Deuxième contribution", submittedByAgentRunId: secondRunId,
      });
    });
    for (const id of [null, secondVersionId]) {
      const grant = await withOwner(db, tenantId, ownerId, (tx, actor) =>
        grantAgentContributionInTransaction(tx, actor, scope, { beneficiaryAgentId: jarvisId, runId: secondRunId, versionId: id }),
      );
      assert.equal(grant.allowed, true);
    }
    result = await read();
    assert.ok(result.allowed && result.value.completeness.available === 2 && result.value.completeness.canConsolidate);
    assert.ok(result.allowed && result.value.contributions.some((item) =>
      item.producer?.id === secondProducerId && item.result?.deliverables[0].content === "Deuxième contribution"));

    await assert.rejects(consolidate("standalone-disabled"), MissionConflictError);
    assert.equal(modelCalls, 0);

    await withOwner(db, tenantId, ownerId, (tx) =>
      tx.delete(schema.missionTaskDependencies).where(and(
        eq(schema.missionTaskDependencies.tenantId, tenantId),
        eq(schema.missionTaskDependencies.missionId, missionId),
        eq(schema.missionTaskDependencies.taskId, jarvisTaskId),
        eq(schema.missionTaskDependencies.dependsOnTaskId, missingTaskId),
      )),
    );
    result = await read();
    assert.ok(result.allowed && result.value.completeness.canConsolidate);
    const newVersionId = randomUUID();
    await withOwner(db, tenantId, ownerId, (tx) =>
      tx.insert(schema.missionDeliverableVersions).values({
        id: newVersionId, tenantId, workspaceId, missionId, deliverableId,
        version: 2, content: "Nouvelle version privée", submittedByAgentRunId: runId,
      }),
    );
    result = await read();
    assert.ok(result.allowed && result.value.contributions[0].status === "unauthorized");
    assert.ok(result.allowed && !JSON.stringify(result.value).includes("Nouvelle version privée"));
    const newGrant = await grantVersion(newVersionId);
    assert.equal(newGrant.allowed, true);
    result = await read();
    assert.ok(result.allowed && result.value.contributions[0].result?.deliverables[0].version === 2);
    if (!newGrant.allowed) throw new Error("Autorisation absente.");
    await withOwner(db, tenantId, ownerId, (tx, actor) =>
      revokeAgentContributionInTransaction(tx, actor, scope, newGrant.value.id),
    );
    result = await read();
    assert.ok(result.allowed && result.value.completeness.unauthorized === 1);
    assert.ok(result.allowed && !result.value.completeness.canConsolidate);

    await withOwner(db, tenantId, ownerId, (tx) =>
      tx.update(schema.agentRuns).set({ status: "failed" }).where(eq(schema.agentRuns.id, runId)),
    );
    result = await read();
    assert.ok(result.allowed && result.value.completeness.failed === 1);
    const callsBeforeFailure = modelCalls;
    assert.equal((await consolidate("failed-run")).kind, "incomplete");
    assert.equal(modelCalls, callsBeforeFailure);
    await withOwner(db, tenantId, ownerId, (tx) =>
      tx.update(schema.agentRuns).set({ status: "succeeded", output: {} }).where(eq(schema.agentRuns.id, runId)),
    );
    if (!runGrant.allowed) throw new Error("Autorisation absente.");
    await withOwner(db, tenantId, ownerId, (tx, actor) =>
      revokeAgentContributionInTransaction(tx, actor, scope, runGrant.value.id),
    );
    const emptyGrant = await grantRun();
    assert.equal(emptyGrant.allowed, true);
    assert.equal((await grantVersion(newVersionId)).allowed, true);
    result = await read();
    assert.ok(result.allowed && result.value.completeness.empty === 1);
    await withOwner(db, tenantId, ownerId, (tx) =>
      tx.update(schema.agentRuns).set({ output: null }).where(eq(schema.agentRuns.id, runId)),
    );
    result = await read();
    assert.ok(result.allowed && result.value.completeness.missing === 1);

    await withOwner(db, tenantId, ownerId, (tx) =>
      tx.update(schema.agentRuns).set({ output: { summary: "Résultat invalide" } }).where(eq(schema.agentRuns.id, runId)),
    );
    result = await read();
    assert.ok(result.allowed && result.value.completeness.unauthorized === 1);
    if (!emptyGrant.allowed) throw new Error("Autorisation absente.");
    await withOwner(db, tenantId, ownerId, (tx, actor) =>
      revokeAgentContributionInTransaction(tx, actor, scope, emptyGrant.value.id),
    );
    assert.equal((await grantRun()).allowed, true);
    result = await read();
    assert.ok(result.allowed && result.value.completeness.invalid === 1);

    const replacementRunId = randomUUID();
    const replacementVersionId = randomUUID();
    await withOwner(db, tenantId, ownerId, async (tx) => {
      await tx.insert(schema.agentRuns).values({
        id: replacementRunId, tenantId, workspaceId, missionId, taskId, workspaceAgentId: producerId,
        attempt: 2, status: "succeeded", output: { ...structuredOutput, summary: "Nouveau résultat privé" },
        completedAt: new Date(),
      });
      await tx.insert(schema.missionDeliverableVersions).values({
        id: replacementVersionId, tenantId, workspaceId, missionId, deliverableId, version: 3,
        content: "Nouvelle exécution privée", submittedByAgentRunId: replacementRunId,
      });
    });
    result = await read();
    assert.ok(result.allowed && result.value.completeness.unauthorized === 1);
    assert.ok(result.allowed && !JSON.stringify(result.value).includes("Nouveau résultat privé"));
    for (const id of [null, replacementVersionId]) {
      assert.equal((await withOwner(db, tenantId, ownerId, (tx, actor) =>
        grantAgentContributionInTransaction(tx, actor, scope, { beneficiaryAgentId: jarvisId, runId: replacementRunId, versionId: id }),
      )).allowed, true);
    }
    result = await read();
    assert.ok(result.allowed && result.value.contributions[0].result?.output.summary === "Nouveau résultat privé");

    assert.ok(consolidationCapabilityId);
    await withOwner(db, tenantId, ownerId, (tx, actor) =>
      revokeAgentCapabilityInTransaction(tx, actor, scope, consolidationCapabilityId),
    );
    assert.equal((await read()).allowed, false);
    const callsBeforeRevocation = modelCalls;
    assert.equal((await consolidate("revoked")).kind, "denied");
    assert.equal(modelCalls, callsBeforeRevocation);
    assert.equal((await withOwner(db, tenantId, ownerId, (tx, actor) =>
      grantAgentCapabilityInTransaction(tx, actor, scope, jarvisId, "prepare_consolidation"),
    )).allowed, true);
    await withOwner(db, tenantId, ownerId, (tx) =>
      tx.update(schema.workspaceAgents).set({ enabled: false }).where(eq(schema.workspaceAgents.id, jarvisId)),
    );
    assert.equal((await read()).allowed, false);
    assert.equal((await consolidate("disabled-agent")).kind, "denied");
    const audit = await withOwner(db, tenantId, ownerId, (tx) =>
      tx.select().from(schema.auditEvents).where(eq(schema.auditEvents.tenantId, tenantId)),
    );
    assert.ok(audit.some((event) => event.action === "jarvis_contributions_denied"));
    assert.ok(audit.some((event) => event.action === "jarvis_contributions_read"));
    assert.ok(audit.some((event) => event.action === "jarvis_consolidation_blocked"));
    assert.equal(JSON.stringify(audit).includes("Nouvelle version privée"), false);
    assert.equal(JSON.stringify(audit).includes("Synthèse des contributions autorisées."), false);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalApiKey;
    for (const [tenant, user] of [[tenantId, ownerId], [otherTenantId, otherOwnerId]]) {
      await db.transaction(async (tx) => {
        await setTenant(tx, tenant, user, false);
        await tx.delete(schema.tenants).where(eq(schema.tenants.id, tenant));
      });
    }
    await db.delete(schema.users).where(inArray(schema.users.id, [ownerId, otherOwnerId, memberId]));
  }
});

test("le worker consolide Jarvis sous permissions, lease et validation humaine", {
  skip: !testDatabaseUrl || "Automatic Jarvis worker execution is disabled pending human-run provenance.",
}, async (t) => {
  const db = getTestDatabase();
  const tenantId = randomUUID();
  const ownerId = randomUUID();
  const validatorId = randomUUID();
  const otherTenantId = randomUUID();
  const otherOwnerId = randomUUID();
  const workspaceId = randomUUID();
  const missionId = randomUUID();
  const jarvisId = randomUUID();
  const specialistId = randomUUID();
  const taskId = randomUUID();
  const sources = [randomUUID(), randomUUID()];
  const runs = [randomUUID(), randomUUID()];
  const versions = [randomUUID(), randomUUID()];
  const scope = { workspaceId, missionId };
  const config = { tenantId, userId: ownerId, maxTasks: 1, enableJarvisConsolidation: true };
  const oldFetch = globalThis.fetch;
  const oldKey = process.env.OPENAI_API_KEY;
  let calls = 0;
  let mode: "valid" | "provider-error" | "oversized" | "waiting" = "valid";
  let started: (() => void) | undefined;
  let barrier: Promise<void> | undefined;
  process.env.OPENAI_API_KEY = "test-key-not-real";
  globalThis.fetch = async (_input, init) => {
    calls += 1;
    if (mode === "provider-error") return new Response("unavailable", { status: 503 });
    if (mode === "waiting") {
      if (!started || !barrier) throw new Error("Barrière de test manquante.");
      started();
      await barrier;
    }
    const body = JSON.parse(String(init?.body)) as { messages: Array<{ role: string; content: string }> };
    const message = body.messages.find((item) => item.role === "user");
    assert.ok(message);
    assert.equal(message.content.includes(otherTenantId), false);
    const context = JSON.parse(message.content.slice(message.content.indexOf("\n") + 1)) as {
      contributions: Array<{ runId: string }>;
    };
    assert.deepEqual(new Set(context.contributions.map((item) => item.runId)), new Set(runs));
    const output = {
      executiveSummary: "Rapport prêt pour validation humaine.",
      completedWork: mode === "oversized" ? Array(16).fill("a".repeat(4000)) : ["Analyse"],
      specialistContributions: context.contributions.map(({ runId }) => ({ runId, analysis: "Contribution" })),
      crossAnalysis: [], agreements: [], contradictions: ["Divergence"], missingInformation: [],
      risks: [], recommendations: [], directorDecisions: ["Arbitrer"],
    };
    return Response.json({ choices: [{ message: { content: JSON.stringify(output) } }] });
  };
  await db.insert(schema.users).values([
    { id: ownerId, email: `${ownerId}@example.test`, emailVerified: true },
    { id: otherOwnerId, email: `${otherOwnerId}@example.test` },
    { id: validatorId, email: `${validatorId}@example.test`, emailVerified: true },
  ]);
  try {
    for (const [tenant, user] of [[tenantId, ownerId], [otherTenantId, otherOwnerId]]) {
      await db.transaction(async (tx) => {
        await setTenant(tx, tenant, user, false);
        await tx.insert(schema.tenants).values({ id: tenant, name: "Test", slug: tenant });
        await tx.insert(schema.tenantMemberships).values({ tenantId: tenant, userId: user, role: "owner" });
      });
    }
    await withOwner(db, tenantId, ownerId, async (tx) => {
      await tx.insert(schema.workspaces).values({ id: workspaceId, tenantId, name: "Test", slug: "test" });
      await tx.insert(schema.missions).values({
        id: missionId, tenantId, workspaceId, createdByUserId: ownerId,
        request: "Mission", objective: "Objectif", lifecycle: "in_progress",
      });
      await tx.insert(schema.workspaceAgents).values([
        { id: jarvisId, tenantId, workspaceId, profileKey: "jarvis", name: "Jarvis" },
        { id: specialistId, tenantId, workspaceId, profileKey: "marketing-seo", name: "Alex" },
      ]);
      await tx.insert(schema.missionTasks).values([
        { id: taskId, tenantId, workspaceId, missionId, assignedAgentId: jarvisId, description: "Consolidation" },
        ...sources.map((id) => ({
          id, tenantId, workspaceId, missionId, assignedAgentId: specialistId, description: "Contribution", status: "succeeded" as const,
        })),
      ]);
      await tx.insert(schema.missionTaskDependencies).values(sources.map((id) => ({
        tenantId, workspaceId, missionId, taskId, dependsOnTaskId: id,
      })));
    });
    const addSource = async (index: number) => withOwner(db, tenantId, ownerId, async (tx) => {
      const deliverableId = randomUUID();
      await tx.insert(schema.agentRuns).values({
        id: runs[index], tenantId, workspaceId, missionId, taskId: sources[index],
        workspaceAgentId: specialistId, status: "succeeded", output: structuredOutput, completedAt: new Date(),
      });
      await tx.insert(schema.missionDeliverables).values({
        id: deliverableId, tenantId, workspaceId, missionId, taskId: sources[index], title: "Source", status: "submitted",
      });
      await tx.insert(schema.missionDeliverableVersions).values({
        id: versions[index], tenantId, workspaceId, missionId, deliverableId,
        version: 1, content: "Contenu autorisé", submittedByAgentRunId: runs[index],
      });
    });
    await addSource(0);
    for (const permission of [
      "read_mission", "execute_task", "prepare_contribution", "read_contribution", "read_run",
      "read_deliverable", "read_version", "prepare_consolidation",
    ] as const) {
      assert.equal((await withOwner(db, tenantId, ownerId, (tx, actor) =>
        grantAgentCapabilityInTransaction(tx, actor, scope, jarvisId, permission),
      )).allowed, true);
    }
    const grant = (index: number, versionId: string | null) => withOwner(db, tenantId, ownerId, (tx, actor) =>
      grantAgentContributionInTransaction(tx, actor, scope, { beneficiaryAgentId: jarvisId, runId: runs[index], versionId }),
    );
    assert.equal((await grant(0, null)).allowed, true);
    assert.equal((await grant(0, versions[0])).allowed, true);
    assert.deepEqual((await runAgentTaskWorkerBatch({ ...config, enableJarvisConsolidation: false })).processed, []);
    assert.deepEqual((await runAgentTaskWorkerBatch(config)).processed, []);
    await addSource(1);
    assert.deepEqual((await runAgentTaskWorkerBatch(config)).processed, []);
    assert.equal((await grant(1, null)).allowed, true);
    const secondGrant = await grant(1, versions[1]);
    assert.ok(secondGrant.allowed);
    await withOwner(db, tenantId, ownerId, (tx, actor) =>
      revokeAgentContributionInTransaction(tx, actor, scope, secondGrant.value.id),
    );
    assert.deepEqual((await runAgentTaskWorkerBatch(config)).processed, []);
    assert.equal(calls, 0);
    assert.equal((await grant(1, versions[1])).allowed, true);
    const foreign = await withTenantContext(otherOwnerId, otherTenantId, (tx, actor) =>
      consolidateJarvisMissionInTransaction(tx, actor, scope, taskId, "foreign"),
    );
    assert.equal(foreign.kind, "denied");
    const specialist = await withTenantContext(ownerId, tenantId, (tx, actor) =>
      consolidateJarvisMissionInTransaction(tx, actor, scope, sources[0], "specialist"),
    );
    assert.equal(specialist.kind, "denied");

    let release: (() => void) | undefined;
    const entered = new Promise<void>((resolve) => { started = resolve; });
    barrier = new Promise<void>((resolve) => { release = resolve; });
    mode = "waiting";
    const first = runAgentTaskWorkerBatch(config);
    await entered;
    const second = runAgentTaskWorkerBatch(config);
    release?.();
    const batches = await Promise.all([first, second]);
    assert.equal(batches.flatMap((batch) => batch.processed).filter((item) => item.status === "succeeded").length, 1, JSON.stringify(batches));
    assert.equal(calls, 1);
    assert.deepEqual((await runAgentTaskWorkerBatch(config)).processed, []);
    const rows = await withOwner(db, tenantId, ownerId, async (tx) => ({
      reports: await tx.select().from(schema.jarvisConsolidations).where(eq(schema.jarvisConsolidations.missionId, missionId)),
      deliverables: await tx.select().from(schema.missionDeliverables).where(eq(schema.missionDeliverables.taskId, taskId)),
      mission: await tx.select().from(schema.missions).where(eq(schema.missions.id, missionId)),
      task: await tx.select().from(schema.missionTasks).where(eq(schema.missionTasks.id, taskId)),
    }));
    assert.equal(rows.reports.length, 1);
    assert.equal(rows.deliverables.length, 1);
    assert.equal(rows.deliverables[0].status, "submitted");
    assert.equal(rows.task[0].status, "succeeded");
    assert.equal(rows.mission[0].lifecycle, "in_progress");
    const [reportVersion] = await withOwner(db, tenantId, ownerId, (tx) =>
      tx.select().from(schema.missionDeliverableVersions).where(eq(schema.missionDeliverableVersions.deliverableId, rows.deliverables[0].id)),
    );
    assert.equal(reportVersion.submittedByAgentRunId, rows.reports[0].runId);
    assert.ok(reportVersion.content.includes("Rapport prêt pour validation humaine."));
    await withOwner(db, tenantId, ownerId, (tx, actor) =>
      recordRunReconciliationInTransaction(tx, actor, scope, {
        runId: rows.reports[0].runId, classification: "confirmed_result", evidence: "preuve-privée-e7",
      }));

    await t.test("la révocation signale le rapport dérivé et ses partages sans les supprimer", async () => {
      const source = rows.reports[0].references[0];
      await withOwner(db, tenantId, ownerId, async (tx) => {
        await tx.insert(schema.missionShares).values({ tenantId, workspaceId, missionId, userId: ownerId, canValidate: false });
        await tx.insert(schema.missionVersionShares).values({
          tenantId, workspaceId, missionId, versionId: reportVersion.id,
          userId: ownerId, contentHash: "a".repeat(64), grantedByUserId: ownerId,
        });
      });
      const revoked = await withOwner(db, tenantId, ownerId, (tx, actor) =>
        revokeAgentContributionInTransaction(tx, actor, scope, source.runGrantId));
      assert.equal(revoked.allowed, true);
      const state = await withOwner(db, tenantId, ownerId, async (tx) => ({
        events: await tx.select().from(schema.auditEvents).where(and(
          eq(schema.auditEvents.subjectId, missionId),
          eq(schema.auditEvents.action, "agent_permission_revocation_report_affected"),
        )),
        shares: await tx.select().from(schema.missionVersionShares).where(eq(schema.missionVersionShares.versionId, reportVersion.id)),
        reports: await tx.select().from(schema.jarvisConsolidations).where(eq(schema.jarvisConsolidations.id, rows.reports[0].id)),
      }));
      const affected = state.events.find((event) => {
        const metadata = event.metadata as { reportId?: string; grantId?: string; sharesToReview?: Array<{ shareId: string }> };
        return metadata.reportId === rows.reports[0].id && metadata.grantId === source.runGrantId &&
          metadata.sharesToReview?.some((share) => share.shareId === state.shares[0].id);
      });
      assert.ok(affected);
      assert.equal(state.shares[0].revokedAt, null);
      assert.equal(state.reports.length, 1);
      const restored = await withOwner(db, tenantId, ownerId, (tx, actor) =>
        grantAgentContributionInTransaction(tx, actor, scope, {
          beneficiaryAgentId: rows.reports[0].agentId, runId: source.runId, versionId: null,
        }));
      assert.equal(restored.allowed, true);
      const version = source.versions[0];
      assert.ok(version);
      const revokedVersion = await withOwner(db, tenantId, ownerId, (tx, actor) =>
        revokeAgentContributionInTransaction(tx, actor, scope, version.grantId));
      assert.equal(revokedVersion.allowed, true);
      const versionEvents = await withOwner(db, tenantId, ownerId, (tx) =>
        tx.select().from(schema.auditEvents).where(and(
          eq(schema.auditEvents.subjectId, missionId),
          eq(schema.auditEvents.action, "agent_permission_revocation_report_affected"),
        )));
      assert.ok(versionEvents.some((event) => {
        const metadata = event.metadata as { reportId?: string; grantId?: string };
        return metadata.reportId === rows.reports[0].id && metadata.grantId === version.grantId;
      }));
      const restoredVersion = await withOwner(db, tenantId, ownerId, (tx, actor) =>
        grantAgentContributionInTransaction(tx, actor, scope, {
          beneficiaryAgentId: rows.reports[0].agentId, runId: source.runId, versionId: version.versionId,
        }));
      assert.equal(restoredVersion.allowed, true);
    });

    await t.test("RLS masque les ressources de la mission et refuse leur modification inter-entreprises", async () => {
      const tables = [
        "missions", "mission_tasks", "mission_task_dependencies", "agent_runs",
        "mission_deliverables", "mission_deliverable_versions", "jarvis_consolidations",
        "agent_capability_grants", "agent_contribution_grants", "mission_events", "audit_events",
      ];
      for (const table of tables) {
        const own = await withOwner(db, tenantId, ownerId, (tx) =>
          tx.execute<{ count: number }>(sql`
            select count(*)::int as count from ${sql.identifier(table)} where tenant_id = ${tenantId}
          `),
        );
        assert.ok(own[0].count > 0, `${table} doit contenir une ressource de test`);
        const foreign = await withOwner(db, otherTenantId, otherOwnerId, async (tx) => ({
          rows: await tx.execute(sql`
            select 1 from ${sql.identifier(table)} where tenant_id = ${tenantId}
          `),
          updated: await tx.execute(sql`
            update ${sql.identifier(table)} set tenant_id = tenant_id
            where tenant_id = ${tenantId} returning tenant_id
          `),
        }));
        assert.equal(foreign.rows.length, 0, table);
        assert.equal(foreign.updated.length, 0, table);
      }
    });

    await t.test("le rapport du worker reste privé puis peut être validé par un humain autorisé", {
      skip: !(process.env.TEST_MISSION_API_URL && process.env.TEST_MISSION_API_SECRET),
    }, async (apiTest) => {
      const api = new URL(process.env.TEST_MISSION_API_URL!);
      if (api.hostname !== "127.0.0.1" && api.hostname !== "localhost" && api.hostname !== "[::1]") {
        throw new Error("Le test API E4 exige un serveur local.");
      }
      const secret = process.env.TEST_MISSION_API_SECRET!;
      const ownerToken = randomUUID();
      const validatorToken = randomUUID();
      await db.insert(schema.authSessions).values([
        { id: randomUUID(), token: ownerToken, userId: ownerId, expiresAt: new Date(Date.now() + 3600000) },
        { id: randomUUID(), token: validatorToken, userId: validatorId, expiresAt: new Date(Date.now() + 3600000) },
      ]);
      await db.transaction(async (tx) => {
        await setTenant(tx, tenantId, validatorId, false);
        await tx.insert(schema.tenantMemberships).values({ tenantId, userId: validatorId, role: "member" });
      });
      const call = (token: string, action?: Record<string, unknown>, targetMissionId: string = missionId) => {
        const signature = createHmac("sha256", secret).update(token).digest("base64");
        const signed = encodeURIComponent(`${token}.${signature}`);
        const url = new URL("/api/missions", api);
        if (!action) {
          url.searchParams.set("workspaceId", workspaceId);
          url.searchParams.set("missionId", targetMissionId);
        }
        return oldFetch(url, {
          method: action ? "POST" : "GET",
          headers: {
            cookie: `osr_ai.session_token=${signed}; __Secure-osr_ai.session_token=${signed}; osr_active_tenant=${tenantId}`,
            ...(action ? { origin: api.origin, "content-type": "application/json" } : {}),
          },
          ...(action ? { body: JSON.stringify({ workspaceId, missionId: targetMissionId, ...action }) } : {}),
        });
      };
      assert.equal((await call(ownerToken, { action: "share", userId: validatorId, canValidate: true })).status, 200);
      const hidden = await call(validatorToken);
      assert.equal(hidden.status, 200);
      const hiddenText = await hidden.text();
      assert.equal(hiddenText.includes("Rapport prêt pour validation humaine."), false);
      assert.equal(hiddenText.includes("preuve-privée-e7"), false);
      const reportGrant = await call(ownerToken, { action: "grant_version_share", versionId: reportVersion.id, userId: validatorId });
      assert.equal(reportGrant.status, 201);
      const { id: reportGrantId } = await reportGrant.json() as { id: string };
      const visible = await call(validatorToken);
      assert.equal(visible.status, 200);
      assert.ok((await visible.text()).includes("Rapport prêt pour validation humaine."));
      assert.equal((await call(ownerToken, { action: "revoke_version_share", grantId: reportGrantId })).status, 200);
      assert.equal((await (await call(validatorToken)).text()).includes("Rapport prêt pour validation humaine."), false);
      assert.equal((await call(ownerToken, { action: "grant_version_share", versionId: reportVersion.id, userId: validatorId })).status, 201);
      assert.equal((await call(ownerToken, { action: "transition", status: "in_review" })).status, 200);
      assert.equal((await call(validatorToken, {
        action: "review_deliverable", deliverableId: rows.deliverables[0].id, decision: "accepted", comment: "Validé par une personne",
      })).status, 200);
      const [reviewed] = await withOwner(db, tenantId, ownerId, (tx) =>
        tx.select().from(schema.missionDeliverables).where(eq(schema.missionDeliverables.id, rows.deliverables[0].id)),
      );
      assert.equal(reviewed.status, "accepted");
      assert.equal((await call(ownerToken, { action: "transition", status: "in_progress" })).status, 200);

      await apiTest.test("mission de bout en bout avec plan simulé, spécialistes et décisions humaines", async () => {
        const savedFetch = globalThis.fetch;
        const modelCalls: string[] = [];
        globalThis.fetch = async (_input, init) => {
          const body = JSON.parse(String(init?.body)) as { messages: Array<{ role: string; content: string }> };
          const system = body.messages[0].content;
          let output: unknown;
          if (system.includes("routeur du Business Brain")) {
            modelCalls.push("plan");
            output = { objective: "Préparer une stratégie de contenu.", selectedAgents: ["marketing-seo", "content-creative"], rationale: "Deux expertises sont nécessaires." };
          } else if (system.includes("sous-tâche consultative")) {
            modelCalls.push("specialist");
            output = structuredOutput;
          } else {
            modelCalls.push("consolidation");
            const message = body.messages.find((item) => item.role === "user");
            assert.ok(message);
            const context = JSON.parse(message.content.slice(message.content.indexOf("\n") + 1)) as {
              contributions: Array<{ runId: string }>;
            };
            assert.equal(context.contributions.length, 2);
            output = {
              executiveSummary: "Synthèse E5 pour décision humaine.", completedWork: ["Analyses"],
              specialistContributions: context.contributions.map(({ runId }) => ({ runId, analysis: "Contribution" })),
              crossAnalysis: [], agreements: [], contradictions: ["Divergence à arbitrer."],
              missingInformation: [], risks: [], recommendations: [], directorDecisions: ["Arbitrer"],
            };
          }
          return Response.json({ choices: [{ message: { content: JSON.stringify(output) } }] });
        };
        try {
          const plan = await planBusinessMission("Préparer une stratégie de contenu.", null);
          const creation = await call(ownerToken, { action: "create", request: plan.initialRequest, objective: plan.objective });
          assert.equal(creation.status, 201);
          const created = await creation.json() as { id: string };
          const action = (data: Record<string, unknown>, token = ownerToken) => call(token, data, created.id);
          const tasks: Array<{ id: string; assignedAgentId: string }> = [];
          for (const planned of toPlannedMissionTasks(plan)) {
            const response = await action({
              action: "add_task", description: planned.description, agentId: planned.agentId,
              dependsOnTaskIds: planned.dependsOnIndexes.map((index) => tasks[index].id),
            });
            assert.equal(response.status, 201, await response.clone().text());
            tasks.push(await response.json() as { id: string; assignedAgentId: string });
          }
          assert.equal(tasks.length, 3);
          for (const [index, task] of tasks.entries()) {
            const permissions = index === 2
              ? ["read_mission", "execute_task", "prepare_contribution", "read_contribution", "read_run", "read_deliverable", "read_version", "prepare_consolidation"]
              : ["read_mission", "execute_task", "prepare_contribution"];
            for (const permission of permissions) {
              assert.equal((await action({ action: "grant_agent_capability", beneficiaryAgentId: task.assignedAgentId, permission })).status, 201);
            }
          }
          for (const status of ["assigned", "in_progress"]) {
            assert.equal((await action({ action: "transition", status })).status, 200);
          }
          const specialistBatch = await runAgentTaskWorkerBatch({ ...config, maxTasks: 2, enableJarvisConsolidation: false });
          assert.deepEqual(new Set(specialistBatch.processed.map((item) => item.taskId)), new Set(tasks.slice(0, 2).map((task) => task.id)));
          assert.ok(specialistBatch.processed.every((item) => item.status === "succeeded"));
          assert.deepEqual((await runAgentTaskWorkerBatch(config)).processed, []);
          const produced = await withOwner(db, tenantId, ownerId, async (tx) => ({
            runs: await tx.select().from(schema.agentRuns).where(eq(schema.agentRuns.missionId, created.id)),
            versions: await tx.select().from(schema.missionDeliverableVersions).where(eq(schema.missionDeliverableVersions.missionId, created.id)),
          }));
          assert.equal(produced.runs.length, 2);
          for (const run of produced.runs) {
            const versionIds = produced.versions.filter((version) => version.submittedByAgentRunId === run.id).map((version) => version.id);
            assert.equal(versionIds.length, 1);
            assert.equal((await action({
              action: "grant_complete_agent_contribution", beneficiaryAgentId: tasks[2].assignedAgentId,
              runId: run.id, versionIds,
            })).status, 201);
          }
          const consolidated = await runAgentTaskWorkerBatch(config);
          assert.equal(consolidated.processed[0]?.taskId, tasks[2].id);
          assert.equal(consolidated.processed[0]?.status, "succeeded");
          const visible = await call(ownerToken, undefined, created.id);
          assert.equal(visible.status, 200);
          const view = await visible.json() as {
            deliverables: Array<{ id: string; taskId: string }>;
            versions: Array<{ id: string; deliverableId: string; content: string }>;
          };
          const report = view.deliverables.find((item) => item.taskId === tasks[2].id);
          assert.ok(report);
          assert.ok(view.versions.some((version) => version.deliverableId === report.id && version.content.includes("Synthèse E5")));
          assert.equal((await action({ action: "transition", status: "in_review" })).status, 200);
          assert.equal((await action({ action: "review_deliverable", deliverableId: report.id, decision: "correction_requested", comment: "Préciser la divergence." })).status, 200);
          const corrected = await action({ action: "submit_deliverable", deliverableId: report.id, content: "Correction humaine." });
          assert.equal(corrected.status, 201);
          const correctedVersion = await corrected.json() as { id: string };
          assert.equal((await action({ action: "share", userId: validatorId, canValidate: true })).status, 200);
          assert.equal((await action({ action: "grant_version_share", userId: validatorId, versionId: correctedVersion.id })).status, 201);
          assert.equal((await action({ action: "transition", status: "in_review" })).status, 200);
          assert.equal((await action({ action: "review_deliverable", deliverableId: report.id, decision: "accepted", comment: "Accepté après correction." }, validatorToken)).status, 200);
          const historyResponse = await call(ownerToken, undefined, created.id);
          const history = await historyResponse.json() as {
            versions: Array<{ deliverableId: string; version: number }>;
            events: Array<{ action: string; details: { decision?: string } }>;
          };
          assert.deepEqual(history.versions.filter((version) => version.deliverableId === report.id).map((version) => version.version).sort(), [1, 2]);
          assert.ok(history.events.some((event) => event.action === "deliverable_reviewed" && event.details.decision === "correction_requested"));
          assert.ok(history.events.some((event) => event.action === "deliverable_reviewed" && event.details.decision === "accepted"));
          assert.deepEqual(modelCalls, ["plan", "specialist", "specialist", "consolidation"]);

          for (const table of ["mission_deliverable_versions", "mission_version_shares"]) {
            const own = await withOwner(db, tenantId, ownerId, (tx) =>
              tx.execute(sql`select 1 from ${sql.identifier(table)} where tenant_id = ${tenantId}`));
            const hidden = await withOwner(db, otherTenantId, otherOwnerId, async (tx) => ({
              rows: await tx.execute(sql`select 1 from ${sql.identifier(table)} where tenant_id = ${tenantId}`),
              updated: await tx.execute(sql`
                update ${sql.identifier(table)} set tenant_id = tenant_id
                where tenant_id = ${tenantId} returning tenant_id
              `),
            }));
            assert.ok(own.length > 0, table);
            assert.equal(hidden.rows.length, 0, table);
            assert.equal(hidden.updated.length, 0, table);
          }
        } finally {
          globalThis.fetch = savedFetch;
        }
      });
    });

    const createCoordinator = async () => {
      const id = randomUUID();
      await withOwner(db, tenantId, ownerId, async (tx) => {
        await tx.insert(schema.missionTasks).values({ id, tenantId, workspaceId, missionId, assignedAgentId: jarvisId, description: "Consolidation" });
        await tx.insert(schema.missionTaskDependencies).values(sources.map((source) => ({
          tenantId, workspaceId, missionId, taskId: id, dependsOnTaskId: source,
        })));
      });
      return id;
    };
    const retryTask = await createCoordinator();
    const claimed = await withOwner(db, tenantId, ownerId, (tx, actor) =>
      claimAssignedTaskInTransaction(tx, actor, scope, retryTask, "jarvis", `expired-${retryTask}`),
    );
    await withOwner(db, tenantId, ownerId, (tx) =>
      tx.update(schema.agentRuns).set({ leaseExpiresAt: new Date(Date.now() - 1000) }).where(eq(schema.agentRuns.id, claimed.run.id)),
    );
    const recovery = await withOwner(db, tenantId, ownerId, (tx, actor) =>
      recoverExpiredAgentRunsInTransaction(tx, actor, scope),
    );
    assert.ok(recovery.some((item) => item.runId === claimed.run.id && item.recovery === "retryable"));
    await withOwner(db, tenantId, ownerId, (tx) =>
      tx.update(schema.missionTasks).set({ nextAttemptAt: new Date(Date.now() - 1000) }).where(eq(schema.missionTasks.id, retryTask)),
    );
    mode = "valid";
    assert.equal((await runAgentTaskWorkerBatch(config)).processed[0]?.status, "succeeded");

    await t.test("les anciens runs sans protocole ne sont jamais relancés automatiquement", async () => {
      const legacyTask = await createCoordinator();
      const legacyRun = randomUUID();
      await withOwner(db, tenantId, ownerId, async (tx) => {
        await tx.insert(schema.agentRuns).values({
          id: legacyRun, tenantId, workspaceId, missionId, workspaceAgentId: jarvisId,
          taskId: legacyTask, status: "failed", retryable: true, input: { taskId: legacyTask },
        });
        await tx.update(schema.missionTasks).set({
          status: "failed", nextAttemptAt: new Date(Date.now() - 1000),
        }).where(eq(schema.missionTasks.id, legacyTask));
      });
      await assert.rejects(withOwner(db, tenantId, ownerId, (tx, actor) =>
        claimAssignedTaskInTransaction(tx, actor, scope, legacyTask, "jarvis", `legacy-${legacyTask}`)), MissionConflictError);
      const before = calls;
      assert.deepEqual((await runAgentTaskWorkerBatch(config)).processed, []);
      assert.equal(calls, before);
      const [legacyState] = await withOwner(db, tenantId, ownerId, (tx) =>
        tx.select().from(schema.missionTasks).where(eq(schema.missionTasks.id, legacyTask)));
      assert.equal(legacyState.status, "blocked");

      const expiredLegacyTask = await createCoordinator();
      const expiredLegacyRun = randomUUID();
      await withOwner(db, tenantId, ownerId, async (tx) => {
        await tx.update(schema.missionTasks).set({ status: "running" }).where(eq(schema.missionTasks.id, expiredLegacyTask));
        await tx.insert(schema.agentRuns).values({
          id: expiredLegacyRun, tenantId, workspaceId, missionId, workspaceAgentId: jarvisId,
          taskId: expiredLegacyTask, status: "running", input: { taskId: expiredLegacyTask },
          leaseExpiresAt: new Date(Date.now() - 1000),
        });
      });
      const legacyRecovery = await withOwner(db, tenantId, ownerId, (tx, actor) =>
        recoverExpiredAgentRunsInTransaction(tx, actor, scope));
      assert.ok(legacyRecovery.some((item) => item.runId === expiredLegacyRun && item.recovery === "manual-review"));
      assert.deepEqual((await runAgentTaskWorkerBatch(config)).processed, []);
      assert.equal(calls, before);
    });

    const ambiguousTask = await createCoordinator();
    const ambiguous = await withOwner(db, tenantId, ownerId, (tx, actor) =>
      claimAssignedTaskInTransaction(tx, actor, scope, ambiguousTask, "jarvis", `ambiguous-${ambiguousTask}`),
    );
    await withOwner(db, tenantId, ownerId, (tx) =>
      tx.update(schema.agentRuns).set({
        leaseExpiresAt: new Date(Date.now() - 1000), output: { phase: "jarvis-consolidation-dispatched" },
      }).where(eq(schema.agentRuns.id, ambiguous.run.id)),
    );
    const ambiguousRecovery = await withOwner(db, tenantId, ownerId, (tx, actor) =>
      recoverExpiredAgentRunsInTransaction(tx, actor, scope),
    );
    assert.ok(ambiguousRecovery.some((item) => item.runId === ambiguous.run.id && item.recovery === "manual-review"));
    const [ambiguousState] = await withOwner(db, tenantId, ownerId, (tx) =>
      tx.select().from(schema.missionTasks).where(eq(schema.missionTasks.id, ambiguousTask)),
    );
    assert.equal(ambiguousState.status, "blocked");
    assert.deepEqual((await runAgentTaskWorkerBatch(config)).processed, []);

    const failedTask = await createCoordinator();
    mode = "provider-error";
    const failure = await runAgentTaskWorkerBatch(config);
    assert.equal(failure.processed[0]?.status, "failed");
    const [failedState] = await withOwner(db, tenantId, ownerId, (tx) =>
      tx.select().from(schema.missionTasks).where(eq(schema.missionTasks.id, failedTask)),
    );
    assert.equal(failedState.status, "blocked");
    assert.deepEqual((await runAgentTaskWorkerBatch(config)).processed, []);

    const oversizedTask = await createCoordinator();
    mode = "oversized";
    const oversized = await runAgentTaskWorkerBatch(config);
    assert.equal(oversized.processed[0]?.status, "failed");
    const [oversizedState] = await withOwner(db, tenantId, ownerId, (tx) =>
      tx.select().from(schema.missionTasks).where(eq(schema.missionTasks.id, oversizedTask)),
    );
    assert.equal(oversizedState.status, "blocked");
    const rolledBack = await withOwner(db, tenantId, ownerId, (tx) =>
      tx.select().from(schema.jarvisConsolidations).where(eq(schema.jarvisConsolidations.taskId, oversizedTask)),
    );
    assert.equal(rolledBack.length, 0);
    await t.test("une erreur PostgreSQL de persistance annule le rapport et bloque la reprise", {
      skip: !process.env.TEST_E4_ADMIN_DATABASE_URL,
    }, async () => {
      const adminUrl = new URL(process.env.TEST_E4_ADMIN_DATABASE_URL!);
      const runtimeUrl = new URL(testDatabaseUrl!);
      if (adminUrl.host !== runtimeUrl.host || adminUrl.pathname !== runtimeUrl.pathname ||
          !runtimeUrl.pathname.startsWith("/osr_e4_") || !/^osr_e4_[a-z0-9_]+$/.test(runtimeUrl.username)) {
        throw new Error("Le test de révocation SQL exige une base et un rôle E4 jetables dédiés.");
      }
      assert.ok(authorizedAdminTarget);
      const admin = postgres(authorizedAdminTarget.connectionString, {
        max: 1,
        prepare: false,
        ssl: authorizedAdminTarget.ssl,
      });
      const persistenceTask = await createCoordinator();
      mode = "valid";
      try {
        await admin`revoke insert on public.mission_deliverable_versions from ${admin(runtimeUrl.username)}`;
        const failed = await runAgentTaskWorkerBatch(config);
        assert.equal(failed.processed[0]?.taskId, persistenceTask);
        assert.equal(failed.processed[0]?.status, "failed");
      } finally {
        await admin`grant insert on public.mission_deliverable_versions to ${admin(runtimeUrl.username)}`;
        await admin.end();
      }
      const state = await withOwner(db, tenantId, ownerId, async (tx) => ({
        task: await tx.select().from(schema.missionTasks).where(eq(schema.missionTasks.id, persistenceTask)),
        reports: await tx.select().from(schema.jarvisConsolidations).where(eq(schema.jarvisConsolidations.taskId, persistenceTask)),
        deliverables: await tx.select().from(schema.missionDeliverables).where(eq(schema.missionDeliverables.taskId, persistenceTask)),
      }));
      assert.equal(state.task[0].status, "blocked");
      assert.equal(state.reports.length, 0);
      assert.equal(state.deliverables.length, 0);
      assert.deepEqual((await runAgentTaskWorkerBatch(config)).processed, []);
    });
    await t.test("une erreur fournisseur spécialiste bloque toute répétition automatique après dispatch", async (providerTest) => {
      for (const permission of ["read_mission", "execute_task", "prepare_contribution"] as const) {
        assert.equal((await withOwner(db, tenantId, ownerId, (tx, actor) =>
          grantAgentCapabilityInTransaction(tx, actor, scope, specialistId, permission),
        )).allowed, true);
      }
      const task = randomUUID();
      await withOwner(db, tenantId, ownerId, (tx) => tx.insert(schema.missionTasks).values({
        id: task, tenantId, workspaceId, missionId, assignedAgentId: specialistId, description: "Échec fournisseur",
      }));
      mode = "provider-error";
      const before = calls;
      const batch = await runAgentTaskWorkerBatch(config);
      assert.equal(batch.processed[0]?.taskId, task);
      assert.equal(batch.processed[0]?.status, "failed");
      assert.equal(calls, before + 1);
      const state = await withOwner(db, tenantId, ownerId, async (tx) => ({
        runs: await tx.select().from(schema.agentRuns).where(eq(schema.agentRuns.taskId, task)),
        tasks: await tx.select().from(schema.missionTasks).where(eq(schema.missionTasks.id, task)),
        events: await tx.select().from(schema.missionEvents).where(eq(schema.missionEvents.missionId, missionId)),
      }));
      assert.equal(state.tasks[0].status, "blocked");
      assert.deepEqual(state.runs[0].output, { phase: "agent-task-dispatched" });
      assert.equal(state.runs[0].retryable, false);
      assert.ok(state.events.some((event) => event.action === "agent_run_dispatch_prepared" &&
        typeof event.details === "object" && event.details !== null &&
        "runId" in event.details && event.details.runId === state.runs[0].id));
      const decision = {
        runId: state.runs[0].id,
        classification: "provider_ambiguous" as const,
        evidence: "Référence de contrôle synthétique E7",
      };
      const ambiguousDecision = await withOwner(db, tenantId, ownerId, (tx, actor) =>
        recordRunReconciliationInTransaction(tx, actor, scope, decision));
      const inspection = await withOwner(db, tenantId, ownerId, (tx, actor) =>
        inspectBlockedRunInTransaction(tx, actor, scope, state.runs[0].id));
      assert.equal(inspection.providerTransmission, "possibly_sent");
      await assert.rejects(withOwner(db, tenantId, ownerId, (tx, actor) =>
        prepareReconciledAgentTaskInTransaction(tx, actor, scope, {
          previousRunId: state.runs[0].id, decisionId: ambiguousDecision.id,
        })), MissionConflictError);
      await assert.rejects(withOwner(db, tenantId, ownerId, (tx, actor) =>
        recordRunReconciliationInTransaction(tx, { ...actor, role: "member" }, scope, decision)), TenantAccessError);
      await assert.rejects(withOwner(db, otherTenantId, otherOwnerId, (tx, actor) =>
        recordRunReconciliationInTransaction(tx, actor, scope, decision)), TenantAccessError);
      await assert.rejects(withOwner(db, tenantId, ownerId, (tx, actor) =>
        recordRunReconciliationInTransaction(tx, actor, scope, {
          ...decision, classification: "confirmed_result",
        })), MissionConflictError);
      await assert.rejects(withOwner(db, tenantId, ownerId, (tx, actor) =>
        recordRunReconciliationInTransaction(tx, actor, scope, {
          ...decision, classification: "resume_authorized",
        })), MissionConflictError);
      await withOwner(db, tenantId, ownerId, (tx, actor) =>
        recordRunReconciliationInTransaction(tx, actor, scope, {
          ...decision, classification: "confirmed_failure", evidence: "Échec confirmé par examen humain",
          failureEvidenceKind: "provider_confirmed_failure",
        }));
      const resumeDecision = await withOwner(db, tenantId, ownerId, (tx, actor) =>
        recordRunReconciliationInTransaction(tx, actor, scope, {
          ...decision, classification: "resume_authorized", evidence: "Décision humaine sans exécution",
        }));
      const recorded = await withOwner(db, tenantId, ownerId, (tx) =>
        tx.select().from(schema.missionEvents).where(and(
          eq(schema.missionEvents.missionId, missionId),
          eq(schema.missionEvents.action, "run_reconciliation_decision_v2"),
        )));
      const decisionEvent = recorded.find((event) =>
        typeof event.details === "object" && event.details !== null &&
        "runId" in event.details && event.details.runId === state.runs[0].id);
      assert.ok(decisionEvent);
      assert.equal(decisionEvent.actorUserId, ownerId);
      const journal = await withOwner(db, tenantId, ownerId, (tx, actor) =>
        readMissionAuditInTransaction(tx, actor, scope));
      assert.ok(journal.mission.some((event) => event.id === decisionEvent.id));
      await db.transaction(async (tx) => {
        await setTenant(tx, tenantId, validatorId, false);
        await tx.insert(schema.tenantMemberships).values({
          tenantId, userId: validatorId, role: "member",
        }).onConflictDoNothing();
      });
      await assert.rejects(withTenantContext(validatorId, tenantId, (tx, actor) =>
        readMissionAuditInTransaction(tx, actor, scope)), TenantAccessError);
      await assert.rejects(withOwner(db, otherTenantId, otherOwnerId, (tx, actor) =>
        readMissionAuditInTransaction(tx, actor, scope)), TenantAccessError);
      const expiredTask = randomUUID();
      const expiredRun = randomUUID();
      await withOwner(db, tenantId, ownerId, async (tx) => {
        await tx.insert(schema.missionTasks).values({
          id: expiredTask, tenantId, workspaceId, missionId, assignedAgentId: specialistId,
          description: "Lease synthétique", status: "running",
        });
        await tx.insert(schema.agentRuns).values({
          id: expiredRun, tenantId, workspaceId, missionId, workspaceAgentId: specialistId,
          taskId: expiredTask, status: "running", leaseExpiresAt: new Date(Date.now() - 1000),
          output: { phase: "agent-task-dispatched" },
        });
        await tx.insert(schema.auditEvents).values({
          tenantId, actorUserId: ownerId, subjectType: "mission", subjectId: missionId,
          action: "agent_permission_task_execution_denied", metadata: { workspaceId },
        });
      });
      const scan = () => withOwner(db, tenantId, ownerId, (tx, actor) =>
        scanMissionAlertsInTransaction(tx, actor, scope));
      const firstScan = await scan();
      const blockedAlert = firstScan.find((event) => event.alert.kind === "task_blocked" && event.alert.taskId === task);
      const expiredAlert = firstScan.find((event) => event.alert.kind === "lease_expired" && event.alert.runId === expiredRun);
      assert.ok(blockedAlert);
      assert.ok(expiredAlert);
      assert.ok(firstScan.some((event) => event.alert.kind === "provider_ambiguous" && event.alert.runId === expiredRun));
      assert.ok(firstScan.some((event) => event.alert.kind === "access_denied"));
      assert.ok(firstScan.some((event) => event.alert.kind === "permission_anomaly"));
      assert.equal((await scan()).length, firstScan.length);
      const concurrentScans = await Promise.all([scan(), scan()]);
      assert.ok(concurrentScans.every((events) => events.length === firstScan.length));
      await assert.rejects(withTenantContext(validatorId, tenantId, (tx, actor) =>
        acknowledgeMissionAlertInTransaction(tx, actor, scope, blockedAlert.alert.key)), TenantAccessError);
      await assert.rejects(withOwner(db, otherTenantId, otherOwnerId, (tx, actor) =>
        scanMissionAlertsInTransaction(tx, actor, scope)), TenantAccessError);
      await withOwner(db, tenantId, ownerId, (tx, actor) =>
        acknowledgeMissionAlertInTransaction(tx, actor, scope, blockedAlert.alert.key));
      const acknowledged = await scan();
      assert.ok(acknowledged.some((event) => event.alert.key === blockedAlert.alert.key && event.state === "acknowledged" && event.actorUserId === ownerId));
      assert.equal((await scan()).length, acknowledged.length);
      await withOwner(db, tenantId, ownerId, (tx) =>
        tx.delete(schema.missionTasks).where(eq(schema.missionTasks.id, expiredTask)));
      const resolved = await scan();
      assert.ok(resolved.some((event) => event.alert.key === expiredAlert.alert.key && event.state === "resolved"));
      const backlogTask = randomUUID();
      await withOwner(db, tenantId, ownerId, (tx) => tx.insert(schema.missionTasks).values({
        id: backlogTask, tenantId, workspaceId, missionId, assignedAgentId: specialistId, description: "File de test",
      }));
      const workerId = `worker-${randomUUID()}`;
      const monitor = () => withOwner(db, tenantId, ownerId, (tx, actor) =>
        scanWorkerHealthInTransaction(tx, actor, workerId, { heartbeatTimeoutMs: 120000, backlogThreshold: 1 }));
      const missingWorker = await monitor();
      assert.ok(missingWorker.some((alert) => alert.kind === "heartbeat_missing"));
      assert.ok(missingWorker.some((alert) => alert.kind === "queue_backlog"));
      const countAlerts = () => withOwner(db, tenantId, ownerId, (tx) =>
        tx.select().from(schema.auditEvents).where(and(
          eq(schema.auditEvents.subjectId, workerId), eq(schema.auditEvents.action, "worker_health_alert_state"),
        )));
      const firstAlerts = await countAlerts();
      await Promise.all([monitor(), monitor()]);
      assert.equal((await countAlerts()).length, firstAlerts.length);
      const missingAlert = missingWorker.find((alert) => alert.kind === "heartbeat_missing");
      assert.ok(missingAlert);
      await assert.rejects(withTenantContext(validatorId, tenantId, (tx, actor) =>
        acknowledgeWorkerAlertInTransaction(tx, actor, workerId, missingAlert.key)), TenantAccessError);
      await assert.rejects(withOwner(db, otherTenantId, otherOwnerId, (tx, actor) =>
        acknowledgeWorkerAlertInTransaction(tx, actor, workerId, missingAlert.key)), MissionConflictError);
      const acknowledgments = await Promise.allSettled([1, 2].map(() =>
        withOwner(db, tenantId, ownerId, (tx, actor) =>
          acknowledgeWorkerAlertInTransaction(tx, actor, workerId, missingAlert.key))));
      assert.equal(acknowledgments.filter((result) => result.status === "fulfilled").length, 1);
      const historyAfterAck = await withOwner(db, tenantId, ownerId, (tx, actor) =>
        readWorkerAlertHistoryInTransaction(tx, actor, workerId));
      assert.ok(historyAfterAck.some((event) => event.key === missingAlert.key &&
        event.state === "acknowledged" && event.actorUserId === ownerId));
      await monitor();
      assert.equal((await countAlerts()).length, firstAlerts.length + 1);
      await recordWorkerPulse(ownerId, tenantId, workerId, "running");
      assert.equal((await monitor()).some((alert) => alert.kind === "heartbeat_missing"), false);
      const resolvedHistory = await withOwner(db, tenantId, ownerId, (tx, actor) =>
        readWorkerAlertHistoryInTransaction(tx, actor, workerId));
      assert.equal(resolvedHistory.findLast((event) => event.key === missingAlert.key)?.state, "resolved");
      await withOwner(db, tenantId, ownerId, (tx, actor) =>
        scanWorkerHealthInTransaction(tx, actor, workerId,
          { heartbeatTimeoutMs: 120000, backlogThreshold: 1 }, new Date(Date.now() + 180000)));
      const reopenedHistory = await withOwner(db, tenantId, ownerId, (tx, actor) =>
        readWorkerAlertHistoryInTransaction(tx, actor, workerId));
      assert.equal(reopenedHistory.findLast((event) => event.key === missingAlert.key)?.state, "open");
      await assert.rejects(withTenantContext(validatorId, tenantId, (tx, actor) =>
        readWorkerAlertHistoryInTransaction(tx, actor, workerId)), TenantAccessError);
      await recordWorkerPulse(ownerId, tenantId, workerId, "stopped");
      assert.ok((await monitor()).some((alert) => alert.kind === "worker_stopped"));
      await assert.rejects(withTenantContext(validatorId, tenantId, (tx, actor) =>
        scanWorkerHealthInTransaction(tx, actor, workerId, { heartbeatTimeoutMs: 120000, backlogThreshold: 1 })), TenantAccessError);
      const foreignAlerts = await withOwner(db, otherTenantId, otherOwnerId, (tx, actor) =>
        scanWorkerHealthInTransaction(tx, actor, workerId, { heartbeatTimeoutMs: 120000, backlogThreshold: 1 }));
      assert.ok(foreignAlerts.every((alert) => alert.tenantId === otherTenantId));
      assert.equal(foreignAlerts.some((alert) => alert.kind === "worker_stopped"), false);
      await withOwner(db, tenantId, ownerId, (tx) => tx.delete(schema.missionTasks).where(eq(schema.missionTasks.id, backlogTask)));
      await assert.rejects(withTenantContext(validatorId, tenantId, (tx, actor) =>
        prepareReconciledAgentTaskInTransaction(tx, actor, scope, {
          previousRunId: state.runs[0].id, decisionId: resumeDecision.id,
        })), TenantAccessError);
      assert.equal(state.tasks[0].status, "blocked");
      assert.deepEqual((await runAgentTaskWorkerBatch(config)).processed, []);
      assert.equal(calls, before + 1);
      await providerTest.test("la reprise humaine crée une tentative liée après échec confirmé", {
        skip: !(process.env.TEST_MISSION_API_URL && process.env.TEST_MISSION_API_SECRET && process.env.TEST_MOCK_OPENAI_PLAN === "true"),
      }, async () => {
        const api = new URL(process.env.TEST_MISSION_API_URL!);
        if (!["127.0.0.1", "localhost", "[::1]"].includes(api.hostname)) throw new Error("Serveur de test non local.");
        const token = randomUUID();
        const memberToken = randomUUID();
        await db.insert(schema.authSessions).values([ownerId, validatorId].map((userId, index) => ({
          id: randomUUID(), token: index ? memberToken : token, userId, expiresAt: new Date(Date.now() + 3600000),
        })));
        const cookie = (value: string) => {
          const signature = createHmac("sha256", process.env.TEST_MISSION_API_SECRET!).update(value).digest("base64");
          const signed = encodeURIComponent(`${value}.${signature}`);
          return `osr_ai.session_token=${signed}; __Secure-osr_ai.session_token=${signed}; osr_active_tenant=${tenantId}`;
        };
        const inspectionUrl = new URL("/api/missions", api);
        inspectionUrl.search = new URLSearchParams({
          workspaceId, missionId, view: "run_reconciliation", runId: state.runs[0].id,
        }).toString();
        assert.equal((await oldFetch(inspectionUrl, { headers: { cookie: cookie(memberToken) } })).status, 403);
        const inspected = await oldFetch(inspectionUrl, { headers: { cookie: cookie(token) } });
        assert.equal(inspected.status, 200);
        assert.equal((await inspected.json() as { providerTransmission: string }).providerTransmission, "possibly_sent");
        const request = (session: string) => oldFetch(new URL("/api/missions", api), {
          method: "POST",
          headers: {
            cookie: cookie(session),
            origin: api.origin, "content-type": "application/json",
          },
          body: JSON.stringify({
            action: "resume_reconciled_run", workspaceId, missionId,
            runId: state.runs[0].id, decisionId: resumeDecision.id,
          }),
        });
        assert.equal((await request(memberToken)).status, 403);
        const response = await request(token);
        assert.equal(response.status, 201, await response.clone().text());
        assert.equal((await request(token)).status, 409);
        const newRuns = await withOwner(db, tenantId, ownerId, (tx) =>
          tx.select().from(schema.agentRuns).where(eq(schema.agentRuns.taskId, task)));
        assert.equal(newRuns.length, 2);
        const retried = newRuns.find((run) => run.id !== state.runs[0].id);
        assert.ok(retried);
        assert.equal(retried.status, "succeeded");
        assert.ok(typeof retried.input === "object" && retried.input !== null &&
          "previousRunId" in retried.input && retried.input.previousRunId === state.runs[0].id &&
          "reconciliationDecisionId" in retried.input && retried.input.reconciliationDecisionId === resumeDecision.id);
      });
    });
    await t.test("une erreur SQL après réponse spécialiste empêche la reprise aveugle", {
      skip: !process.env.TEST_E4_ADMIN_DATABASE_URL,
    }, async () => {
      const adminUrl = new URL(process.env.TEST_E4_ADMIN_DATABASE_URL!);
      const runtimeUrl = new URL(testDatabaseUrl!);
      if (adminUrl.host !== runtimeUrl.host || adminUrl.pathname !== runtimeUrl.pathname ||
          !runtimeUrl.pathname.startsWith("/osr_e4_") || !/^osr_e4_[a-z0-9_]+$/.test(runtimeUrl.username)) {
        throw new Error("Le test de révocation SQL exige une base et un rôle E4 jetables dédiés.");
      }
      const task = randomUUID();
      await withOwner(db, tenantId, ownerId, (tx) => tx.insert(schema.missionTasks).values({
        id: task, tenantId, workspaceId, missionId, assignedAgentId: specialistId, description: "Erreur de persistance",
      }));
      assert.ok(authorizedAdminTarget);
      const admin = postgres(authorizedAdminTarget.connectionString, {
        max: 1,
        prepare: false,
        ssl: authorizedAdminTarget.ssl,
      });
      const previousFetch = globalThis.fetch;
      let specialistCalls = 0;
      globalThis.fetch = async () => {
        specialistCalls += 1;
        return Response.json({ choices: [{ message: { content: JSON.stringify(structuredOutput) } }] });
      };
      try {
        await admin`revoke insert on public.mission_deliverable_versions from ${admin(runtimeUrl.username)}`;
        const batch = await runAgentTaskWorkerBatch(config);
        assert.equal(batch.processed[0]?.taskId, task);
        assert.equal(batch.processed[0]?.status, "failed");
      } finally {
        await admin`grant insert on public.mission_deliverable_versions to ${admin(runtimeUrl.username)}`;
        await admin.end();
        globalThis.fetch = previousFetch;
      }
      const state = await withOwner(db, tenantId, ownerId, async (tx) => ({
        runs: await tx.select().from(schema.agentRuns).where(eq(schema.agentRuns.taskId, task)),
        tasks: await tx.select().from(schema.missionTasks).where(eq(schema.missionTasks.id, task)),
        deliverables: await tx.select().from(schema.missionDeliverables).where(eq(schema.missionDeliverables.taskId, task)),
      }));
      assert.equal(specialistCalls, 1);
      assert.equal(state.tasks[0].status, "blocked");
      assert.deepEqual(state.runs[0].output, { phase: "agent-task-dispatched" });
      assert.equal(state.deliverables.length, 0);
      assert.deepEqual((await runAgentTaskWorkerBatch(config)).processed, []);
    });
    assert.deepEqual((await runAgentTaskWorkerBatch({ tenantId: otherTenantId, userId: otherOwnerId, maxTasks: 1, enableJarvisConsolidation: true })).processed, []);
  } finally {
    globalThis.fetch = oldFetch;
    if (oldKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = oldKey;
    for (const [tenant, user] of [[tenantId, ownerId], [otherTenantId, otherOwnerId]]) {
      await db.transaction(async (tx) => {
        await setTenant(tx, tenant, user, false);
        await tx.delete(schema.tenants).where(eq(schema.tenants.id, tenant));
      });
    }
    await db.delete(schema.users).where(inArray(schema.users.id, [ownerId, otherOwnerId, validatorId]));
  }
});
