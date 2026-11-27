CREATE TYPE "public"."external_action_approval_status" AS ENUM('draft', 'pending', 'approved', 'rejected', 'expired', 'revoked', 'consumed');--> statement-breakpoint
CREATE TYPE "public"."external_action_execution_outcome" AS ENUM('not_started', 'started', 'succeeded', 'failed', 'unknown');--> statement-breakpoint
CREATE TYPE "public"."external_action_level" AS ENUM('read', 'prepare', 'write', 'sensitive');--> statement-breakpoint
CREATE TABLE "external_action_approval_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"approval_id" uuid,
	"actor_kind" text NOT NULL,
	"actor_user_id" uuid,
	"actor_agent_profile" text,
	"action" text NOT NULL,
	"outcome" text NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "external_action_approval_events_actor_check" CHECK (
      "external_action_approval_events"."actor_kind" in ('human', 'agent', 'system') and
      ("external_action_approval_events"."actor_kind" <> 'human' or "external_action_approval_events"."actor_user_id" is not null) and
      ("external_action_approval_events"."actor_kind" <> 'agent' or "external_action_approval_events"."actor_agent_profile" is not null) and
      "external_action_approval_events"."action" ~ '^[a-z][a-z0-9_]{0,79}$' and
      "external_action_approval_events"."outcome" ~ '^[a-z][a-z0-9_]{0,79}$' and
      jsonb_typeof("external_action_approval_events"."metadata") = 'object'
    )
);
--> statement-breakpoint
CREATE TABLE "external_action_approvals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"mission_id" uuid NOT NULL,
	"agent_run_id" uuid NOT NULL,
	"workspace_agent_id" uuid NOT NULL,
	"requested_by_user_id" uuid NOT NULL,
	"agent_profile" text NOT NULL,
	"integration" text NOT NULL,
	"service" text NOT NULL,
	"operation" text NOT NULL,
	"level" "external_action_level" NOT NULL,
	"parameters" jsonb NOT NULL,
	"payload_sha256" text NOT NULL,
	"status" "external_action_approval_status" DEFAULT 'pending' NOT NULL,
	"execution_outcome" "external_action_execution_outcome" DEFAULT 'not_started' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"decided_by_user_id" uuid,
	"decider_role" "tenant_role",
	"decider_permissions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"decision_at" timestamp with time zone,
	"decision_note" text,
	"revoked_by_user_id" uuid,
	"revoked_at" timestamp with time zone,
	"consumed_at" timestamp with time zone,
	CONSTRAINT "external_action_approvals_tenant_id_unique" UNIQUE("tenant_id","id"),
	CONSTRAINT "external_action_approvals_key_format" CHECK (
      "external_action_approvals"."integration" ~ '^[a-z][a-z0-9_-]{0,39}$' and
      "external_action_approvals"."service" ~ '^[a-z][a-z0-9_-]{0,39}$' and
      "external_action_approvals"."operation" ~ '^[a-z][a-z0-9_-]{0,59}$' and
      "external_action_approvals"."agent_profile" ~ '^[a-z][a-z0-9_-]{0,59}$'
    ),
	CONSTRAINT "external_action_approvals_payload_check" CHECK (
      jsonb_typeof("external_action_approvals"."parameters") = 'object' and
      "external_action_approvals"."payload_sha256" ~ '^[0-9a-f]{64}$' and
      jsonb_typeof("external_action_approvals"."decider_permissions") = 'array'
    ),
	CONSTRAINT "external_action_approvals_decision_check" CHECK (
      ("external_action_approvals"."decided_by_user_id" is null) = ("external_action_approvals"."decider_role" is null) and
      ("external_action_approvals"."decided_by_user_id" is null) = ("external_action_approvals"."decision_at" is null)
    ),
	CONSTRAINT "external_action_approvals_revocation_check" CHECK (
      ("external_action_approvals"."revoked_by_user_id" is null) = ("external_action_approvals"."revoked_at" is null) and
      ("external_action_approvals"."status" = 'revoked') = ("external_action_approvals"."revoked_at" is not null)
    ),
	CONSTRAINT "external_action_approvals_consumption_check" CHECK (
      ("external_action_approvals"."status" = 'consumed') = ("external_action_approvals"."consumed_at" is not null) and
      ("external_action_approvals"."status" <> 'consumed' or "external_action_approvals"."execution_outcome" <> 'not_started')
    ),
	CONSTRAINT "external_action_approvals_sensitive_only_check" CHECK ("external_action_approvals"."level" = 'sensitive')
);
--> statement-breakpoint
CREATE TABLE "external_action_grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"workspace_agent_id" uuid NOT NULL,
	"integration" text NOT NULL,
	"service" text NOT NULL,
	"operation" text NOT NULL,
	"level" "external_action_level" NOT NULL,
	"granted_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by_user_id" uuid,
	CONSTRAINT "external_action_grants_key_format" CHECK (
      "external_action_grants"."integration" ~ '^[a-z][a-z0-9_-]{0,39}$' and
      "external_action_grants"."service" ~ '^[a-z][a-z0-9_-]{0,39}$' and
      "external_action_grants"."operation" ~ '^[a-z][a-z0-9_-]{0,59}$'
    ),
	CONSTRAINT "external_action_grants_revocation_pair_check" CHECK (
      ("external_action_grants"."revoked_at" is null) = ("external_action_grants"."revoked_by_user_id" is null)
    )
);
--> statement-breakpoint
ALTER TABLE "external_action_approval_events" ADD CONSTRAINT "external_action_approval_events_approval_fk" FOREIGN KEY ("tenant_id","approval_id") REFERENCES "public"."external_action_approvals"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_action_approval_events" ADD CONSTRAINT "external_action_approval_events_actor_membership_fk" FOREIGN KEY ("tenant_id","actor_user_id") REFERENCES "public"."tenant_memberships"("tenant_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_external_action_provenance_unique" UNIQUE("tenant_id","workspace_id","mission_id","id","workspace_agent_id","requested_by_user_id");--> statement-breakpoint
ALTER TABLE "external_action_approvals" ADD CONSTRAINT "external_action_approvals_run_provenance_fk" FOREIGN KEY ("tenant_id","workspace_id","mission_id","agent_run_id","workspace_agent_id","requested_by_user_id") REFERENCES "public"."agent_runs"("tenant_id","workspace_id","mission_id","id","workspace_agent_id","requested_by_user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_action_approvals" ADD CONSTRAINT "external_action_approvals_requester_membership_fk" FOREIGN KEY ("tenant_id","requested_by_user_id") REFERENCES "public"."tenant_memberships"("tenant_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_action_approvals" ADD CONSTRAINT "external_action_approvals_decider_membership_fk" FOREIGN KEY ("tenant_id","decided_by_user_id") REFERENCES "public"."tenant_memberships"("tenant_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_action_approvals" ADD CONSTRAINT "external_action_approvals_revoker_membership_fk" FOREIGN KEY ("tenant_id","revoked_by_user_id") REFERENCES "public"."tenant_memberships"("tenant_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_action_grants" ADD CONSTRAINT "external_action_grants_agent_fk" FOREIGN KEY ("tenant_id","workspace_id","workspace_agent_id") REFERENCES "public"."workspace_agents"("tenant_id","workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_action_grants" ADD CONSTRAINT "external_action_grants_granted_by_membership_fk" FOREIGN KEY ("tenant_id","granted_by_user_id") REFERENCES "public"."tenant_memberships"("tenant_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_action_grants" ADD CONSTRAINT "external_action_grants_revoked_by_membership_fk" FOREIGN KEY ("tenant_id","revoked_by_user_id") REFERENCES "public"."tenant_memberships"("tenant_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "external_action_approval_events_tenant_created_idx" ON "external_action_approval_events" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE INDEX "external_action_approval_events_approval_idx" ON "external_action_approval_events" USING btree ("tenant_id","approval_id");--> statement-breakpoint
CREATE INDEX "external_action_approvals_tenant_status_expiry_idx" ON "external_action_approvals" USING btree ("tenant_id","status","expires_at");--> statement-breakpoint
CREATE INDEX "external_action_approvals_run_idx" ON "external_action_approvals" USING btree ("tenant_id","workspace_id","agent_run_id");--> statement-breakpoint
CREATE UNIQUE INDEX "external_action_grants_active_unique" ON "external_action_grants" USING btree ("tenant_id","workspace_id","workspace_agent_id","integration","service","operation") WHERE "external_action_grants"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "external_action_grants_tenant_agent_idx" ON "external_action_grants" USING btree ("tenant_id","workspace_id","workspace_agent_id");--> statement-breakpoint
ALTER TABLE public.external_action_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.external_action_grants FORCE ROW LEVEL SECURITY;
ALTER TABLE public.external_action_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.external_action_approvals FORCE ROW LEVEL SECURITY;
ALTER TABLE public.external_action_approval_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.external_action_approval_events FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY external_action_grants_tenant_read ON public.external_action_grants
  FOR SELECT USING (
    tenant_id = app.current_tenant_id() AND EXISTS (
      SELECT 1 FROM public.tenant_memberships AS membership
      WHERE membership.tenant_id = app.current_tenant_id()
        AND membership.user_id = app.current_user_id()
    )
  );
--> statement-breakpoint
CREATE POLICY external_action_grants_admin_insert ON public.external_action_grants
  FOR INSERT WITH CHECK (
    tenant_id = app.current_tenant_id() AND EXISTS (
      SELECT 1 FROM public.tenant_memberships AS membership
      WHERE membership.tenant_id = app.current_tenant_id()
        AND membership.user_id = app.current_user_id()
        AND membership.role IN ('owner', 'admin')
    )
  );
--> statement-breakpoint
CREATE POLICY external_action_grants_admin_update ON public.external_action_grants
  FOR UPDATE USING (
    tenant_id = app.current_tenant_id() AND EXISTS (
      SELECT 1 FROM public.tenant_memberships AS membership
      WHERE membership.tenant_id = app.current_tenant_id()
        AND membership.user_id = app.current_user_id()
        AND membership.role IN ('owner', 'admin')
    )
  ) WITH CHECK (
    tenant_id = app.current_tenant_id() AND EXISTS (
      SELECT 1 FROM public.tenant_memberships AS membership
      WHERE membership.tenant_id = app.current_tenant_id()
        AND membership.user_id = app.current_user_id()
        AND membership.role IN ('owner', 'admin')
    )
  );
--> statement-breakpoint
CREATE POLICY external_action_approvals_admin_read ON public.external_action_approvals
  FOR SELECT USING (
    tenant_id = app.current_tenant_id() AND EXISTS (
      SELECT 1 FROM public.tenant_memberships AS membership
      WHERE membership.tenant_id = app.current_tenant_id()
        AND membership.user_id = app.current_user_id()
        AND membership.role IN ('owner', 'admin')
    )
  );
--> statement-breakpoint
CREATE POLICY external_action_approvals_requester_read ON public.external_action_approvals
  FOR SELECT USING (
    tenant_id = app.current_tenant_id()
    AND requested_by_user_id = app.current_user_id()
    AND EXISTS (
      SELECT 1 FROM public.tenant_memberships AS membership
      WHERE membership.tenant_id = app.current_tenant_id()
        AND membership.user_id = app.current_user_id()
    )
  );
--> statement-breakpoint
CREATE POLICY external_action_approvals_tenant_insert ON public.external_action_approvals
  FOR INSERT WITH CHECK (
    tenant_id = app.current_tenant_id()
    AND requested_by_user_id = app.current_user_id()
    AND EXISTS (
      SELECT 1 FROM public.tenant_memberships AS membership
      WHERE membership.tenant_id = app.current_tenant_id()
        AND membership.user_id = app.current_user_id()
    )
  );
--> statement-breakpoint
CREATE POLICY external_action_approvals_admin_update ON public.external_action_approvals
  FOR UPDATE USING (
    tenant_id = app.current_tenant_id() AND EXISTS (
      SELECT 1 FROM public.tenant_memberships AS membership
      WHERE membership.tenant_id = app.current_tenant_id()
        AND membership.user_id = app.current_user_id()
        AND membership.role IN ('owner', 'admin')
    )
  ) WITH CHECK (
    tenant_id = app.current_tenant_id() AND EXISTS (
      SELECT 1 FROM public.tenant_memberships AS membership
      WHERE membership.tenant_id = app.current_tenant_id()
        AND membership.user_id = app.current_user_id()
        AND membership.role IN ('owner', 'admin')
    )
  );
--> statement-breakpoint
CREATE POLICY external_action_approvals_consume_requester ON public.external_action_approvals
  FOR UPDATE USING (
    tenant_id = app.current_tenant_id()
    AND requested_by_user_id = app.current_user_id()
    AND status = 'approved'
    AND EXISTS (
      SELECT 1 FROM public.tenant_memberships AS membership
      WHERE membership.tenant_id = app.current_tenant_id()
        AND membership.user_id = app.current_user_id()
    )
  ) WITH CHECK (
    tenant_id = app.current_tenant_id()
    AND requested_by_user_id = app.current_user_id()
    AND status = 'consumed'
    AND execution_outcome = 'started'
  );
--> statement-breakpoint
CREATE POLICY external_action_events_tenant_read ON public.external_action_approval_events
  FOR SELECT USING (
    tenant_id = app.current_tenant_id() AND EXISTS (
      SELECT 1 FROM public.tenant_memberships AS membership
      WHERE membership.tenant_id = app.current_tenant_id()
        AND membership.user_id = app.current_user_id()
        AND membership.role IN ('owner', 'admin')
    )
  );
--> statement-breakpoint
CREATE POLICY external_action_events_tenant_insert ON public.external_action_approval_events
  FOR INSERT WITH CHECK (
    tenant_id = app.current_tenant_id() AND EXISTS (
      SELECT 1 FROM public.tenant_memberships AS membership
      WHERE membership.tenant_id = app.current_tenant_id()
        AND membership.user_id = app.current_user_id()
    )
  );