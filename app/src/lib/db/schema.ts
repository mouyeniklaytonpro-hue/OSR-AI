import {
  type AnyPgColumn,
  boolean,
  bigint,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { ConsolidationReferences, ConsolidationReport } from "../jarvis-consolidation";

export const platformRole = pgEnum("platform_role", [
  "user",
  "platform_admin",
]);
export const tenantStatus = pgEnum("tenant_status", [
  "active",
  "suspended",
]);
export const tenantRole = pgEnum("tenant_role", [
  "owner",
  "admin",
  "member",
  "billing_admin",
]);
export const invitationStatus = pgEnum("invitation_status", [
  "pending",
  "accepted",
  "revoked",
  "expired",
]);
export const agentRunStatus = pgEnum("agent_run_status", [
  "pending",
  "running",
  "succeeded",
  "failed",
  "cancelled",
]);
export const missionStatus = pgEnum("mission_status", [
  "pending",
  "running",
  "awaiting_approval",
  "succeeded",
  "failed",
  "cancelled",
]);
export const missionLifecycle = pgEnum("mission_lifecycle", [
  "draft",
  "assigned",
  "in_progress",
  "waiting",
  "blocked",
  "in_review",
  "completed",
  "delivered",
  "archived",
]);
export const missionTaskStatus = pgEnum("mission_task_status", [
  "pending",
  "running",
  "succeeded",
  "failed",
  "blocked",
  "cancelled",
]);
export const missionPriority = pgEnum("mission_priority", [
  "normal",
  "high",
  "urgent",
]);
export const deliverableStatus = pgEnum("deliverable_status", [
  "draft",
  "submitted",
  "accepted",
  "rejected",
  "correction_requested",
]);
export const agentPermissionFamily = pgEnum("agent_permission_family", [
  "data",
  "operational",
  "administrative",
]);
export const agentPermission = pgEnum("agent_permission", [
  "read_mission",
  "read_contribution",
  "read_run",
  "read_deliverable",
  "read_version",
  "execute_task",
  "prepare_contribution",
  "request_resume",
  "propose_reassignment",
  "prepare_consolidation",
  "manage_agent_permissions",
  "manage_shares",
  "manage_mission_access",
  "read_authorization_logs",
]);
export const approvalStatus = pgEnum("approval_status", [
  "pending",
  "approved",
  "rejected",
]);
export const subscriptionStatus = pgEnum("subscription_status", [
  "trialing",
  "active",
  "past_due",
  "cancelled",
  "incomplete",
]);
export const googleService = pgEnum("google_service", [
  "gmail",
  "calendar",
  "drive",
  "docs",
  "sheets",
  "slides",
  "meet",
]);
export const googleOperation = pgEnum("google_operation", [
  "list",
  "read",
  "search",
  "create_draft",
  "send",
  "create_event",
  "update_event",
  "create_file",
  "update_file",
  "delete_file",
  "create_meeting",
  "read_metadata",
]);
export const googleConnectionStatus = pgEnum("google_connection_status", [
  "active",
  "reauth_required",
  "revoked",
  "error",
]);
export const externalActionLevel = pgEnum("external_action_level", [
  "read",
  "prepare",
  "write",
  "sensitive",
]);
export const externalActionApprovalStatus = pgEnum("external_action_approval_status", [
  "draft",
  "pending",
  "approved",
  "rejected",
  "expired",
  "revoked",
  "consumed",
]);
export const externalActionExecutionOutcome = pgEnum("external_action_execution_outcome", [
  "not_started",
  "started",
  "succeeded",
  "failed",
  "unknown",
]);

const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: text("email").notNull(),
    name: text("name").notNull().default(""),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    displayName: text("display_name"),
    platformRole: platformRole("platform_role").notNull().default("user"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("users_email_lower_unique").on(sql`lower(${table.email})`),
  ],
);

export const authSessions = pgTable(
  "auth_sessions",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (table) => [index("auth_sessions_user_id_idx").on(table.userId)],
);

export const authAccounts = pgTable(
  "auth_accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      withTimezone: true,
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("auth_accounts_provider_account_unique").on(
      table.providerId,
      table.accountId,
    ),
    index("auth_accounts_user_id_idx").on(table.userId),
  ],
);

export const authVerifications = pgTable(
  "auth_verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("auth_verifications_identifier_idx").on(table.identifier),
  ],
);

export const authRateLimits = pgTable("auth_rate_limits", {
  id: uuid("id").defaultRandom().primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

export const tenants = pgTable(
  "tenants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    status: tenantStatus("status").notNull().default("active"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("tenants_slug_unique").on(sql`lower(${table.slug})`),
    check(
      "tenants_slug_format",
      sql`${table.slug} ~ '^[a-z0-9]+([a-z0-9-]*[a-z0-9])?$'`,
    ),
  ],
);

export const tenantMemberships = pgTable(
  "tenant_memberships",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: tenantRole("role").notNull().default("member"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    primaryKey({ columns: [table.tenantId, table.userId] }),
    index("tenant_memberships_user_id_idx").on(table.userId),
  ],
);

export const tenantInvitations = pgTable(
  "tenant_invitations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: tenantRole("role").notNull().default("member"),
    status: invitationStatus("status").notNull().default("pending"),
    tokenHash: text("token_hash").notNull().unique(),
    invitedByUserId: uuid("invited_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    index("tenant_invitations_tenant_status_idx").on(
      table.tenantId,
      table.status,
    ),
    uniqueIndex("tenant_invitations_pending_email_unique")
      .on(table.tenantId, sql`lower(${table.email})`)
      .where(sql`${table.status} = 'pending'`),
  ],
);

