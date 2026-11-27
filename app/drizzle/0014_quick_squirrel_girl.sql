CREATE TABLE "jarvis_consolidations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"mission_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"idempotency_key" text NOT NULL,
	"status" text NOT NULL,
	"references" jsonb NOT NULL,
	"result" jsonb NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jarvis_consolidation_version_unique" UNIQUE("tenant_id","workspace_id","mission_id","version"),
	CONSTRAINT "jarvis_consolidation_key_unique" UNIQUE("tenant_id","workspace_id","mission_id","idempotency_key"),
	CONSTRAINT "jarvis_consolidation_run_unique" UNIQUE("run_id"),
	CONSTRAINT "jarvis_consolidation_version_positive" CHECK ("jarvis_consolidations"."version" > 0),
	CONSTRAINT "jarvis_consolidation_status_check" CHECK ("jarvis_consolidations"."status" = 'prepared')
);
--> statement-breakpoint
ALTER TABLE "jarvis_consolidations" ADD CONSTRAINT "jarvis_consolidations_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jarvis_consolidations" ADD CONSTRAINT "jarvis_consolidation_mission_fk" FOREIGN KEY ("tenant_id","workspace_id","mission_id") REFERENCES "public"."missions"("tenant_id","workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jarvis_consolidations" ADD CONSTRAINT "jarvis_consolidation_task_fk" FOREIGN KEY ("tenant_id","workspace_id","mission_id","task_id") REFERENCES "public"."mission_tasks"("tenant_id","workspace_id","mission_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jarvis_consolidations" ADD CONSTRAINT "jarvis_consolidation_run_fk" FOREIGN KEY ("tenant_id","workspace_id","mission_id","run_id","agent_id") REFERENCES "public"."agent_runs"("tenant_id","workspace_id","mission_id","id","workspace_agent_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jarvis_consolidations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "jarvis_consolidations" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_context_member_isolation ON public.jarvis_consolidations
  USING (tenant_id = app.current_tenant_id() AND EXISTS (
    SELECT 1 FROM public.tenant_memberships AS membership
    WHERE membership.tenant_id = app.current_tenant_id() AND membership.user_id = app.current_user_id()
  ))
  WITH CHECK (tenant_id = app.current_tenant_id() AND EXISTS (
    SELECT 1 FROM public.tenant_memberships AS membership
    WHERE membership.tenant_id = app.current_tenant_id() AND membership.user_id = app.current_user_id()
  ));