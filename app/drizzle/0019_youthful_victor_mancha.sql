ALTER TABLE "external_action_approvals" DROP CONSTRAINT "external_action_approvals_sensitive_only_check";--> statement-breakpoint
CREATE UNIQUE INDEX "external_action_approvals_active_operation_unique" ON "external_action_approvals" USING btree ("tenant_id","workspace_id","agent_run_id","integration","service","operation","payload_sha256") WHERE "external_action_approvals"."status" in ('draft', 'pending', 'approved', 'consumed');--> statement-breakpoint
ALTER TABLE "external_action_approvals" ADD CONSTRAINT "external_action_approvals_review_level_check" CHECK (
      "external_action_approvals"."status" in ('draft', 'expired') or "external_action_approvals"."level" = 'sensitive'
    );