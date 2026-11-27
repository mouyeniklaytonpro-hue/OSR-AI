ALTER TABLE "agent_runs" ADD COLUMN "retryable" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "mission_tasks" ADD COLUMN "next_attempt_at" timestamp with time zone;