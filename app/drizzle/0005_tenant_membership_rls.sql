DO $$
DECLARE
  table_name text;
  tenant_tables text[] := ARRAY[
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
  member_check text :=
    'EXISTS (
      SELECT 1
      FROM public.tenant_memberships AS membership
      WHERE membership.tenant_id = app.current_tenant_id()
        AND membership.user_id = app.current_user_id()
    )';
BEGIN
  FOREACH table_name IN ARRAY tenant_tables LOOP
    EXECUTE format(
      'DROP POLICY IF EXISTS tenant_context_isolation ON public.%I',
      table_name
    );
    EXECUTE format(
      'CREATE POLICY tenant_context_member_isolation ON public.%I USING (tenant_id = app.current_tenant_id() AND %s) WITH CHECK (tenant_id = app.current_tenant_id() AND %s)',
      table_name,
      member_check,
      member_check
    );
  END LOOP;
END
$$;--> statement-breakpoint
DROP POLICY IF EXISTS tenant_context_isolation ON public.tenant_memberships;--> statement-breakpoint
CREATE POLICY tenant_membership_context_select ON public.tenant_memberships
  FOR SELECT
  USING (
    tenant_id = app.current_tenant_id()
    AND current_setting('app.tenant_membership_verified', true) = 'true'
  );--> statement-breakpoint
CREATE POLICY tenant_membership_self_insert ON public.tenant_memberships
  FOR INSERT
  WITH CHECK (
    tenant_id = app.current_tenant_id()
    AND user_id = app.current_user_id()
  );--> statement-breakpoint
CREATE POLICY tenant_membership_context_update ON public.tenant_memberships
  FOR UPDATE
  USING (
    tenant_id = app.current_tenant_id()
    AND current_setting('app.tenant_membership_verified', true) = 'true'
  )
  WITH CHECK (
    tenant_id = app.current_tenant_id()
    AND current_setting('app.tenant_membership_verified', true) = 'true'
  );--> statement-breakpoint
CREATE POLICY tenant_membership_context_delete ON public.tenant_memberships
  FOR DELETE
  USING (
    tenant_id = app.current_tenant_id()
    AND current_setting('app.tenant_membership_verified', true) = 'true'
  );--> statement-breakpoint
DROP POLICY IF EXISTS invitation_token_acceptance ON public.tenant_invitations;--> statement-breakpoint
DROP POLICY IF EXISTS tenant_context_isolation ON public.tenants;--> statement-breakpoint
CREATE POLICY tenant_context_member_isolation ON public.tenants
  USING (
    id = app.current_tenant_id()
    AND EXISTS (
      SELECT 1
      FROM public.tenant_memberships AS membership
      WHERE membership.tenant_id = app.current_tenant_id()
        AND membership.user_id = app.current_user_id()
    )
  )
  WITH CHECK (
    id = app.current_tenant_id()
    AND EXISTS (
      SELECT 1
      FROM public.tenant_memberships AS membership
      WHERE membership.tenant_id = app.current_tenant_id()
        AND membership.user_id = app.current_user_id()
    )
  );--> statement-breakpoint
CREATE POLICY tenant_initial_creation ON public.tenants
  FOR INSERT
  WITH CHECK (
    id = app.current_tenant_id()
    AND app.current_user_id() IS NOT NULL
  );--> statement-breakpoint
CREATE POLICY invitation_token_acceptance ON public.tenant_invitations
  FOR SELECT
  USING (
    token_hash = NULLIF(current_setting('app.invitation_token_hash', true), '')
  );
