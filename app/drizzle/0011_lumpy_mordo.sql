CREATE TYPE "public"."agent_permission" AS ENUM('read_mission', 'read_contribution', 'read_run', 'read_deliverable', 'read_version', 'execute_task', 'prepare_contribution', 'request_resume', 'propose_reassignment', 'prepare_consolidation', 'manage_agent_permissions', 'manage_shares', 'manage_mission_access', 'read_authorization_logs');--> statement-breakpoint
CREATE TYPE "public"."agent_permission_family" AS ENUM('data', 'operational', 'administrative');--> statement-breakpoint
CREATE TABLE "agent_capability_grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"mission_id" uuid NOT NULL,
	"beneficiary_agent_id" uuid NOT NULL,
	"family" "agent_permission_family" NOT NULL,
	"permission" "agent_permission" NOT NULL,
	"granted_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by_user_id" uuid,
	CONSTRAINT "agent_capability_revocation_pair" CHECK (("agent_capability_grants"."revoked_at" is null) = ("agent_capability_grants"."revoked_by_user_id" is null)),
	CONSTRAINT "agent_capability_family_matches" CHECK (
      ("agent_capability_grants"."family" = 'data' and "agent_capability_grants"."permission" in ('read_mission', 'read_contribution', 'read_run', 'read_deliverable', 'read_version')) or
      ("agent_capability_grants"."family" = 'operational' and "agent_capability_grants"."permission" in ('execute_task', 'prepare_contribution', 'request_resume', 'propose_reassignment', 'prepare_consolidation')) or
      ("agent_capability_grants"."family" = 'administrative' and "agent_capability_grants"."permission" in ('manage_agent_permissions', 'manage_shares', 'manage_mission_access', 'read_authorization_logs'))
    )
);
--> statement-breakpoint
CREATE TABLE "agent_contribution_grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"mission_id" uuid NOT NULL,
	"beneficiary_agent_id" uuid NOT NULL,
	"producer_agent_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"version_id" uuid,
	"content_hash" text NOT NULL,
	"granted_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by_user_id" uuid,
	CONSTRAINT "agent_contribution_revocation_pair" CHECK (("agent_contribution_grants"."revoked_at" is null) = ("agent_contribution_grants"."revoked_by_user_id" is null)),
	CONSTRAINT "agent_contribution_hash_format" CHECK ("agent_contribution_grants"."content_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "mission_version_shares" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"mission_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"content_hash" text NOT NULL,
	"granted_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by_user_id" uuid,
	CONSTRAINT "mission_version_share_revocation_pair" CHECK (("mission_version_shares"."revoked_at" is null) = ("mission_version_shares"."revoked_by_user_id" is null)),
	CONSTRAINT "mission_version_share_hash_format" CHECK ("mission_version_shares"."content_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_agent_scope_unique" UNIQUE("tenant_id","workspace_id","mission_id","id","workspace_agent_id");--> statement-breakpoint
ALTER TABLE "mission_deliverable_versions" ADD CONSTRAINT "mission_version_scope_unique" UNIQUE("tenant_id","workspace_id","mission_id","id");--> statement-breakpoint
ALTER TABLE "mission_deliverable_versions" ADD CONSTRAINT "mission_version_agent_scope_unique" UNIQUE("tenant_id","workspace_id","mission_id","id","submitted_by_agent_run_id");--> statement-breakpoint
ALTER TABLE "agent_capability_grants" ADD CONSTRAINT "agent_capability_grants_granted_by_user_id_users_id_fk" FOREIGN KEY ("granted_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_capability_grants" ADD CONSTRAINT "agent_capability_grants_revoked_by_user_id_users_id_fk" FOREIGN KEY ("revoked_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_capability_grants" ADD CONSTRAINT "agent_capability_mission_fk" FOREIGN KEY ("tenant_id","workspace_id","mission_id") REFERENCES "public"."missions"("tenant_id","workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_capability_grants" ADD CONSTRAINT "agent_capability_beneficiary_fk" FOREIGN KEY ("tenant_id","workspace_id","beneficiary_agent_id") REFERENCES "public"."workspace_agents"("tenant_id","workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_contribution_grants" ADD CONSTRAINT "agent_contribution_grants_granted_by_user_id_users_id_fk" FOREIGN KEY ("granted_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_contribution_grants" ADD CONSTRAINT "agent_contribution_grants_revoked_by_user_id_users_id_fk" FOREIGN KEY ("revoked_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_contribution_grants" ADD CONSTRAINT "agent_contribution_beneficiary_fk" FOREIGN KEY ("tenant_id","workspace_id","beneficiary_agent_id") REFERENCES "public"."workspace_agents"("tenant_id","workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_contribution_grants" ADD CONSTRAINT "agent_contribution_run_producer_fk" FOREIGN KEY ("tenant_id","workspace_id","mission_id","run_id","producer_agent_id") REFERENCES "public"."agent_runs"("tenant_id","workspace_id","mission_id","id","workspace_agent_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_contribution_grants" ADD CONSTRAINT "agent_contribution_version_run_fk" FOREIGN KEY ("tenant_id","workspace_id","mission_id","version_id","run_id") REFERENCES "public"."mission_deliverable_versions"("tenant_id","workspace_id","mission_id","id","submitted_by_agent_run_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_version_shares" ADD CONSTRAINT "mission_version_shares_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_version_shares" ADD CONSTRAINT "mission_version_shares_granted_by_user_id_users_id_fk" FOREIGN KEY ("granted_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_version_shares" ADD CONSTRAINT "mission_version_shares_revoked_by_user_id_users_id_fk" FOREIGN KEY ("revoked_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_version_shares" ADD CONSTRAINT "mission_version_share_version_fk" FOREIGN KEY ("tenant_id","workspace_id","mission_id","version_id") REFERENCES "public"."mission_deliverable_versions"("tenant_id","workspace_id","mission_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_capability_active_unique" ON "agent_capability_grants" USING btree ("tenant_id","workspace_id","mission_id","beneficiary_agent_id","permission") WHERE "agent_capability_grants"."revoked_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_contribution_active_run_unique" ON "agent_contribution_grants" USING btree ("tenant_id","workspace_id","mission_id","beneficiary_agent_id","run_id") WHERE "agent_contribution_grants"."revoked_at" is null and "agent_contribution_grants"."version_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_contribution_active_version_unique" ON "agent_contribution_grants" USING btree ("tenant_id","workspace_id","mission_id","beneficiary_agent_id","run_id","version_id") WHERE "agent_contribution_grants"."revoked_at" is null and "agent_contribution_grants"."version_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "mission_version_share_active_unique" ON "mission_version_shares" USING btree ("tenant_id","workspace_id","mission_id","version_id","user_id") WHERE "mission_version_shares"."revoked_at" is null;--> statement-breakpoint
DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['agent_capability_grants', 'agent_contribution_grants', 'mission_version_shares'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY tenant_context_member_isolation ON public.%I USING (tenant_id = app.current_tenant_id() AND EXISTS (SELECT 1 FROM public.tenant_memberships AS membership WHERE membership.tenant_id = app.current_tenant_id() AND membership.user_id = app.current_user_id())) WITH CHECK (tenant_id = app.current_tenant_id() AND EXISTS (SELECT 1 FROM public.tenant_memberships AS membership WHERE membership.tenant_id = app.current_tenant_id() AND membership.user_id = app.current_user_id()))',
      table_name
    );
  END LOOP;
END
$$;