CREATE TYPE "public"."google_connection_status" AS ENUM('active', 'reauth_required', 'revoked', 'error');--> statement-breakpoint
CREATE TYPE "public"."google_operation" AS ENUM('list', 'read', 'search', 'create_draft', 'send', 'create_event', 'update_event', 'create_file', 'update_file', 'delete_file', 'create_meeting', 'read_metadata');--> statement-breakpoint
CREATE TYPE "public"."google_service" AS ENUM('gmail', 'calendar', 'drive', 'docs', 'sheets', 'slides', 'meet');--> statement-breakpoint
CREATE TABLE "google_agent_grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"agent_id" text NOT NULL,
	"service" "google_service" NOT NULL,
	"operation" "google_operation" NOT NULL,
	"granted_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by_user_id" uuid,
	CONSTRAINT "google_agent_grants_revocation_pair_check" CHECK (("google_agent_grants"."revoked_at" is null) = ("google_agent_grants"."revoked_by_user_id" is null))
);
--> statement-breakpoint
CREATE TABLE "google_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"provider" text DEFAULT 'google' NOT NULL,
	"account_id" text NOT NULL,
	"email" text NOT NULL,
	"scopes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" "google_connection_status" DEFAULT 'active' NOT NULL,
	"access_token_ciphertext" text,
	"refresh_token_ciphertext" text,
	"access_token_expires_at" timestamp with time zone,
	"connected_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_verified_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"last_error_code" text,
	CONSTRAINT "google_connections_tenant_id_unique" UNIQUE("tenant_id","id"),
	CONSTRAINT "google_connections_provider_check" CHECK ("google_connections"."provider" = 'google'),
	CONSTRAINT "google_connections_scopes_array_check" CHECK (jsonb_typeof("google_connections"."scopes") = 'array')
);
--> statement-breakpoint
CREATE TABLE "google_integration_audit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"connection_id" uuid,
	"actor_user_id" uuid,
	"agent_id" text,
	"service" "google_service",
	"operation" "google_operation",
	"action" text NOT NULL,
	"outcome" text NOT NULL,
	"error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "google_oauth_states" (
	"state_hash" text PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"service" "google_service" NOT NULL,
	"pkce_verifier_ciphertext" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "google_agent_grants" ADD CONSTRAINT "google_agent_grants_connection_fk" FOREIGN KEY ("tenant_id","connection_id") REFERENCES "public"."google_connections"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "google_agent_grants" ADD CONSTRAINT "google_agent_grants_granted_by_membership_fk" FOREIGN KEY ("tenant_id","granted_by_user_id") REFERENCES "public"."tenant_memberships"("tenant_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "google_agent_grants" ADD CONSTRAINT "google_agent_grants_revoked_by_user_fk" FOREIGN KEY ("revoked_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "google_connections" ADD CONSTRAINT "google_connections_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "google_connections" ADD CONSTRAINT "google_connections_connected_by_membership_fk" FOREIGN KEY ("tenant_id","connected_by_user_id") REFERENCES "public"."tenant_memberships"("tenant_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "google_integration_audit" ADD CONSTRAINT "google_integration_audit_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "google_integration_audit" ADD CONSTRAINT "google_integration_audit_connection_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."google_connections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "google_integration_audit" ADD CONSTRAINT "google_integration_audit_actor_user_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "google_oauth_states" ADD CONSTRAINT "google_oauth_states_membership_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."tenant_memberships"("tenant_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "google_agent_grants_active_unique" ON "google_agent_grants" USING btree ("tenant_id","connection_id","agent_id","service","operation") WHERE "google_agent_grants"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "google_agent_grants_agent_service_idx" ON "google_agent_grants" USING btree ("tenant_id","agent_id","service");--> statement-breakpoint
CREATE UNIQUE INDEX "google_connections_tenant_account_unique" ON "google_connections" USING btree ("tenant_id","provider","account_id");--> statement-breakpoint
CREATE INDEX "google_connections_tenant_status_idx" ON "google_connections" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "google_integration_audit_tenant_created_idx" ON "google_integration_audit" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE INDEX "google_oauth_states_tenant_expiry_idx" ON "google_oauth_states" USING btree ("tenant_id","expires_at");--> statement-breakpoint
DO $$
DECLARE
  table_name text;
  tenant_tables text[] := ARRAY[
    'google_oauth_states',
    'google_connections',
    'google_agent_grants',
    'google_integration_audit'
  ];
  member_check text :=
    'EXISTS (
      SELECT 1
      FROM public.tenant_memberships AS membership
      WHERE membership.tenant_id = app.current_tenant_id()
        AND membership.user_id = app.current_user_id()
    )';
BEGIN
  FOREACH table_name IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY tenant_context_member_isolation ON public.%I USING (tenant_id = app.current_tenant_id() AND %s) WITH CHECK (tenant_id = app.current_tenant_id() AND %s)',
      table_name,
      member_check,
      member_check
    );
  END LOOP;
END
$$;