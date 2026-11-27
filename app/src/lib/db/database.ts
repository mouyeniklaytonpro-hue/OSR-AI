import "server-only";

import { and, eq } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { authorizeConfiguredDatabaseTarget } from "../../../scripts/db-target-guard.cjs";
import * as schema from "./schema";

export type Database = PostgresJsDatabase<typeof schema>;
export type TenantTransaction = Parameters<
  Parameters<Database["transaction"]>[0]
>[0];

export class TenantAccessError extends Error {
  constructor() {
    super("L'accès à cet espace de travail n'est pas autorisé.");
    this.name = "TenantAccessError";
  }
}

export interface TenantMembershipContext {
  tenantId: string;
  userId: string;
  role: (typeof schema.tenantRole.enumValues)[number];
}

let database: Database | undefined;
let databaseClient: ReturnType<typeof postgres> | undefined;

export function getDatabase(): Database {
  if (database) return database;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required to access PostgreSQL.");
  }

  const target = authorizeConfiguredDatabaseTarget("DATABASE_URL");
  databaseClient = postgres(target.connectionString, {
    max: 10,
    connect_timeout: 10,
    idle_timeout: 20,
    prepare: false,
    ssl: target.ssl,
  });
  database = drizzle(databaseClient, { schema });
  return database;
}

export async function closeDatabase(): Promise<void> {
  const client = databaseClient;
  databaseClient = undefined;
  database = undefined;
  await client?.end();
}

function requireUuid(value: string, label: string): void {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  ) {
    throw new TypeError(`${label} must be a valid UUID.`);
  }
}

async function setTenantSession(
  transaction: TenantTransaction,
  tenantId: string,
  userId: string,
): Promise<void> {
  await transaction.execute(sql`
    select
      set_config('app.tenant_id', ${tenantId}, true),
      set_config('app.user_id', ${userId}, true),
      set_config('app.tenant_membership_verified', '', true),
      set_config('app.invitation_token_hash', '', true)
  `);
}

export async function withUserContext<Result>(
  userId: string,
  operation: (transaction: TenantTransaction) => Promise<Result>,
): Promise<Result> {
  requireUuid(userId, "userId");

  return getDatabase().transaction(async (transaction) => {
    await transaction.execute(sql`
      select
        set_config('app.tenant_id', '', true),
        set_config('app.user_id', ${userId}, true),
        set_config('app.tenant_membership_verified', '', true),
        set_config('app.invitation_token_hash', '', true)
    `);
    return operation(transaction);
  });
}

export async function withTenantContext<Result>(
  userId: string,
  tenantId: string,
  operation: (
    transaction: TenantTransaction,
    membership: TenantMembershipContext,
  ) => Promise<Result>,
): Promise<Result> {
  requireUuid(userId, "userId");
  requireUuid(tenantId, "tenantId");

  return getDatabase().transaction(async (transaction) => {
    await setTenantSession(transaction, tenantId, userId);

    const [membership] = await transaction
      .select({
        role: schema.tenantMemberships.role,
        tenantStatus: schema.tenants.status,
      })
      .from(schema.tenantMemberships)
      .innerJoin(
        schema.tenants,
        eq(schema.tenantMemberships.tenantId, schema.tenants.id),
      )
      .where(
        and(
          eq(schema.tenantMemberships.tenantId, tenantId),
          eq(schema.tenantMemberships.userId, userId),
        ),
      )
      .limit(1);

    if (!membership || membership.tenantStatus !== "active") {
      throw new TenantAccessError();
    }

    await transaction.execute(sql`
      select set_config('app.tenant_membership_verified', 'true', true)
    `);

    return operation(transaction, {
      tenantId,
      userId,
      role: membership.role,
    });
  });
}

export async function createTenantForUser(
  userId: string,
  input: { name: string; slug: string },
): Promise<{ id: string }> {
  requireUuid(userId, "userId");
  const name = input.name.trim();
  const slug = input.slug.trim().toLowerCase();

  if (!name || name.length > 160) {
    throw new TypeError("Tenant name must contain between 1 and 160 characters.");
  }
  if (!/^[a-z0-9]+([a-z0-9-]*[a-z0-9])?$/.test(slug) || slug.length > 80) {
    throw new TypeError("Tenant slug has an invalid format.");
  }

  const tenantId = randomUUID();

  return getDatabase().transaction(async (transaction) => {
    await setTenantSession(transaction, tenantId, userId);
    await transaction.insert(schema.tenants).values({
      id: tenantId,
      name,
      slug,
    });

    const [user] = await transaction
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.id, userId))
      .limit(1);
    if (!user) {
      throw new TenantAccessError();
    }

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

    return { id: tenantId };
  });
}