export const tenantSettings = pgTable("tenant_settings", {
  tenantId: uuid("tenant_id")
    .primaryKey()
    .references(() => tenants.id, { onDelete: "cascade" }),
  settings: jsonb("settings").notNull().default({}),
  updatedAt: updatedAt(),
});

export const workspaces = pgTable(
  "workspaces",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    settings: jsonb("settings").notNull().default({}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("workspaces_tenant_slug_unique").on(
      table.tenantId,
      sql`lower(${table.slug})`,
    ),
    unique("workspaces_tenant_id_id_unique").on(table.tenantId, table.id),
    check(
      "workspaces_slug_format",
      sql`${table.slug} ~ '^[a-z0-9]+([a-z0-9-]*[a-z0-9])?$'`,
    ),
  ],
);

export const workspaceAgents = pgTable(
  "workspace_agents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    workspaceId: uuid("workspace_id").notNull(),
    profileKey: text("profile_key").notNull(),
    name: text("name").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    configuration: jsonb("configuration").notNull().default({}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    foreignKey({
      columns: [table.tenantId, table.workspaceId],
      foreignColumns: [workspaces.tenantId, workspaces.id],
      name: "workspace_agents_tenant_workspace_fk",
    }).onDelete("cascade"),
    unique("workspace_agents_tenant_workspace_id_unique").on(
      table.tenantId,
      table.workspaceId,
      table.id,
    ),
    uniqueIndex("workspace_agents_profile_unique").on(
      table.tenantId,
      table.workspaceId,
      table.profileKey,
    ),
    index("workspace_agents_workspace_idx").on(table.tenantId, table.workspaceId),
  ],
);

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    workspaceId: uuid("workspace_id").notNull(),
    title: text("title"),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    foreignKey({
      columns: [table.tenantId, table.workspaceId],
      foreignColumns: [workspaces.tenantId, workspaces.id],
      name: "conversations_tenant_workspace_fk",
    }).onDelete("cascade"),
    unique("conversations_tenant_workspace_id_unique").on(
      table.tenantId,
      table.workspaceId,
      table.id,
    ),
    index("conversations_tenant_workspace_updated_idx").on(
      table.tenantId,
      table.workspaceId,
      table.updatedAt,
    ),
  ],
);

export const missions = pgTable(
  "missions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    workspaceId: uuid("workspace_id").notNull(),
    conversationId: uuid("conversation_id"),
    status: missionStatus("status").notNull().default("pending"),
    lifecycle: missionLifecycle("lifecycle"),
    priority: missionPriority("priority").notNull().default("normal"),
    dueAt: timestamp("due_at", { withTimezone: true }),
    request: text("request").notNull(),
    objective: text("objective"),
    result: jsonb("result"),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    foreignKey({
      columns: [table.tenantId, table.workspaceId],
      foreignColumns: [workspaces.tenantId, workspaces.id],
      name: "missions_tenant_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.conversationId],
      foreignColumns: [
        conversations.tenantId,
        conversations.workspaceId,
        conversations.id,
      ],
      name: "missions_tenant_conversation_fk",
    }),
    unique("missions_tenant_workspace_id_unique").on(
      table.tenantId,
      table.workspaceId,
      table.id,
    ),
    index("missions_tenant_workspace_created_idx").on(
      table.tenantId,
      table.workspaceId,
      table.createdAt,
    ),
  ],
);

export const missionShares = pgTable(
  "mission_shares",
  {
    tenantId: uuid("tenant_id").notNull(),
    workspaceId: uuid("workspace_id").notNull(),
    missionId: uuid("mission_id").notNull(),
    userId: uuid("user_id").notNull(),
    canValidate: boolean("can_validate").notNull().default(false),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.tenantId, table.workspaceId, table.missionId, table.userId] }),
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.missionId],
      foreignColumns: [missions.tenantId, missions.workspaceId, missions.id],
      name: "mission_shares_mission_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.userId],
      foreignColumns: [tenantMemberships.tenantId, tenantMemberships.userId],
      name: "mission_shares_membership_fk",
    }).onDelete("cascade"),
  ],
);

export const missionTasks = pgTable(
  "mission_tasks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    workspaceId: uuid("workspace_id").notNull(),
    missionId: uuid("mission_id").notNull(),
    assignedAgentId: uuid("assigned_agent_id"),
    description: text("description").notNull(),
    status: missionTaskStatus("status").notNull().default("pending"),
    dueAt: timestamp("due_at", { withTimezone: true }),
    blockedReason: text("blocked_reason"),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    unique("mission_tasks_scope_unique").on(table.tenantId, table.workspaceId, table.missionId, table.id),
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.missionId],
      foreignColumns: [missions.tenantId, missions.workspaceId, missions.id],
      name: "mission_tasks_mission_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.assignedAgentId],
      foreignColumns: [workspaceAgents.tenantId, workspaceAgents.workspaceId, workspaceAgents.id],
      name: "mission_tasks_agent_fk",
    }),
  ],
);

