CREATE TYPE "public"."deliverable_status" AS ENUM('draft', 'submitted', 'accepted', 'rejected', 'correction_requested');--> statement-breakpoint
CREATE TYPE "public"."mission_lifecycle" AS ENUM('draft', 'assigned', 'in_progress', 'waiting', 'blocked', 'in_review', 'completed', 'delivered', 'archived');--> statement-breakpoint
CREATE TYPE "public"."mission_priority" AS ENUM('normal', 'high', 'urgent');--> statement-breakpoint
CREATE TABLE "mission_deliverable_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"mission_id" uuid NOT NULL,
	"deliverable_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"content" text NOT NULL,
	"submitted_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mission_deliverable_version_unique" UNIQUE("tenant_id","workspace_id","deliverable_id","version"),
	CONSTRAINT "mission_version_positive" CHECK ("mission_deliverable_versions"."version" > 0)
);
--> statement-breakpoint
CREATE TABLE "mission_deliverables" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"mission_id" uuid NOT NULL,
	"task_id" uuid,
	"title" text NOT NULL,
	"required" boolean DEFAULT true NOT NULL,
	"status" "deliverable_status" DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mission_deliverables_scope_unique" UNIQUE("tenant_id","workspace_id","mission_id","id")
);
--> statement-breakpoint
CREATE TABLE "mission_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"mission_id" uuid NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"action" text NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mission_shares" (
	"tenant_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"mission_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"can_validate" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mission_shares_tenant_id_workspace_id_mission_id_user_id_pk" PRIMARY KEY("tenant_id","workspace_id","mission_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "mission_task_dependencies" (
	"tenant_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"mission_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"depends_on_task_id" uuid NOT NULL,
	CONSTRAINT "mission_task_dependencies_tenant_id_workspace_id_mission_id_task_id_depends_on_task_id_pk" PRIMARY KEY("tenant_id","workspace_id","mission_id","task_id","depends_on_task_id"),
	CONSTRAINT "mission_dependency_not_self" CHECK ("mission_task_dependencies"."task_id" <> "mission_task_dependencies"."depends_on_task_id")
);
--> statement-breakpoint
CREATE TABLE "mission_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"mission_id" uuid NOT NULL,
	"assigned_agent_id" uuid,
	"description" text NOT NULL,
	"due_at" timestamp with time zone,
	"blocked_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mission_tasks_scope_unique" UNIQUE("tenant_id","workspace_id","mission_id","id")
);
--> statement-breakpoint
ALTER TABLE "missions" ADD COLUMN "lifecycle" "mission_lifecycle";--> statement-breakpoint
ALTER TABLE "missions" ADD COLUMN "priority" "mission_priority" DEFAULT 'normal' NOT NULL;--> statement-breakpoint
ALTER TABLE "missions" ADD COLUMN "due_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "mission_deliverable_versions" ADD CONSTRAINT "mission_deliverable_versions_submitted_by_user_id_users_id_fk" FOREIGN KEY ("submitted_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_deliverable_versions" ADD CONSTRAINT "mission_version_deliverable_fk" FOREIGN KEY ("tenant_id","workspace_id","mission_id","deliverable_id") REFERENCES "public"."mission_deliverables"("tenant_id","workspace_id","mission_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_deliverables" ADD CONSTRAINT "mission_deliverables_mission_fk" FOREIGN KEY ("tenant_id","workspace_id","mission_id") REFERENCES "public"."missions"("tenant_id","workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_deliverables" ADD CONSTRAINT "mission_deliverables_task_fk" FOREIGN KEY ("tenant_id","workspace_id","mission_id","task_id") REFERENCES "public"."mission_tasks"("tenant_id","workspace_id","mission_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_events" ADD CONSTRAINT "mission_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_events" ADD CONSTRAINT "mission_events_mission_fk" FOREIGN KEY ("tenant_id","workspace_id","mission_id") REFERENCES "public"."missions"("tenant_id","workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_shares" ADD CONSTRAINT "mission_shares_mission_fk" FOREIGN KEY ("tenant_id","workspace_id","mission_id") REFERENCES "public"."missions"("tenant_id","workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_shares" ADD CONSTRAINT "mission_shares_membership_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."tenant_memberships"("tenant_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_task_dependencies" ADD CONSTRAINT "mission_dependency_task_fk" FOREIGN KEY ("tenant_id","workspace_id","mission_id","task_id") REFERENCES "public"."mission_tasks"("tenant_id","workspace_id","mission_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_task_dependencies" ADD CONSTRAINT "mission_dependency_prerequisite_fk" FOREIGN KEY ("tenant_id","workspace_id","mission_id","depends_on_task_id") REFERENCES "public"."mission_tasks"("tenant_id","workspace_id","mission_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_tasks" ADD CONSTRAINT "mission_tasks_mission_fk" FOREIGN KEY ("tenant_id","workspace_id","mission_id") REFERENCES "public"."missions"("tenant_id","workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_tasks" ADD CONSTRAINT "mission_tasks_agent_fk" FOREIGN KEY ("tenant_id","workspace_id","assigned_agent_id") REFERENCES "public"."workspace_agents"("tenant_id","workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mission_events_scope_idx" ON "mission_events" USING btree ("tenant_id","workspace_id","mission_id","created_at");--> statement-breakpoint
DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'mission_shares', 'mission_tasks', 'mission_task_dependencies',
    'mission_deliverables', 'mission_deliverable_versions', 'mission_events'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY tenant_context_member_isolation ON public.%I USING (tenant_id = app.current_tenant_id() AND EXISTS (SELECT 1 FROM public.tenant_memberships AS membership WHERE membership.tenant_id = app.current_tenant_id() AND membership.user_id = app.current_user_id())) WITH CHECK (tenant_id = app.current_tenant_id() AND EXISTS (SELECT 1 FROM public.tenant_memberships AS membership WHERE membership.tenant_id = app.current_tenant_id() AND membership.user_id = app.current_user_id()))',
      table_name
    );
  END LOOP;
END
$$;