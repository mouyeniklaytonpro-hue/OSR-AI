import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { config } from "dotenv";
import { and, eq, inArray, sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

config({ path: process.env.ENV_FILE ?? ".env.test" });

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (process.env.REQUIRE_TEST_DATABASE === "1" && !testDatabaseUrl) {
  throw new Error(
    "Set TEST_DATABASE_URL in .env.test before running the PostgreSQL isolation test.",
  );
}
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
    client = postgres(testDatabaseUrl, { max: 2, prepare: false });
  }
  database ??= drizzle(client, { schema });
  return database;
}

after(async () => {
  await client?.end();
});

test(
  "PostgreSQL isolates tenant rows and rejects writes across tenant contexts",
  { skip: !testDatabaseUrl },
  async () => {
    const db = getTestDatabase();
    const userA = randomUUID();
    const userB = randomUUID();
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
        /row-level security/i,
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
          await transaction
            .delete(schema.tenants)
            .where(eq(schema.tenants.id, tenantId));
        });
      }
      await db.delete(schema.users).where(inArray(schema.users.id, [userA, userB]));
    }
  },
);