export const missionTaskDependencies = pgTable(
  "mission_task_dependencies",
  {
    tenantId: uuid("tenant_id").notNull(),
    workspaceId: uuid("workspace_id").notNull(),
    missionId: uuid("mission_id").notNull(),
    taskId: uuid("task_id").notNull(),
    dependsOnTaskId: uuid("depends_on_task_id").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.tenantId, table.workspaceId, table.missionId, table.taskId, table.dependsOnTaskId] }),
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.missionId, table.taskId],
      foreignColumns: [missionTasks.tenantId, missionTasks.workspaceId, missionTasks.missionId, missionTasks.id],
      name: "mission_dependency_task_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.missionId, table.dependsOnTaskId],
      foreignColumns: [missionTasks.tenantId, missionTasks.workspaceId, missionTasks.missionId, missionTasks.id],
      name: "mission_dependency_prerequisite_fk",
    }).onDelete("cascade"),
    check("mission_dependency_not_self", sql`${table.taskId} <> ${table.dependsOnTaskId}`),
  ],
);

export const missionDeliverables = pgTable(
  "mission_deliverables",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    workspaceId: uuid("workspace_id").notNull(),
    missionId: uuid("mission_id").notNull(),
    taskId: uuid("task_id"),
    title: text("title").notNull(),
    required: boolean("required").notNull().default(true),
    status: deliverableStatus("status").notNull().default("draft"),
    createdAt: createdAt(),
  },
  (table) => [
    unique("mission_deliverables_scope_unique").on(table.tenantId, table.workspaceId, table.missionId, table.id),
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.missionId],
      foreignColumns: [missions.tenantId, missions.workspaceId, missions.id],
      name: "mission_deliverables_mission_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.missionId, table.taskId],
      foreignColumns: [missionTasks.tenantId, missionTasks.workspaceId, missionTasks.missionId, missionTasks.id],
      name: "mission_deliverables_task_fk",
    }),
  ],
);

export const missionDeliverableVersions = pgTable(
  "mission_deliverable_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    workspaceId: uuid("workspace_id").notNull(),
    missionId: uuid("mission_id").notNull(),
    deliverableId: uuid("deliverable_id").notNull(),
    version: integer("version").notNull(),
    content: text("content").notNull(),
    submittedByUserId: uuid("submitted_by_user_id").references(() => users.id),
    submittedByAgentRunId: uuid("submitted_by_agent_run_id").references(
      (): AnyPgColumn => agentRuns.id,
      { onDelete: "cascade" },
    ),
    createdAt: createdAt(),
  },
  (table) => [
    unique("mission_deliverable_version_unique").on(table.tenantId, table.workspaceId, table.deliverableId, table.version),
    unique("mission_version_scope_unique").on(table.tenantId, table.workspaceId, table.missionId, table.id),
    unique("mission_version_agent_scope_unique").on(table.tenantId, table.workspaceId, table.missionId, table.id, table.submittedByAgentRunId),
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.missionId, table.deliverableId],
      foreignColumns: [missionDeliverables.tenantId, missionDeliverables.workspaceId, missionDeliverables.missionId, missionDeliverables.id],
      name: "mission_version_deliverable_fk",
    }).onDelete("cascade"),
    check("mission_version_positive", sql`${table.version} > 0`),
    check(
      "mission_version_single_submitter_check",
      sql`(${table.submittedByUserId} is not null and ${table.submittedByAgentRunId} is null) or (${table.submittedByUserId} is null and ${table.submittedByAgentRunId} is not null)`,
    ),
  ],
);

export const missionEvents = pgTable(
  "mission_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    workspaceId: uuid("workspace_id").notNull(),
    missionId: uuid("mission_id").notNull(),
    actorUserId: uuid("actor_user_id").notNull().references(() => users.id),
    action: text("action").notNull(),
    details: jsonb("details").notNull().default({}),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.missionId],
      foreignColumns: [missions.tenantId, missions.workspaceId, missions.id],
      name: "mission_events_mission_fk",
    }).onDelete("cascade"),
    index("mission_events_scope_idx").on(table.tenantId, table.workspaceId, table.missionId, table.createdAt),
  ],
);

