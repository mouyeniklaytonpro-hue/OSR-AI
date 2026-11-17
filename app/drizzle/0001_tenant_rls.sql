CREATE SCHEMA IF NOT EXISTS app;--> statement-breakpoint
GRANT USAGE ON SCHEMA app TO PUBLIC;--> statement-breakpoint
CREATE FUNCTION app.current_tenant_id() RETURNS uuid LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid
$$;--> statement-breakpoint
CREATE FUNCTION app.current_user_id() RETURNS uuid LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
$$;--> statement-breakpoint
DO $$
DECLARE
  table_name text;
  tenant_tables text[] := ARRAY[
    'tenant_memberships',
    'tenant_invitations',
    'tenant_settings',
    'workspaces',
    'workspace_agents',
    'conversations',
    'messages',
    'missions',
    'agent_runs',
    'workspace_files',
    'mission_approvals',
    'subscriptions',
    'usage_records',
    'audit_events'
  ];
BEGIN
  FOREACH table_name IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY tenant_context_isolation ON public.%I USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())',
      table_name
    );
  END LOOP;
END
$$;--> statement-breakpoint
ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.tenants FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_context_isolation ON public.tenants USING (id = app.current_tenant_id()) WITH CHECK (id = app.current_tenant_id());--> statement-breakpoint
CREATE POLICY visible_member_tenants ON public.tenants FOR SELECT USING (
  EXISTS (
    SELECT 1
    FROM public.tenant_memberships membership
    WHERE membership.tenant_id = tenants.id
      AND membership.user_id = app.current_user_id()
  )
);--> statement-breakpoint
CREATE POLICY own_memberships_read ON public.tenant_memberships FOR SELECT USING (
  user_id = app.current_user_id()
);--> statement-breakpoint
CREATE POLICY invitation_token_acceptance ON public.tenant_invitations FOR SELECT USING (
  token_hash = NULLIF(current_setting('app.invitation_token_hash', true), '')
);--> statement-breakpoint
ALTER TABLE public.users DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.subscription_plans FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY active_plans_read ON public.subscription_plans FOR SELECT USING (active = true);
