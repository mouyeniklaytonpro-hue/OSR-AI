import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { config } from "dotenv";
import { and, eq, inArray, sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { closeDatabase, withTenantContext } from "./database";
import { purgeExpiredGoogleRevocationsInTransaction } from "../google-revocation-purge.server";
import { authorizeConfiguredDatabaseTarget } from "../../../scripts/db-target-guard.cjs";

config({ path: process.env.ENV_FILE ?? ".env.test" });

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (process.env.REQUIRE_TEST_DATABASE === "1" && !testDatabaseUrl) {
  throw new Error(
    "Set TEST_DATABASE_URL in .env.test before running the PostgreSQL isolation test.",
  );
}
const authorizedTestTarget = testDatabaseUrl
  ? authorizeConfiguredDatabaseTarget("TEST_DATABASE_URL")
  : undefined;
if (testDatabaseUrl) {
  process.env.DATABASE_URL = testDatabaseUrl;
}

let client: ReturnType<typeof postgres> | undefined;
let database: PostgresJsDatabase<typeof schema> | undefined;

function getTestDatabase(): PostgresJsDatabase<typeof schema> {
  if (!testDatabaseUrl) {
    throw new Error("TEST_DATABASE_URL is required for tenant integration tests.");
  }
  if (!client) {
    if (!authorizedTestTarget) throw new Error("TEST_DATABASE_URL is required.");
    client = postgres(authorizedTestTarget.connectionString, {
      max: 2,
      prepare: false,
      ssl: authorizedTestTarget.ssl,
    });
  }
  database ??= drizzle(client, { schema });
  return database;
}

function isRowSecurityError(error: unknown): boolean {
  return error instanceof Error &&
    (error.message.includes("row-level security") ||
      (error.cause instanceof Error && error.cause.message.includes("row-level security")));
}

function hasDatabaseErrorCode(error: unknown, code: string): boolean {
  for (let current = error; current instanceof Error; current = current.cause) {
    if ("code" in current && current.code === code) return true;
  }
  return false;
}

after(async () => {
  await client?.end();
  await closeDatabase();
});

test(
  "PostgreSQL isolates tenant rows and rejects writes across tenant contexts",
  { skip: !testDatabaseUrl },
  async () => {
    const db = getTestDatabase();
    const [role] = await db.execute<{ rolsuper: boolean; rolbypassrls: boolean }>(sql`
      select rolsuper, rolbypassrls from pg_roles where rolname = current_user
    `);
    assert.ok(role);
    assert.equal(role.rolsuper, false, "The test role must not be a superuser");
    assert.equal(role.rolbypassrls, false, "The test role must not bypass RLS");
    const protectedTables = await db.execute<{
      relname: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(sql`
      select relname, relrowsecurity, relforcerowsecurity
      from pg_class join pg_namespace on pg_namespace.oid = pg_class.relnamespace
      where pg_namespace.nspname = 'public'
        and relname in ('google_oauth_states', 'google_connections',
          'google_agent_grants', 'google_integration_audit')
    `);
    assert.equal(protectedTables.length, 4);
    for (const table of protectedTables) {
      assert.equal(table.relrowsecurity, true, `${table.relname} must enable RLS`);
      assert.equal(table.relforcerowsecurity, true, `${table.relname} must force RLS`);
    }
    const userA = randomUUID();
    const userB = randomUUID();
    const memberA = randomUUID();
    const memberB = randomUUID();
    const tenantA = randomUUID();
    const tenantB = randomUUID();
    const suffix = randomUUID();

    try {
      await db.insert(schema.users).values([
        {
          id: userA,
          email: `isolation-a-${suffix}@example.test`,
          name: "Isolation A",
          emailVerified: true,
        },
        {
          id: userB,
          email: `isolation-b-${suffix}@example.test`,
          name: "Isolation B",
          emailVerified: true,
        },
        {
          id: memberA,
          email: `isolation-member-a-${suffix}@example.test`,
          name: "Member A",
          emailVerified: true,
        },
        {
          id: memberB,
          email: `isolation-member-b-${suffix}@example.test`,
          name: "Member B",
          emailVerified: true,
        },
      ]);

      for (const [tenantId, userId, slug] of [
        [tenantA, userA, `isolation-a-${suffix}`],
        [tenantB, userB, `isolation-b-${suffix}`],
      ]) {
        await db.transaction(async (transaction) => {
          await transaction.execute(sql`
            select
              set_config('app.tenant_id', ${tenantId}, true),
              set_config('app.user_id', ${userId}, true),
              set_config('app.tenant_membership_verified', '', true)
          `);
          await transaction.insert(schema.tenants).values({
            id: tenantId,
            name: slug,
            slug,
          });
          await transaction.insert(schema.tenantMemberships).values({
            tenantId,
            userId,
            role: "owner",
          });
          await transaction.insert(schema.tenantSettings).values({ tenantId });
          await transaction.insert(schema.workspaces).values({
            tenantId,
            name: "General",
            slug: "general",
          });
        });
      }

      for (const [tenantId, memberId] of [[tenantA, memberA], [tenantB, memberB]]) {
        await db.transaction(async (transaction) => {
          await transaction.execute(sql`
            select set_config('app.tenant_id', ${tenantId}, true),
              set_config('app.user_id', ${memberId}, true)
          `);
          await transaction.insert(schema.tenantMemberships).values({
            tenantId, userId: memberId, role: "member",
          });
        });
      }

      const tenantARows = await db.transaction(async (transaction) => {
        await transaction.execute(sql`
          select
            set_config('app.tenant_id', ${tenantA}, true),
            set_config('app.user_id', ${userA}, true),
            set_config('app.tenant_membership_verified', '', true)
        `);
        const [membership] = await transaction
          .select({ tenantId: schema.tenantMemberships.tenantId })
          .from(schema.tenantMemberships)
          .where(
            and(
              eq(schema.tenantMemberships.tenantId, tenantA),
              eq(schema.tenantMemberships.userId, userA),
            ),
          )
          .limit(1);
        assert.ok(membership);

        const ownSettings = await transaction
          .select({ tenantId: schema.tenantSettings.tenantId })
          .from(schema.tenantSettings);
        const ownWorkspaces = await transaction
          .select({ tenantId: schema.workspaces.tenantId })
          .from(schema.workspaces);
        const hiddenSettings = await transaction
          .select({ tenantId: schema.tenantSettings.tenantId })
          .from(schema.tenantSettings)
          .where(eq(schema.tenantSettings.tenantId, tenantB));

        return { ownSettings, ownWorkspaces, hiddenSettings };
      });

      assert.deepEqual(tenantARows.ownSettings, [{ tenantId: tenantA }]);
      assert.deepEqual(tenantARows.ownWorkspaces, [{ tenantId: tenantA }]);
      assert.deepEqual(tenantARows.hiddenSettings, []);

      const workspaceA = await db.transaction(async (transaction) => {
        await transaction.execute(sql`
          select
            set_config('app.tenant_id', ${tenantA}, true),
            set_config('app.user_id', ${userA}, true),
            set_config('app.tenant_membership_verified', 'true', true)
        `);
        const [workspace] = await transaction.select().from(schema.workspaces)
          .where(eq(schema.workspaces.tenantId, tenantA)).limit(1);
        const [mission] = await transaction.insert(schema.missions).values({
          tenantId: tenantA,
          workspaceId: workspace.id,
          request: "Mission d'isolation",
          objective: "Vérifier la persistance",
          createdByUserId: userA,
          lifecycle: "draft",
        }).returning();
        await transaction.insert(schema.missionEvents).values({
          tenantId: tenantA,
          workspaceId: workspace.id,
          missionId: mission.id,
          actorUserId: userA,
          action: "created",
          details: { source: "integration-test" },
        });
        const [agent] = await transaction.insert(schema.workspaceAgents).values({
          tenantId: tenantA,
          workspaceId: workspace.id,
          profileKey: "marketing-seo",
          name: "Alex",
        }).returning();
        const [task] = await transaction.insert(schema.missionTasks).values({
          tenantId: tenantA,
          workspaceId: workspace.id,
          missionId: mission.id,
          assignedAgentId: agent.id,
          description: "Sous-tâche de test d’isolation",
        }).returning();
        const [concurrentTask] = await transaction.insert(schema.missionTasks).values({
          tenantId: tenantA,
          workspaceId: workspace.id,
          missionId: mission.id,
          assignedAgentId: agent.id,
          description: "Sous-tâche de test de concurrence",
        }).returning();
        await transaction.insert(schema.agentRuns).values({
          tenantId: tenantA,
          workspaceId: workspace.id,
          missionId: mission.id,
          taskId: task.id,
          workspaceAgentId: agent.id,
          idempotencyKey: `isolated-${suffix}`,
          status: "running",
          leaseExpiresAt: new Date(Date.now() + 60_000),
        });
        return {
          workspaceId: workspace.id,
          missionId: mission.id,
          taskId: task.id,
          concurrentTaskId: concurrentTask.id,
          workspaceAgentId: agent.id,
        };
      });

      const googleConnectionA = await db.transaction(async (transaction) => {
        await transaction.execute(sql`
          select
            set_config('app.tenant_id', ${tenantA}, true),
            set_config('app.user_id', ${userA}, true),
            set_config('app.tenant_membership_verified', 'true', true)
        `);
        const [connection] = await transaction.insert(schema.googleConnections).values({
          tenantId: tenantA,
          accountId: `test-account-${suffix}`,
          email: `google-${suffix}@example.test`,
          scopes: ["https://www.googleapis.com/auth/calendar.events.readonly"],
          status: "active",
          accessTokenCiphertext: "test-ciphertext",
          connectedByUserId: userA,
        }).returning();
        await transaction.insert(schema.googleAgentGrants).values({
          tenantId: tenantA,
          connectionId: connection.id,
          agentId: "jarvis",
          service: "calendar",
          operation: "list",
          grantedByUserId: userA,
        });
        return connection;
      });

      const visibleGoogleConnections = await db.transaction(async (transaction) => {
        await transaction.execute(sql`
          select
            set_config('app.tenant_id', ${tenantA}, true),
            set_config('app.user_id', ${userA}, true),
            set_config('app.tenant_membership_verified', 'true', true)
        `);
        return transaction.select({ id: schema.googleConnections.id })
          .from(schema.googleConnections);
      });
      assert.deepEqual(visibleGoogleConnections, [{ id: googleConnectionA.id }]);

      const hiddenGoogleRows = await db.transaction(async (transaction) => {
        await transaction.execute(sql`
          select
            set_config('app.tenant_id', ${tenantB}, true),
            set_config('app.user_id', ${userB}, true),
            set_config('app.tenant_membership_verified', 'true', true)
        `);
        const connections = await transaction.select({ id: schema.googleConnections.id })
          .from(schema.googleConnections);
        const grants = await transaction.select({ id: schema.googleAgentGrants.id })
          .from(schema.googleAgentGrants);
        return { connections, grants };
      });
      assert.deepEqual(hiddenGoogleRows, { connections: [], grants: [] });

      const googleConnectionB = await db.transaction(async (transaction) => {
        await transaction.execute(sql`
          select set_config('app.tenant_id', ${tenantB}, true),
            set_config('app.user_id', ${userB}, true),
            set_config('app.tenant_membership_verified', 'true', true)
        `);
        const [connection] = await transaction.insert(schema.googleConnections).values({
          tenantId: tenantB,
          accountId: `test-account-b-${suffix}`,
          email: `google-b-${suffix}@example.test`,
          scopes: ["https://www.googleapis.com/auth/gmail.readonly"],
          accessTokenCiphertext: "test-ciphertext-b",
          connectedByUserId: userB,
        }).returning();
        const [grant] = await transaction.insert(schema.googleAgentGrants).values({
          tenantId: tenantB,
          connectionId: connection.id,
          agentId: "jarvis",
          service: "gmail",
          operation: "list",
          grantedByUserId: userB,
        }).returning();
        await transaction.insert(schema.googleIntegrationAudit).values({
          tenantId: tenantB,
          connectionId: connection.id,
          actorUserId: userB,
          action: "test",
          outcome: "success",
        });
        return { connection, grant };
      });

      for (const userId of [userA, memberA]) {
        await db.transaction(async (transaction) => {
          await transaction.execute(sql`
            select set_config('app.tenant_id', ${tenantA}, true),
              set_config('app.user_id', ${userId}, true),
              set_config('app.tenant_membership_verified', 'true', true)
          `);
          assert.deepEqual(await transaction.select().from(schema.googleConnections)
            .where(eq(schema.googleConnections.id, googleConnectionB.connection.id)), []);
          assert.deepEqual(await transaction.select().from(schema.googleAgentGrants)
            .where(eq(schema.googleAgentGrants.id, googleConnectionB.grant.id)), []);
          assert.deepEqual(await transaction.select().from(schema.googleIntegrationAudit)
            .where(eq(schema.googleIntegrationAudit.connectionId, googleConnectionB.connection.id)), []);
          assert.deepEqual(await transaction.update(schema.googleAgentGrants)
            .set({ revokedAt: new Date(), revokedByUserId: userId })
            .where(eq(schema.googleAgentGrants.id, googleConnectionB.grant.id)).returning(), []);
        });
      }

      await assert.rejects(db.transaction(async (transaction) => {
        await transaction.execute(sql`
          select set_config('app.tenant_id', ${tenantA}, true),
            set_config('app.user_id', ${userA}, true),
            set_config('app.tenant_membership_verified', 'true', true)
        `);
        await transaction.insert(schema.googleAgentGrants).values({
          tenantId: tenantA,
          connectionId: googleConnectionB.connection.id,
          agentId: "jarvis",
          service: "gmail",
          operation: "list",
          grantedByUserId: userA,
        });
      }), (error: unknown) => hasDatabaseErrorCode(error, "23503"));

      await assert.rejects(db.transaction(async (transaction) => {
        await transaction.execute(sql`
          select set_config('app.tenant_id', ${tenantA}, true),
            set_config('app.user_id', ${userA}, true),
            set_config('app.tenant_membership_verified', 'true', true)
        `);
        await transaction.insert(schema.googleIntegrationAudit).values({
          tenantId: tenantA,
          connectionId: googleConnectionB.connection.id,
          actorUserId: userA,
          action: "cross_tenant_test",
          outcome: "rejected",
        });
      }), (error: unknown) => hasDatabaseErrorCode(error, "23503"));

      await assert.rejects(db.transaction(async (transaction) => {
        await transaction.execute(sql`
          select set_config('app.tenant_id', ${tenantA}, true),
            set_config('app.user_id', ${userA}, true),
            set_config('app.tenant_membership_verified', 'true', true)
        `);
        await transaction.update(schema.googleConnections).set({
          revocationState: "pending",
          revocationTokenCiphertext: "test-ciphertext",
          revocationExpiresAt: new Date(),
        }).where(eq(schema.googleConnections.id, googleConnectionA.id));
      }), (error: unknown) => hasDatabaseErrorCode(error, "23514"));

      const expiredAt = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
      const future = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const insertPending = (tenantId: string, userId: string, accountId: string, revokedAt: Date, expiresAt = future) =>
        withTenantContext(userId, tenantId, async (transaction) => {
          const [connection] = await transaction.insert(schema.googleConnections).values({
            tenantId, accountId, email: `${accountId}@example.test`,
            connectedByUserId: userId, status: "revoked", revokedAt,
            revocationState: "pending", revocationTokenCiphertext: "encrypted-test-token",
            revocationExpiresAt: expiresAt,
          }).returning();
          return connection.id;
        });
      const expiredA = await insertPending(tenantA, userA, `expired-a-${suffix}`, expiredAt);
      const deadlineA = await insertPending(tenantA, userA, `deadline-a-${suffix}`, new Date(), new Date(Date.now() - 1000));
      const pendingA = await insertPending(tenantA, userA, `pending-a-${suffix}`, new Date());
      const expiredB = await insertPending(tenantB, userB, `expired-b-${suffix}`, expiredAt);
      await assert.rejects(
        withTenantContext(userB, tenantA, purgeExpiredGoogleRevocationsInTransaction),
      );
      await assert.rejects(
        withTenantContext(memberA, tenantA, purgeExpiredGoogleRevocationsInTransaction),
      );
      assert.deepEqual(await withTenantContext(userA, tenantA, purgeExpiredGoogleRevocationsInTransaction), { expiredCount: 2 });
      assert.deepEqual(await withTenantContext(userA, tenantA, purgeExpiredGoogleRevocationsInTransaction), { expiredCount: 0 });
      await withTenantContext(userA, tenantA, async (transaction) => {
        const rows = await transaction.select({
          id: schema.googleConnections.id,
          state: schema.googleConnections.revocationState,
          token: schema.googleConnections.revocationTokenCiphertext,
          expiry: schema.googleConnections.revocationExpiresAt,
        }).from(schema.googleConnections).where(inArray(schema.googleConnections.id, [expiredA, deadlineA, pendingA, expiredB]));
        assert.deepEqual(rows.find((row) => row.id === expiredA), {
          id: expiredA, state: "expired", token: null, expiry: null,
        });
        assert.deepEqual(rows.find((row) => row.id === deadlineA), {
          id: deadlineA, state: "expired", token: null, expiry: null,
        });
        assert.equal(rows.find((row) => row.id === pendingA)?.token, "encrypted-test-token");
        assert.equal(rows.some((row) => row.id === expiredB), false);
        const audit = await transaction.select().from(schema.googleIntegrationAudit).where(and(
          eq(schema.googleIntegrationAudit.connectionId, expiredA),
          eq(schema.googleIntegrationAudit.action, "google_token_revocation"),
        ));
        assert.equal(audit.length, 1);
        assert.equal(audit[0].actorUserId, userA);
      });
      await withTenantContext(userB, tenantB, async (transaction) => {
        const [row] = await transaction.select().from(schema.googleConnections)
          .where(eq(schema.googleConnections.id, expiredB));
        assert.equal(row.revocationTokenCiphertext, "encrypted-test-token");
      });

      for (const [tenantId, userId] of [[tenantB, memberA], [tenantA, memberB]]) {
        await db.transaction(async (transaction) => {
          await transaction.execute(sql`
            select set_config('app.tenant_id', ${tenantId}, true),
              set_config('app.user_id', ${userId}, true),
              set_config('app.tenant_membership_verified', '', true)
          `);
          assert.deepEqual(await transaction.select().from(schema.googleConnections), []);
          assert.deepEqual(await transaction.select().from(schema.googleAgentGrants), []);
          assert.deepEqual(await transaction.select().from(schema.googleIntegrationAudit), []);
        });
      }

      await assert.rejects(
        db.transaction(async (transaction) => {
          await transaction.execute(sql`
            select
              set_config('app.tenant_id', ${tenantB}, true),
              set_config('app.user_id', ${userB}, true),
              set_config('app.tenant_membership_verified', 'true', true)
          `);
          await transaction.insert(schema.googleConnections).values({
            tenantId: tenantA,
            accountId: `cross-tenant-${suffix}`,
            email: `cross-${suffix}@example.test`,
            scopes: [],
            connectedByUserId: userA,
          });
        }),
        isRowSecurityError,
      );

      const persistedEvents = await db.transaction(async (transaction) => {
        await transaction.execute(sql`
          select
            set_config('app.tenant_id', ${tenantA}, true),
            set_config('app.user_id', ${userA}, true),
            set_config('app.tenant_membership_verified', 'true', true)
        `);
        return transaction.select().from(schema.missionEvents)
          .where(eq(schema.missionEvents.missionId, workspaceA.missionId));
      });
      assert.equal(persistedEvents.length, 1);
      assert.equal(persistedEvents[0].action, "created");

      const persistedRuns = await db.transaction(async (transaction) => {
        await transaction.execute(sql`
          select
            set_config('app.tenant_id', ${tenantA}, true),
            set_config('app.user_id', ${userA}, true),
            set_config('app.tenant_membership_verified', 'true', true)
        `);
        return transaction.select().from(schema.agentRuns)
          .where(eq(schema.agentRuns.missionId, workspaceA.missionId));
      });
      assert.equal(persistedRuns.length, 1);
      assert.equal(persistedRuns[0].taskId, workspaceA.taskId);

      const crossTaskIdempotency = db.transaction(async (transaction) => {
        await transaction.execute(sql`
          select
            set_config('app.tenant_id', ${tenantA}, true),
            set_config('app.user_id', ${userA}, true),
            set_config('app.tenant_membership_verified', 'true', true)
        `);
        return transaction.insert(schema.agentRuns).values({
          tenantId: tenantA,
          workspaceId: workspaceA.workspaceId,
          missionId: workspaceA.missionId,
          taskId: workspaceA.concurrentTaskId,
          workspaceAgentId: workspaceA.workspaceAgentId,
          idempotencyKey: `isolated-${suffix}`,
          status: "running",
          leaseExpiresAt: new Date(Date.now() + 60_000),
        });
      });
      await assert.rejects(crossTaskIdempotency);

      const concurrentClaim = (idempotencyKey: string) =>
        db.transaction(async (transaction) => {
          await transaction.execute(sql`
            select
              set_config('app.tenant_id', ${tenantA}, true),
              set_config('app.user_id', ${userA}, true),
              set_config('app.tenant_membership_verified', 'true', true)
          `);
          await transaction.insert(schema.agentRuns).values({
            tenantId: tenantA,
            workspaceId: workspaceA.workspaceId,
            missionId: workspaceA.missionId,
            taskId: workspaceA.concurrentTaskId,
            workspaceAgentId: workspaceA.workspaceAgentId,
            idempotencyKey,
            status: "running",
            leaseExpiresAt: new Date(Date.now() + 60_000),
          });
        });
      const concurrentClaims = await Promise.allSettled([
        concurrentClaim(`claim-a-${suffix}`),
        concurrentClaim(`claim-b-${suffix}`),
      ]);
      assert.equal(
        concurrentClaims.filter((claim) => claim.status === "fulfilled").length,
        1,
      );
      assert.equal(
        concurrentClaims.filter((claim) => claim.status === "rejected").length,
        1,
      );

      const hiddenMissionEvents = await db.transaction(async (transaction) => {
        await transaction.execute(sql`
          select
            set_config('app.tenant_id', ${tenantB}, true),
            set_config('app.user_id', ${userB}, true),
            set_config('app.tenant_membership_verified', 'true', true)
        `);
        return transaction.select().from(schema.missionEvents)
          .where(eq(schema.missionEvents.missionId, workspaceA.missionId));
      });
      assert.deepEqual(hiddenMissionEvents, []);
      const hiddenAgentRuns = await db.transaction(async (transaction) => {
        await transaction.execute(sql`
          select
            set_config('app.tenant_id', ${tenantB}, true),
            set_config('app.user_id', ${userB}, true),
            set_config('app.tenant_membership_verified', 'true', true)
        `);
        return transaction.select().from(schema.agentRuns)
          .where(eq(schema.agentRuns.missionId, workspaceA.missionId));
      });
      assert.deepEqual(hiddenAgentRuns, []);
      await assert.rejects(
        db.transaction(async (transaction) => {
          await transaction.execute(sql`
            select
              set_config('app.tenant_id', ${tenantB}, true),
              set_config('app.user_id', ${userB}, true),
              set_config('app.tenant_membership_verified', 'true', true)
          `);
          await transaction.insert(schema.agentRuns).values({
            tenantId: tenantA,
            workspaceId: workspaceA.workspaceId,
            missionId: workspaceA.missionId,
            taskId: workspaceA.taskId,
            workspaceAgentId: workspaceA.workspaceAgentId,
            idempotencyKey: `cross-tenant-${suffix}`,
            status: "running",
            leaseExpiresAt: new Date(Date.now() + 60_000),
          });
        }),
        isRowSecurityError,
      );

      await assert.rejects(
        db.transaction(async (transaction) => {
          await transaction.execute(sql`
            select
              set_config('app.tenant_id', ${tenantB}, true),
              set_config('app.user_id', ${userB}, true),
              set_config('app.tenant_membership_verified', 'true', true)
          `);
          await transaction.insert(schema.missionEvents).values({
            tenantId: tenantA,
            workspaceId: workspaceA.workspaceId,
            missionId: workspaceA.missionId,
            actorUserId: userB,
            action: "cross_tenant",
          });
        }),
        isRowSecurityError,
      );

      const nonMemberRows = await db.transaction(async (transaction) => {
        await transaction.execute(sql`
          select
            set_config('app.tenant_id', ${tenantB}, true),
            set_config('app.user_id', ${userA}, true)
        `);
        return transaction
          .select({ tenantId: schema.tenantSettings.tenantId })
          .from(schema.tenantSettings);
      });
      assert.deepEqual(nonMemberRows, []);

      const hiddenMemberships = await db.transaction(async (transaction) => {
        await transaction.execute(sql`
          select
            set_config('app.tenant_id', ${tenantB}, true),
            set_config('app.user_id', ${userA}, true),
            set_config('app.tenant_membership_verified', '', true)
        `);
        return transaction
          .select({ userId: schema.tenantMemberships.userId })
          .from(schema.tenantMemberships)
          .where(eq(schema.tenantMemberships.tenantId, tenantB));
      });
      assert.deepEqual(hiddenMemberships, []);

      await assert.rejects(
        db.transaction(async (transaction) => {
          await transaction.execute(sql`
            select
              set_config('app.tenant_id', ${tenantA}, true),
              set_config('app.user_id', ${userA}, true),
              set_config('app.tenant_membership_verified', '', true)
          `);
          await transaction.insert(schema.workspaces).values({
            tenantId: tenantB,
            name: "Cross-tenant attempt",
            slug: `cross-${suffix}`,
          });
        }),
        isRowSecurityError,
      );

      const tenantBRows = await db.transaction(async (transaction) => {
        await transaction.execute(sql`
          select
            set_config('app.tenant_id', ${tenantB}, true),
            set_config('app.user_id', ${userB}, true),
            set_config('app.tenant_membership_verified', '', true)
        `);
        return transaction
          .select({ tenantId: schema.tenantSettings.tenantId })
          .from(schema.tenantSettings);
      });
      assert.deepEqual(tenantBRows, [{ tenantId: tenantB }]);
    } finally {
      for (const [tenantId, userId] of [
        [tenantA, userA],
        [tenantB, userB],
      ]) {
        await db.transaction(async (transaction) => {
          await transaction.execute(sql`
            select
              set_config('app.tenant_id', ${tenantId}, true),
              set_config('app.user_id', ${userId}, true),
              set_config('app.tenant_membership_verified', '', true)
          `);
          await transaction.delete(schema.googleIntegrationAudit)
            .where(eq(schema.googleIntegrationAudit.tenantId, tenantId));
          await transaction.delete(schema.googleAgentGrants)
            .where(eq(schema.googleAgentGrants.tenantId, tenantId));
          await transaction.delete(schema.googleConnections)
            .where(eq(schema.googleConnections.tenantId, tenantId));
          await transaction
            .delete(schema.tenants)
            .where(eq(schema.tenants.id, tenantId));
        });
      }
      await db.delete(schema.users).where(inArray(schema.users.id, [userA, userB, memberA, memberB]));
    }
  },
);
