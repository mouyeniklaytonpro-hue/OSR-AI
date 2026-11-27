CREATE TYPE "public"."mission_task_status" AS ENUM('pending', 'running', 'succeeded', 'failed', 'blocked', 'cancelled');--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "task_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "attempt" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "last_error" text;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "lease_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "mission_tasks" ADD COLUMN "status" "mission_task_status" DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_tenant_task_fk" FOREIGN KEY ("tenant_id","workspace_id","mission_id","task_id") REFERENCES "public"."mission_tasks"("tenant_id","workspace_id","mission_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_runs_idempotency_unique" ON "agent_runs" USING btree ("tenant_id","workspace_id","idempotency_key") WHERE "agent_runs"."idempotency_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_runs_active_task_unique" ON "agent_runs" USING btree ("tenant_id","workspace_id","mission_id","task_id") WHERE "agent_runs"."task_id" is not null and "agent_runs"."status" in ('pending', 'running');--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_attempt_positive" CHECK ("agent_runs"."attempt" > 0);