ALTER TABLE "external_action_grants" DROP CONSTRAINT "external_action_grants_key_format";--> statement-breakpoint
ALTER TABLE "external_action_grants" ADD COLUMN "agent_profile" text;--> statement-breakpoint
UPDATE "external_action_grants" AS grant_row
SET "agent_profile" = workspace_agent."profile_key"
FROM "workspace_agents" AS workspace_agent
WHERE workspace_agent."tenant_id" = grant_row."tenant_id"
  AND workspace_agent."workspace_id" = grant_row."workspace_id"
  AND workspace_agent."id" = grant_row."workspace_agent_id";--> statement-breakpoint
ALTER TABLE "external_action_grants" ALTER COLUMN "agent_profile" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "external_action_grants" ADD CONSTRAINT "external_action_grants_key_format" CHECK (
      "external_action_grants"."integration" ~ '^[a-z][a-z0-9_-]{0,39}$' and
      "external_action_grants"."service" ~ '^[a-z][a-z0-9_-]{0,39}$' and
      "external_action_grants"."operation" ~ '^[a-z][a-z0-9_-]{0,59}$' and
      "external_action_grants"."agent_profile" ~ '^[a-z][a-z0-9_-]{0,59}$'
    );