export const agentRuns = pgTable(
  "agent_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    workspaceId: uuid("workspace_id").notNull(),
    missionId: uuid("mission_id").notNull(),
    workspaceAgentId: uuid("workspace_agent_id"),
    requestedByUserId: uuid("requested_by_user_id").references(() => users.id, { onDelete: "restrict" }),
    status: agentRunStatus("status").notNull().default("pending"),
    taskId: uuid("task_id"),
    idempotencyKey: text("idempotency_key"),
    attempt: integer("attempt").notNull().default(1),
    lastError: text("last_error"),
    retryable: boolean("retryable").notNull().default(false),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    model: text("model"),
    input: jsonb("input"),
    output: jsonb("output"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    unique("agent_runs_agent_scope_unique").on(table.tenantId, table.workspaceId, table.missionId, table.id, table.workspaceAgentId),
    unique("agent_runs_external_action_provenance_unique").on(
      table.tenantId,
      table.workspaceId,
      table.missionId,
      table.id,
      table.workspaceAgentId,
      table.requestedByUserId,
    ),
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.missionId],
      foreignColumns: [missions.tenantId, missions.workspaceId, missions.id],
      name: "agent_runs_tenant_mission_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.workspaceAgentId],
      foreignColumns: [
        workspaceAgents.tenantId,
        workspaceAgents.workspaceId,
        workspaceAgents.id,
      ],
      name: "agent_runs_tenant_agent_fk",
    }),
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.missionId, table.taskId],
      foreignColumns: [
        missionTasks.tenantId,
        missionTasks.workspaceId,
        missionTasks.missionId,
        missionTasks.id,
      ],
      name: "agent_runs_tenant_task_fk",
    }).onDelete("cascade"),
    check("agent_runs_attempt_positive", sql`${table.attempt} > 0`),
    uniqueIndex("agent_runs_idempotency_unique")
      .on(table.tenantId, table.workspaceId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} is not null`),
    uniqueIndex("agent_runs_active_task_unique")
      .on(table.tenantId, table.workspaceId, table.missionId, table.taskId)
      .where(sql`${table.taskId} is not null and ${table.status} in ('pending', 'running')`),
    index("agent_runs_tenant_mission_idx").on(
      table.tenantId,
      table.workspaceId,
      table.missionId,
    ),
  ],
);

export const jarvisConsolidations = pgTable(
  "jarvis_consolidations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    workspaceId: uuid("workspace_id").notNull(),
    missionId: uuid("mission_id").notNull(),
    taskId: uuid("task_id").notNull(),
    agentId: uuid("agent_id").notNull(),
    runId: uuid("run_id").notNull(),
    version: integer("version").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    status: text("status").notNull(),
    references: jsonb("references").$type<ConsolidationReferences>().notNull(),
    result: jsonb("result").$type<ConsolidationReport>().notNull(),
    createdByUserId: uuid("created_by_user_id").notNull().references(() => users.id),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.missionId],
      foreignColumns: [missions.tenantId, missions.workspaceId, missions.id],
      name: "jarvis_consolidation_mission_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.missionId, table.taskId],
      foreignColumns: [missionTasks.tenantId, missionTasks.workspaceId, missionTasks.missionId, missionTasks.id],
      name: "jarvis_consolidation_task_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.missionId, table.runId, table.agentId],
      foreignColumns: [agentRuns.tenantId, agentRuns.workspaceId, agentRuns.missionId, agentRuns.id, agentRuns.workspaceAgentId],
      name: "jarvis_consolidation_run_fk",
    }).onDelete("cascade"),
    unique("jarvis_consolidation_version_unique").on(table.tenantId, table.workspaceId, table.missionId, table.version),
    unique("jarvis_consolidation_key_unique").on(table.tenantId, table.workspaceId, table.missionId, table.idempotencyKey),
    unique("jarvis_consolidation_run_unique").on(table.runId),
    check("jarvis_consolidation_version_positive", sql`${table.version} > 0`),
    check("jarvis_consolidation_status_check", sql`${table.status} = 'prepared'`),
  ],
);

export const agentCapabilityGrants = pgTable(
  "agent_capability_grants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    workspaceId: uuid("workspace_id").notNull(),
    missionId: uuid("mission_id").notNull(),
    beneficiaryAgentId: uuid("beneficiary_agent_id").notNull(),
    family: agentPermissionFamily("family").notNull(),
    permission: agentPermission("permission").notNull(),
    grantedByUserId: uuid("granted_by_user_id").notNull().references(() => users.id),
    createdAt: createdAt(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedByUserId: uuid("revoked_by_user_id").references(() => users.id),
  },
  (table) => [
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.missionId],
      foreignColumns: [missions.tenantId, missions.workspaceId, missions.id],
      name: "agent_capability_mission_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.beneficiaryAgentId],
      foreignColumns: [workspaceAgents.tenantId, workspaceAgents.workspaceId, workspaceAgents.id],
      name: "agent_capability_beneficiary_fk",
    }).onDelete("cascade"),
    check("agent_capability_revocation_pair", sql`(${table.revokedAt} is null) = (${table.revokedByUserId} is null)`),
    check("agent_capability_no_agent_administration", sql`${table.family} <> 'administrative'`),
    check("agent_capability_family_matches", sql`
      (${table.family} = 'data' and ${table.permission} in ('read_mission', 'read_contribution', 'read_run', 'read_deliverable', 'read_version')) or
      (${table.family} = 'operational' and ${table.permission} in ('execute_task', 'prepare_contribution', 'request_resume', 'propose_reassignment', 'prepare_consolidation')) or
      (${table.family} = 'administrative' and ${table.permission} in ('manage_agent_permissions', 'manage_shares', 'manage_mission_access', 'read_authorization_logs'))
    `),
    uniqueIndex("agent_capability_active_unique")
      .on(table.tenantId, table.workspaceId, table.missionId, table.beneficiaryAgentId, table.permission)
      .where(sql`${table.revokedAt} is null`),
  ],
);

export const agentContributionGrants = pgTable(
  "agent_contribution_grants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    workspaceId: uuid("workspace_id").notNull(),
    missionId: uuid("mission_id").notNull(),
    beneficiaryAgentId: uuid("beneficiary_agent_id").notNull(),
    producerAgentId: uuid("producer_agent_id").notNull(),
    runId: uuid("run_id").notNull(),
    versionId: uuid("version_id"),
    contentHash: text("content_hash").notNull(),
    grantedByUserId: uuid("granted_by_user_id").notNull().references(() => users.id),
    createdAt: createdAt(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedByUserId: uuid("revoked_by_user_id").references(() => users.id),
  },
  (table) => [
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.beneficiaryAgentId],
      foreignColumns: [workspaceAgents.tenantId, workspaceAgents.workspaceId, workspaceAgents.id],
      name: "agent_contribution_beneficiary_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.missionId, table.runId, table.producerAgentId],
      foreignColumns: [agentRuns.tenantId, agentRuns.workspaceId, agentRuns.missionId, agentRuns.id, agentRuns.workspaceAgentId],
      name: "agent_contribution_run_producer_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.missionId, table.versionId, table.runId],
      foreignColumns: [missionDeliverableVersions.tenantId, missionDeliverableVersions.workspaceId, missionDeliverableVersions.missionId, missionDeliverableVersions.id, missionDeliverableVersions.submittedByAgentRunId],
      name: "agent_contribution_version_run_fk",
    }).onDelete("cascade"),
    check("agent_contribution_revocation_pair", sql`(${table.revokedAt} is null) = (${table.revokedByUserId} is null)`),
    check("agent_contribution_hash_format", sql`${table.contentHash} ~ '^[0-9a-f]{64}$'`),
    uniqueIndex("agent_contribution_active_run_unique")
      .on(table.tenantId, table.workspaceId, table.missionId, table.beneficiaryAgentId, table.runId)
      .where(sql`${table.revokedAt} is null and ${table.versionId} is null`),
    uniqueIndex("agent_contribution_active_version_unique")
      .on(table.tenantId, table.workspaceId, table.missionId, table.beneficiaryAgentId, table.runId, table.versionId)
      .where(sql`${table.revokedAt} is null and ${table.versionId} is not null`),
  ],
);

export const missionVersionShares = pgTable(
  "mission_version_shares",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    workspaceId: uuid("workspace_id").notNull(),
    missionId: uuid("mission_id").notNull(),
    versionId: uuid("version_id").notNull(),
    userId: uuid("user_id").notNull().references(() => users.id),
    contentHash: text("content_hash").notNull(),
    grantedByUserId: uuid("granted_by_user_id").notNull().references(() => users.id),
    createdAt: createdAt(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedByUserId: uuid("revoked_by_user_id").references(() => users.id),
  },
  (table) => [
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.missionId, table.versionId],
      foreignColumns: [missionDeliverableVersions.tenantId, missionDeliverableVersions.workspaceId, missionDeliverableVersions.missionId, missionDeliverableVersions.id],
      name: "mission_version_share_version_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.missionId, table.userId],
      foreignColumns: [missionShares.tenantId, missionShares.workspaceId, missionShares.missionId, missionShares.userId],
      name: "mission_version_share_mission_share_fk",
    }).onDelete("cascade"),
    check("mission_version_share_revocation_pair", sql`(${table.revokedAt} is null) = (${table.revokedByUserId} is null)`),
    check("mission_version_share_hash_format", sql`${table.contentHash} ~ '^[0-9a-f]{64}$'`),
    uniqueIndex("mission_version_share_active_unique")
      .on(table.tenantId, table.workspaceId, table.missionId, table.versionId, table.userId)
      .where(sql`${table.revokedAt} is null`),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    workspaceId: uuid("workspace_id").notNull(),
    conversationId: uuid("conversation_id").notNull(),
    role: text("role").notNull(),
    content: text("content").notNull(),
    metadata: jsonb("metadata").notNull().default({}),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.conversationId],
      foreignColumns: [
        conversations.tenantId,
        conversations.workspaceId,
        conversations.id,
      ],
      name: "messages_tenant_conversation_fk",
    }).onDelete("cascade"),
    index("messages_tenant_conversation_created_idx").on(
      table.tenantId,
      table.conversationId,
      table.createdAt,
    ),
    check(
      "messages_role_valid",
      sql`${table.role} IN ('system', 'user', 'assistant', 'agent')`,
    ),
  ],
);

export const workspaceFiles = pgTable(
  "workspace_files",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    workspaceId: uuid("workspace_id").notNull(),
    uploadedByUserId: uuid("uploaded_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    storageKey: text("storage_key").notNull(),
    fileName: text("file_name").notNull(),
    contentType: text("content_type"),
    sizeBytes: integer("size_bytes"),
    metadata: jsonb("metadata").notNull().default({}),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      columns: [table.tenantId, table.workspaceId],
      foreignColumns: [workspaces.tenantId, workspaces.id],
      name: "workspace_files_tenant_workspace_fk",
    }).onDelete("cascade"),
    uniqueIndex("workspace_files_storage_key_unique").on(table.storageKey),
    index("workspace_files_tenant_workspace_created_idx").on(
      table.tenantId,
      table.workspaceId,
      table.createdAt,
    ),
  ],
);

export const missionApprovals = pgTable(
  "mission_approvals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    workspaceId: uuid("workspace_id").notNull(),
    missionId: uuid("mission_id").notNull(),
    requestedByUserId: uuid("requested_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    decidedByUserId: uuid("decided_by_user_id").references(() => users.id, {
      onDelete: "restrict",
    }),
    status: approvalStatus("status").notNull().default("pending"),
    reason: text("reason").notNull(),
    decisionNote: text("decision_note"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.missionId],
      foreignColumns: [missions.tenantId, missions.workspaceId, missions.id],
      name: "mission_approvals_tenant_mission_fk",
    }).onDelete("cascade"),
    index("mission_approvals_tenant_mission_idx").on(
      table.tenantId,
      table.missionId,
    ),
  ],
);

export const subscriptionPlans = pgTable(
  "subscription_plans",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    key: text("key").notNull().unique(),
    name: text("name").notNull(),
    active: boolean("active").notNull().default(false),
    quotas: jsonb("quotas").notNull().default({}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
);

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    planId: uuid("plan_id").references(() => subscriptionPlans.id, {
      onDelete: "restrict",
    }),
    status: subscriptionStatus("status").notNull().default("incomplete"),
    billingProvider: text("billing_provider"),
    providerCustomerId: text("provider_customer_id"),
    providerSubscriptionId: text("provider_subscription_id"),
    currentPeriodStart: timestamp("current_period_start", {
      withTimezone: true,
    }),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("subscriptions_tenant_status_idx").on(table.tenantId, table.status),
    uniqueIndex("subscriptions_provider_subscription_unique")
      .on(table.billingProvider, table.providerSubscriptionId)
      .where(sql`${table.providerSubscriptionId} IS NOT NULL`),
  ],
);

export const usageRecords = pgTable(
  "usage_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id").notNull(),
    missionId: uuid("mission_id"),
    category: text("category").notNull(),
    quantity: integer("quantity").notNull(),
    unit: text("unit").notNull(),
    provider: text("provider"),
    model: text("model"),
    providerRequestId: text("provider_request_id"),
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    metadata: jsonb("metadata").notNull().default({}),
  },
  (table) => [
    foreignKey({
      columns: [table.tenantId, table.workspaceId],
      foreignColumns: [workspaces.tenantId, workspaces.id],
      name: "usage_records_tenant_workspace_fk",
    }),
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.missionId],
      foreignColumns: [missions.tenantId, missions.workspaceId, missions.id],
      name: "usage_records_tenant_mission_fk",
    }),
    index("usage_records_tenant_recorded_idx").on(
      table.tenantId,
      table.recordedAt,
    ),
  ],
);

export const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    actorUserId: uuid("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    subjectType: text("subject_type").notNull(),
    subjectId: text("subject_id"),
    metadata: jsonb("metadata").notNull().default({}),
    createdAt: createdAt(),
  },
  (table) => [
    index("audit_events_tenant_created_idx").on(
      table.tenantId,
      table.createdAt,
    ),
  ],
);

export const googleOAuthStates = pgTable(
  "google_oauth_states",
  {
    stateHash: text("state_hash").primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    userId: uuid("user_id").notNull(),
    service: googleService("service").notNull(),
    pkceVerifierCiphertext: text("pkce_verifier_ciphertext").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      columns: [table.tenantId, table.userId],
      foreignColumns: [tenantMemberships.tenantId, tenantMemberships.userId],
      name: "google_oauth_states_membership_fk",
    }).onDelete("cascade"),
    index("google_oauth_states_tenant_expiry_idx").on(table.tenantId, table.expiresAt),
  ],
);

export const googleConnections = pgTable(
  "google_connections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    provider: text("provider").notNull().default("google"),
    accountId: text("account_id").notNull(),
    email: text("email").notNull(),
    scopes: jsonb("scopes").$type<string[]>().notNull().default([]),
    status: googleConnectionStatus("status").notNull().default("active"),
    accessTokenCiphertext: text("access_token_ciphertext"),
    refreshTokenCiphertext: text("refresh_token_ciphertext"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    connectedByUserId: uuid("connected_by_user_id").notNull(),
    connectedAt: createdAt(),
    lastVerifiedAt: timestamp("last_verified_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastErrorCode: text("last_error_code"),
    revocationState: text("revocation_state").notNull().default("not_required"),
    revocationTokenCiphertext: text("revocation_token_ciphertext"),
    revocationExpiresAt: timestamp("revocation_expires_at", { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      columns: [table.tenantId],
      foreignColumns: [tenants.id],
      name: "google_connections_tenant_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.connectedByUserId],
      foreignColumns: [tenantMemberships.tenantId, tenantMemberships.userId],
      name: "google_connections_connected_by_membership_fk",
    }).onDelete("restrict"),
    unique("google_connections_tenant_id_unique").on(table.tenantId, table.id),
    uniqueIndex("google_connections_tenant_account_unique")
      .on(table.tenantId, table.provider, table.accountId),
    index("google_connections_tenant_status_idx").on(table.tenantId, table.status),
    check("google_connections_provider_check", sql`${table.provider} = 'google'`),
    check("google_connections_scopes_array_check", sql`jsonb_typeof(${table.scopes}) = 'array'`),
    check("google_connections_revocation_state_check", sql`${table.revocationState} in ('not_required', 'pending', 'confirmed', 'expired')`),
    check("google_connections_revocation_token_check", sql`(${table.revocationState} = 'pending' and ${table.revocationTokenCiphertext} is not null and ${table.revocationExpiresAt} is not null and ${table.status} = 'revoked' and ${table.revokedAt} is not null and ${table.accessTokenCiphertext} is null and ${table.refreshTokenCiphertext} is null) or (${table.revocationState} <> 'pending' and ${table.revocationTokenCiphertext} is null and ${table.revocationExpiresAt} is null)`),
  ],
);

export const googleAgentGrants = pgTable(
  "google_agent_grants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    connectionId: uuid("connection_id").notNull(),
    agentId: text("agent_id").notNull(),
    service: googleService("service").notNull(),
    operation: googleOperation("operation").notNull(),
    grantedByUserId: uuid("granted_by_user_id").notNull(),
    createdAt: createdAt(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedByUserId: uuid("revoked_by_user_id"),
  },
  (table) => [
    foreignKey({
      columns: [table.tenantId, table.connectionId],
      foreignColumns: [googleConnections.tenantId, googleConnections.id],
      name: "google_agent_grants_connection_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.grantedByUserId],
      foreignColumns: [tenantMemberships.tenantId, tenantMemberships.userId],
      name: "google_agent_grants_granted_by_membership_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.revokedByUserId],
      foreignColumns: [users.id],
      name: "google_agent_grants_revoked_by_user_fk",
    }).onDelete("restrict"),
    uniqueIndex("google_agent_grants_active_unique")
      .on(table.tenantId, table.connectionId, table.agentId, table.service, table.operation)
      .where(sql`${table.revokedAt} is null`),
    index("google_agent_grants_agent_service_idx").on(table.tenantId, table.agentId, table.service),
    check("google_agent_grants_revocation_pair_check", sql`(${table.revokedAt} is null) = (${table.revokedByUserId} is null)`),
  ],
);

export const googleIntegrationAudit = pgTable(
  "google_integration_audit",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    connectionId: uuid("connection_id"),
    actorUserId: uuid("actor_user_id"),
    agentId: text("agent_id"),
    service: googleService("service"),
    operation: googleOperation("operation"),
    action: text("action").notNull(),
    outcome: text("outcome").notNull(),
    errorCode: text("error_code"),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      columns: [table.tenantId],
      foreignColumns: [tenants.id],
      name: "google_integration_audit_tenant_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.connectionId],
      foreignColumns: [googleConnections.tenantId, googleConnections.id],
      name: "google_integration_audit_connection_fk",
    }).onDelete("no action"),
    foreignKey({
      columns: [table.actorUserId],
      foreignColumns: [users.id],
      name: "google_integration_audit_actor_user_fk",
    }).onDelete("set null"),
    index("google_integration_audit_tenant_created_idx").on(table.tenantId, table.createdAt),
  ],
);

export const externalActionGrants = pgTable(
  "external_action_grants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    workspaceId: uuid("workspace_id").notNull(),
    workspaceAgentId: uuid("workspace_agent_id").notNull(),
    agentProfile: text("agent_profile").notNull(),
    integration: text("integration").notNull(),
    service: text("service").notNull(),
    operation: text("operation").notNull(),
    level: externalActionLevel("level").notNull(),
    grantedByUserId: uuid("granted_by_user_id").notNull(),
    createdAt: createdAt(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedByUserId: uuid("revoked_by_user_id"),
  },
  (table) => [
    foreignKey({
      columns: [table.tenantId, table.workspaceId, table.workspaceAgentId],
      foreignColumns: [workspaceAgents.tenantId, workspaceAgents.workspaceId, workspaceAgents.id],
      name: "external_action_grants_agent_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tenantId, table.grantedByUserId],
      foreignColumns: [tenantMemberships.tenantId, tenantMemberships.userId],
      name: "external_action_grants_granted_by_membership_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.tenantId, table.revokedByUserId],
      foreignColumns: [tenantMemberships.tenantId, tenantMemberships.userId],
      name: "external_action_grants_revoked_by_membership_fk",
    }).onDelete("restrict"),
    uniqueIndex("external_action_grants_active_unique")
      .on(table.tenantId, table.workspaceId, table.workspaceAgentId, table.integration, table.service, table.operation)
      .where(sql`${table.revokedAt} is null`),
    index("external_action_grants_tenant_agent_idx").on(table.tenantId, table.workspaceId, table.workspaceAgentId),
    check("external_action_grants_key_format", sql`
      ${table.integration} ~ '^[a-z][a-z0-9_-]{0,39}$' and
      ${table.service} ~ '^[a-z][a-z0-9_-]{0,39}$' and
      ${table.operation} ~ '^[a-z][a-z0-9_-]{0,59}$' and
      ${table.agentProfile} ~ '^[a-z][a-z0-9_-]{0,59}$'
    `),
    check("external_action_grants_revocation_pair_check", sql`
      (${table.revokedAt} is null) = (${table.revokedByUserId} is null)
    `),
  ],
);

export const externalActionApprovals = pgTable(
  "external_action_approvals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    workspaceId: uuid("workspace_id").notNull(),
    missionId: uuid("mission_id").notNull(),
    agentRunId: uuid("agent_run_id").notNull(),
    workspaceAgentId: uuid("workspace_agent_id").notNull(),
    requestedByUserId: uuid("requested_by_user_id").notNull(),
    agentProfile: text("agent_profile").notNull(),
    integration: text("integration").notNull(),
    service: text("service").notNull(),
    operation: text("operation").notNull(),
    level: externalActionLevel("level").notNull(),
    parameters: jsonb("parameters").$type<Record<string, unknown>>().notNull(),
    payloadSha256: text("payload_sha256").notNull(),
    status: externalActionApprovalStatus("status").notNull().default("pending"),
    executionOutcome: externalActionExecutionOutcome("execution_outcome").notNull().default("not_started"),
    createdAt: createdAt(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    decidedByUserId: uuid("decided_by_user_id"),
    deciderRole: tenantRole("decider_role"),
    deciderPermissions: jsonb("decider_permissions").$type<string[]>().notNull().default([]),
    decisionAt: timestamp("decision_at", { withTimezone: true }),
    decisionNote: text("decision_note"),
    revokedByUserId: uuid("revoked_by_user_id"),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      columns: [
        table.tenantId,
        table.workspaceId,
        table.missionId,
        table.agentRunId,
        table.workspaceAgentId,
        table.requestedByUserId,
      ],
      foreignColumns: [
        agentRuns.tenantId,
        agentRuns.workspaceId,
        agentRuns.missionId,
        agentRuns.id,
        agentRuns.workspaceAgentId,
        agentRuns.requestedByUserId,
      ],
      name: "external_action_approvals_run_provenance_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.tenantId, table.requestedByUserId],
      foreignColumns: [tenantMemberships.tenantId, tenantMemberships.userId],
      name: "external_action_approvals_requester_membership_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.tenantId, table.decidedByUserId],
      foreignColumns: [tenantMemberships.tenantId, tenantMemberships.userId],
      name: "external_action_approvals_decider_membership_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.tenantId, table.revokedByUserId],
      foreignColumns: [tenantMemberships.tenantId, tenantMemberships.userId],
      name: "external_action_approvals_revoker_membership_fk",
    }).onDelete("restrict"),
    unique("external_action_approvals_tenant_id_unique").on(table.tenantId, table.id),
    uniqueIndex("external_action_approvals_active_operation_unique")
      .on(
        table.tenantId,
        table.workspaceId,
        table.agentRunId,
        table.integration,
        table.service,
        table.operation,
        table.payloadSha256,
      )
      .where(sql`${table.status} in ('draft', 'pending', 'approved', 'consumed')`),
    index("external_action_approvals_tenant_status_expiry_idx").on(table.tenantId, table.status, table.expiresAt),
    index("external_action_approvals_run_idx").on(table.tenantId, table.workspaceId, table.agentRunId),
    check("external_action_approvals_key_format", sql`
      ${table.integration} ~ '^[a-z][a-z0-9_-]{0,39}$' and
      ${table.service} ~ '^[a-z][a-z0-9_-]{0,39}$' and
      ${table.operation} ~ '^[a-z][a-z0-9_-]{0,59}$' and
      ${table.agentProfile} ~ '^[a-z][a-z0-9_-]{0,59}$'
    `),
    check("external_action_approvals_payload_check", sql`
      jsonb_typeof(${table.parameters}) = 'object' and
      ${table.payloadSha256} ~ '^[0-9a-f]{64}$' and
      jsonb_typeof(${table.deciderPermissions}) = 'array'
    `),
    check("external_action_approvals_decision_check", sql`
      (${table.decidedByUserId} is null) = (${table.deciderRole} is null) and
      (${table.decidedByUserId} is null) = (${table.decisionAt} is null)
    `),
    check("external_action_approvals_revocation_check", sql`
      (${table.revokedByUserId} is null) = (${table.revokedAt} is null) and
      (${table.status} = 'revoked') = (${table.revokedAt} is not null)
    `),
    check("external_action_approvals_consumption_check", sql`
      (${table.status} = 'consumed') = (${table.consumedAt} is not null) and
      (${table.status} <> 'consumed' or ${table.executionOutcome} <> 'not_started')
    `),
    check("external_action_approvals_review_level_check", sql`
      ${table.status} in ('draft', 'expired') or ${table.level} = 'sensitive'
    `),
  ],
);

export const externalActionApprovalEvents = pgTable(
  "external_action_approval_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    approvalId: uuid("approval_id"),
    actorKind: text("actor_kind").notNull(),
    actorUserId: uuid("actor_user_id"),
    actorAgentProfile: text("actor_agent_profile"),
    action: text("action").notNull(),
    outcome: text("outcome").notNull(),
    metadata: jsonb("metadata").notNull().default({}),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      columns: [table.tenantId, table.approvalId],
      foreignColumns: [externalActionApprovals.tenantId, externalActionApprovals.id],
      name: "external_action_approval_events_approval_fk",
    }).onDelete("no action"),
    foreignKey({
      columns: [table.tenantId, table.actorUserId],
      foreignColumns: [tenantMemberships.tenantId, tenantMemberships.userId],
      name: "external_action_approval_events_actor_membership_fk",
    }).onDelete("restrict"),
    index("external_action_approval_events_tenant_created_idx").on(table.tenantId, table.createdAt),
    index("external_action_approval_events_approval_idx").on(table.tenantId, table.approvalId),
    check("external_action_approval_events_actor_check", sql`
      ${table.actorKind} in ('human', 'agent', 'system') and
      (${table.actorKind} <> 'human' or ${table.actorUserId} is not null) and
      (${table.actorKind} <> 'agent' or ${table.actorAgentProfile} is not null) and
      ${table.action} ~ '^[a-z][a-z0-9_]{0,79}$' and
      ${table.outcome} ~ '^[a-z][a-z0-9_]{0,79}$' and
      jsonb_typeof(${table.metadata}) = 'object'
    `),
  ],
);
