import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { withAgentExecutionIdentity } from "../agent-execution-identity.server";
import {
  decideExternalActionApprovalInTransaction,
  consumeApprovedExternalActionInTransaction,
  proposeSensitiveExternalActionInTransaction,
  revokeExternalActionApprovalInTransaction,
} from "../external-action-governance.server";
import { canonicalExternalActionParameters } from "../external-action-policy.server";
import { TenantAccessError, closeDatabase, withTenantContext } from "./database";
import * as schema from "./schema";
import { authorizeConfiguredDatabaseTarget } from "../../../scripts/db-target-guard.cjs";

const databaseUrl = process.env.TEST_DATABASE_URL;
if (process.env.REQUIRE_TEST_DATABASE === "1" && !databaseUrl) {
  throw new Error("TEST_DATABASE_URL is required for external action governance tests.");
}
const authorizedDatabaseTarget = databaseUrl
  ? authorizeConfiguredDatabaseTarget("TEST_DATABASE_URL")
  : undefined;
if (databaseUrl) process.env.DATABASE_URL = databaseUrl;

after(async () => closeDatabase());

test("PostgreSQL: autorisations externes et approbations humaines", { skip: !databaseUrl }, async (t) => {
  assert.ok(databaseUrl);
  assert.ok(authorizedDatabaseTarget);
  const client = postgres(authorizedDatabaseTarget.connectionString, {
    max: 8,
    prepare: false,
    ssl: authorizedDatabaseTarget.ssl,
  });
  const db = drizzle(client, { schema });
  const tenantId = randomUUID();
  const otherTenantId = randomUUID();
  const ownerId = randomUUID();
  const adminId = randomUUID();
  const memberId = randomUUID();
  const otherOwnerId = randomUUID();
  const nonMemberId = randomUUID();
  const workspaceId = randomUUID();
  const missionId = randomUUID();
  const taskId = randomUUID();
  const runId = randomUUID();
  const agentId = randomUUID();
  const scope = { workspaceId, missionId };
  const leaseExpiresAt = new Date(Date.now() + 300_000);
  const parameters = {
    to: "review@example.test",
    subject: "Validation du brouillon",
    body: "Contenu exact à approuver",
  };

  async function createApproval(input?: unknown) {
    const actionParameters = input ?? { ...parameters, subject: randomUUID() };
    const approval = await withTenantContext(ownerId, tenantId, (tx, actor) =>
      withAgentExecutionIdentity(tx, actor, scope, runId, (capability) =>
        proposeSensitiveExternalActionInTransaction(tx, capability, runId, {
          integration: "google",
          service: "gmail",
          operation: "send",
          parameters: actionParameters,
        }),
      ),
    );
    return { ...approval, parameters: actionParameters };
  }

  async function decide(
    actorId: string,
    approvalId: string,
    decision: "approve" | "reject" = "approve",
  ) {
    return withTenantContext(actorId, tenantId, (tx, actor) =>
      decideExternalActionApprovalInTransaction(tx, actor, { approvalId, decision }),
    );
  }

  async function consume(approvalId: string, expectedParameters: unknown) {
    return withTenantContext(ownerId, tenantId, (tx, actor) =>
      withAgentExecutionIdentity(tx, actor, scope, runId, (capability) =>
        consumeApprovedExternalActionInTransaction(
          tx, capability, runId, approvalId, expectedParameters,
        ),
      ),
    );
  }

  try {
    const [role] = await db.execute<{ rolsuper: boolean; rolbypassrls: boolean }>(sql`
      select rolsuper, rolbypassrls from pg_roles where rolname = current_user
    `);
    assert.equal(role.rolsuper, false);
    assert.equal(role.rolbypassrls, false);
    await db.insert(schema.users).values([
      [ownerId, "owner"],
      [adminId, "admin"],
      [memberId, "member"],
      [otherOwnerId, "other-owner"],
      [nonMemberId, "agent-principal"],
    ].map(([id, name]) => ({
      id,
      email: `${id}@example.test`,
      name,
      emailVerified: true,
    })));
    for (const [currentTenantId, userId] of [
      [tenantId, ownerId],
      [otherTenantId, otherOwnerId],
    ]) {
      await db.transaction(async (tx) => {
        await tx.execute(sql`
          select set_config('app.tenant_id', ${currentTenantId}, true),
            set_config('app.user_id', ${userId}, true),
            set_config('app.tenant_membership_verified', '', true)
        `);
        await tx.insert(schema.tenants).values({
          id: currentTenantId, name: "Governance test", slug: currentTenantId,
        });
        await tx.insert(schema.tenantMemberships).values({
          tenantId: currentTenantId, userId, role: "owner",
        });
      });
    }
    await db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true), set_config('app.user_id', ${adminId}, true)`);
      await tx.insert(schema.tenantMemberships).values({ tenantId, userId: adminId, role: "admin" });
      await tx.execute(sql`select set_config('app.user_id', ${memberId}, true)`);
      await tx.insert(schema.tenantMemberships).values({ tenantId, userId: memberId, role: "member" });
    });
    await withTenantContext(ownerId, tenantId, async (tx) => {
      await tx.insert(schema.workspaces).values({
        id: workspaceId, tenantId, name: "Governance test", slug: "governance-test",
      });
      await tx.insert(schema.missions).values({
        id: missionId, tenantId, workspaceId, request: "Mission test",
        createdByUserId: ownerId, lifecycle: "in_progress",
      });
      await tx.insert(schema.workspaceAgents).values({
        id: agentId, tenantId, workspaceId,
        profileKey: "marketing-seo", name: "Alex",
      });
      await tx.insert(schema.missionTasks).values({
        id: taskId, tenantId, workspaceId, missionId,
        assignedAgentId: agentId, description: "Préparer une opération",
        status: "running",
      });
      await tx.insert(schema.agentRuns).values({
        id: runId, tenantId, workspaceId, missionId, taskId,
        workspaceAgentId: agentId, requestedByUserId: ownerId,
        status: "running", leaseExpiresAt,
      });
      await tx.insert(schema.agentCapabilityGrants).values([
        { tenantId, workspaceId, missionId, beneficiaryAgentId: agentId, family: "data", permission: "read_mission", grantedByUserId: ownerId },
        { tenantId, workspaceId, missionId, beneficiaryAgentId: agentId, family: "operational", permission: "execute_task", grantedByUserId: ownerId },
        { tenantId, workspaceId, missionId, beneficiaryAgentId: agentId, family: "operational", permission: "prepare_contribution", grantedByUserId: ownerId },
      ]);
      await tx.insert(schema.externalActionGrants).values({
        tenantId,
        workspaceId,
        workspaceAgentId: agentId,
        agentProfile: "marketing-seo",
        integration: "google",
        service: "gmail",
        operation: "send",
        level: "sensitive",
        grantedByUserId: ownerId,
      });
      await tx.insert(schema.externalActionGrants).values([
        {
          tenantId, workspaceId, workspaceAgentId: agentId,
          agentProfile: "marketing-seo",
          integration: "google", service: "gmail", operation: "create_draft",
          level: "prepare", grantedByUserId: ownerId,
        },
        {
          tenantId, workspaceId, workspaceAgentId: agentId,
          agentProfile: "marketing-seo",
          integration: "google", service: "docs", operation: "create_file",
          level: "write", grantedByUserId: ownerId,
        },
      ]);
    });

    await t.test("une autorisation reste liée au profil qui l’a reçue", async () => {
      await withTenantContext(ownerId, tenantId, async (tx) => {
        await tx.update(schema.workspaceAgents).set({ profileKey: "business-strategy" })
          .where(eq(schema.workspaceAgents.id, agentId));
      });
      try {
        await assert.rejects(createApproval(), TenantAccessError);
      } finally {
        await withTenantContext(ownerId, tenantId, async (tx) => {
          await tx.update(schema.workspaceAgents).set({ profileKey: "marketing-seo" })
            .where(eq(schema.workspaceAgents.id, agentId));
        });
      }
    });

    await t.test("la préparation et l’écriture restent des brouillons sans appel externe", async () => {
      const draftParameters = { to: "draft@example.test", subject: "Brouillon uniquement" };
      const fileParameters = { title: "Document préparé", body: "Contenu local" };
      const draft = await withTenantContext(ownerId, tenantId, (tx, actor) =>
        withAgentExecutionIdentity(tx, actor, scope, runId, (capability) =>
          proposeSensitiveExternalActionInTransaction(tx, capability, runId, {
            integration: "google", service: "gmail", operation: "create_draft",
            parameters: draftParameters,
          }),
        ),
      );
      const file = await withTenantContext(ownerId, tenantId, (tx, actor) =>
        withAgentExecutionIdentity(tx, actor, scope, runId, (capability) =>
          proposeSensitiveExternalActionInTransaction(tx, capability, runId, {
            integration: "google", service: "docs", operation: "create_file",
            parameters: fileParameters,
          }),
        ),
      );
      assert.equal(draft.status, "draft");
      assert.equal(file.status, "draft");
      await assert.rejects(withTenantContext(ownerId, tenantId, (tx, actor) =>
        withAgentExecutionIdentity(tx, actor, scope, runId, (capability) =>
          proposeSensitiveExternalActionInTransaction(tx, capability, runId, {
            integration: "google", service: "gmail", operation: "read",
            parameters: {},
          }),
        )), TenantAccessError);
      await withTenantContext(ownerId, tenantId, async (tx) => {
        const [savedDraft] = await tx.select({
          status: schema.externalActionApprovals.status,
          executionOutcome: schema.externalActionApprovals.executionOutcome,
        }).from(schema.externalActionApprovals).where(eq(schema.externalActionApprovals.id, draft.id));
        assert.deepEqual(savedDraft, { status: "draft", executionOutcome: "not_started" });
        const [savedWrite] = await tx.select({
          status: schema.externalActionApprovals.status,
          executionOutcome: schema.externalActionApprovals.executionOutcome,
        }).from(schema.externalActionApprovals).where(eq(schema.externalActionApprovals.id, file.id));
        assert.deepEqual(savedWrite, { status: "draft", executionOutcome: "not_started" });
      });
    });

    await t.test("une proposition d’agent reste en attente et ne s’auto-approuve pas", async () => {
      const approval = await createApproval();
      assert.equal(approval.payloadSha256.length, 64);
      await withTenantContext(ownerId, tenantId, async (tx) => {
        const [saved] = await tx.select({
          status: schema.externalActionApprovals.status,
          decidedByUserId: schema.externalActionApprovals.decidedByUserId,
          agentProfile: schema.externalActionApprovals.agentProfile,
          requestedByUserId: schema.externalActionApprovals.requestedByUserId,
        }).from(schema.externalActionApprovals).where(eq(schema.externalActionApprovals.id, approval.id));
        assert.equal(saved.status, "pending");
        assert.equal(saved.decidedByUserId, null);
        assert.equal(saved.agentProfile, "marketing-seo");
        assert.equal(saved.requestedByUserId, ownerId);
      });
      await withTenantContext(ownerId, tenantId, async (tx, actor) => {
        await assert.rejects(
          decideExternalActionApprovalInTransaction(tx, { ...actor, userId: nonMemberId }, {
            approvalId: approval.id, decision: "approve",
          }),
          TenantAccessError,
        );
      });
    });

    await t.test("le refus, l’absence de droit de validation et l’isolation tenant sont effectifs", async () => {
      const approval = await createApproval();
      await withTenantContext(memberId, tenantId, async (tx) => {
        const visible = await tx.select({ id: schema.externalActionApprovals.id })
          .from(schema.externalActionApprovals)
          .where(eq(schema.externalActionApprovals.id, approval.id));
        assert.equal(visible.length, 0);
      });
      await assert.rejects(decide(memberId, approval.id), TenantAccessError);
      await assert.rejects(
        withTenantContext(otherOwnerId, otherTenantId, (tx, actor) =>
          decideExternalActionApprovalInTransaction(tx, actor, {
            approvalId: approval.id, decision: "approve",
          })),
        TenantAccessError,
      );
      const result = await decide(adminId, approval.id, "reject");
      assert.equal(result.status, "rejected");
      await assert.rejects(decide(adminId, approval.id), /plus en attente/);
    });

    await t.test("une approbation expirée est persistée comme expirée", async () => {
      const approval = await createApproval();
      await withTenantContext(ownerId, tenantId, async (tx) => {
        await tx.update(schema.externalActionApprovals)
          .set({ expiresAt: new Date(Date.now() - 1000) })
          .where(eq(schema.externalActionApprovals.id, approval.id));
      });
      assert.equal((await decide(adminId, approval.id)).status, "expired");
      await withTenantContext(ownerId, tenantId, async (tx) => {
        const [saved] = await tx.select({ status: schema.externalActionApprovals.status })
          .from(schema.externalActionApprovals).where(eq(schema.externalActionApprovals.id, approval.id));
        assert.equal(saved.status, "expired");
      });
    });

    await t.test("une approbation inutilisée peut être révoquée et ne peut plus être consommée", async () => {
      const approval = await createApproval();
      assert.equal((await decide(adminId, approval.id)).status, "approved");
      const revoked = await withTenantContext(adminId, tenantId, (tx, actor) =>
        revokeExternalActionApprovalInTransaction(tx, actor, approval.id));
      assert.equal(revoked.status, "revoked");
      await assert.rejects(consume(approval.id, approval.parameters), /approbation est invalide/);
    });

    await t.test("la modification des paramètres après approbation bloque la consommation", async () => {
      const approval = await createApproval();
      await decide(adminId, approval.id);
      await assert.rejects(consume(approval.id, { ...(approval.parameters as typeof parameters), body: "Contenu modifié" }), /ne correspond plus/);
      const accepted = await consume(approval.id, approval.parameters);
      assert.equal(accepted.consumed, true);
      if (accepted.consumed) assert.deepEqual(accepted.parameters, approval.parameters);
    });

    await t.test("une permission retirée avant la décision humaine interdit l’approbation", async () => {
      const approval = await createApproval();
      await withTenantContext(ownerId, tenantId, async (tx) => {
        await tx.update(schema.externalActionGrants).set({
          revokedAt: new Date(), revokedByUserId: ownerId,
        }).where(and(
          eq(schema.externalActionGrants.tenantId, tenantId),
          eq(schema.externalActionGrants.workspaceAgentId, agentId),
        ));
      });
      await assert.rejects(decide(adminId, approval.id), /autorisation de l’entreprise n’est plus active/);
      await withTenantContext(ownerId, tenantId, async (tx) => {
        const [saved] = await tx.select({ status: schema.externalActionApprovals.status })
          .from(schema.externalActionApprovals).where(eq(schema.externalActionApprovals.id, approval.id));
        assert.equal(saved.status, "pending");
        await tx.insert(schema.externalActionGrants).values({
          tenantId, workspaceId, workspaceAgentId: agentId,
          agentProfile: "marketing-seo",
          integration: "google", service: "gmail", operation: "send",
          level: "sensitive", grantedByUserId: ownerId,
        });
      });
    });

    await t.test("le retrait d’une permission après approbation bloque l’exécution", async () => {
      const approval = await createApproval();
      await decide(adminId, approval.id);
      await withTenantContext(ownerId, tenantId, async (tx) => {
        await tx.update(schema.externalActionGrants).set({
          revokedAt: new Date(),
          revokedByUserId: ownerId,
        }).where(and(
          eq(schema.externalActionGrants.tenantId, tenantId),
          eq(schema.externalActionGrants.workspaceAgentId, agentId),
        ));
      });
      await assert.rejects(consume(approval.id, approval.parameters), /autorisation de l’entreprise a été retirée/);
    });

    await t.test("deux propositions concurrentes du même contenu créent une seule demande", async () => {
      await withTenantContext(ownerId, tenantId, async (tx) => {
        await tx.insert(schema.externalActionGrants).values({
          tenantId, workspaceId, workspaceAgentId: agentId,
          agentProfile: "marketing-seo",
          integration: "google", service: "gmail", operation: "send",
          level: "sensitive", grantedByUserId: ownerId,
        }).onConflictDoNothing();
      });
      const concurrentParameters = { ...parameters, subject: "Concurrent proposal" };
      const payloadSha256 = canonicalExternalActionParameters(concurrentParameters).sha256;
      const [first, second] = await Promise.all([
        createApproval(concurrentParameters), createApproval(concurrentParameters),
      ]);
      assert.equal(first.id, second.id);
      await withTenantContext(ownerId, tenantId, async (tx) => {
        const rows = await tx.select({ id: schema.externalActionApprovals.id })
          .from(schema.externalActionApprovals).where(and(
            eq(schema.externalActionApprovals.agentRunId, runId),
            eq(schema.externalActionApprovals.status, "pending"),
            eq(schema.externalActionApprovals.payloadSha256, payloadSha256),
          ));
        assert.equal(rows.length, 1);
        const events = await tx.select({ id: schema.externalActionApprovalEvents.id })
          .from(schema.externalActionApprovalEvents).where(and(
            eq(schema.externalActionApprovalEvents.approvalId, first.id),
            eq(schema.externalActionApprovalEvents.action, "approval_requested"),
          ));
        assert.equal(events.length, 1);
      });
    });

    await t.test("la consommation est à usage unique et un résultat non externe n’est pas créé", async () => {
      await withTenantContext(ownerId, tenantId, async (tx) => {
        await tx.insert(schema.externalActionGrants).values({
          tenantId, workspaceId, workspaceAgentId: agentId,
          agentProfile: "marketing-seo",
          integration: "google", service: "gmail", operation: "send",
          level: "sensitive", grantedByUserId: ownerId,
        }).onConflictDoNothing();
      });
      const approval = await createApproval();
      await decide(adminId, approval.id);
      const first = await consume(approval.id, approval.parameters);
      assert.equal(first.consumed, true);
      await assert.rejects(consume(approval.id, approval.parameters), /invalide, expirée/);
      await withTenantContext(ownerId, tenantId, async (tx) => {
        const [saved] = await tx.select({
          status: schema.externalActionApprovals.status,
          executionOutcome: schema.externalActionApprovals.executionOutcome,
        }).from(schema.externalActionApprovals).where(eq(schema.externalActionApprovals.id, approval.id));
        assert.equal(saved.status, "consumed");
        assert.equal(saved.executionOutcome, "started");
        assert.equal(await tx.select().from(schema.googleIntegrationAudit)
          .where(eq(schema.googleIntegrationAudit.tenantId, tenantId)).then((rows) => rows.length), 0);
      });
    });

    await t.test("deux décisions concurrentes ne peuvent approuver qu’une fois", async () => {
      const approval = await createApproval();
      const results = await Promise.allSettled([
        decide(adminId, approval.id),
        decide(adminId, approval.id),
      ]);
      assert.equal(results.filter((item) => item.status === "fulfilled").length, 1);
      assert.equal(results.filter((item) => item.status === "rejected").length, 1);
    });

    await t.test("le journal protégé ne permet ni mise à jour ni suppression", async () => {
      const approval = await createApproval();
      await withTenantContext(ownerId, tenantId, async (tx) => {
        const updated = await tx.update(schema.externalActionApprovalEvents)
          .set({ outcome: "tampered" })
          .where(and(
            eq(schema.externalActionApprovalEvents.tenantId, tenantId),
            eq(schema.externalActionApprovalEvents.approvalId, approval.id),
          )).returning({ id: schema.externalActionApprovalEvents.id });
        assert.equal(updated.length, 0);
        const removed = await tx.delete(schema.externalActionApprovalEvents)
          .where(eq(schema.externalActionApprovalEvents.approvalId, approval.id))
          .returning({ id: schema.externalActionApprovalEvents.id });
        assert.equal(removed.length, 0);
      });
    });
  } finally {
    await client.end();
  }
});
