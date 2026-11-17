This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## SaaS database foundation

The application uses PostgreSQL with Drizzle ORM. The schema contains global
user identities, tenants, tenant memberships and roles, workspaces, workspace
agent configurations, conversations, messages, missions, agent runs, files,
approvals, tenant settings, subscriptions, plans, usage records, invitations,
and tenant audit events. No users, tenants, plans, agent instances, or company
settings are seeded or hard-coded as tenant data. The five built-in agent
profiles remain reusable application references; workspace-specific settings
belong in the database.

Tenant-owned tables use PostgreSQL row-level security (RLS). Server code must
access tenant data through `withTenantContext(userId, tenantId, callback)`, or
`withActiveTenant` for API requests. The latter derives the user from a verified
Better Auth session and reads the active tenant from an HTTP-only cookie; the
membership is revalidated in PostgreSQL for every operation. A tenant ID sent by
the browser is never used as authorization. Database roles used by the
application must not own the tables or have
`BYPASSRLS`; use a separate migration role. RLS is defense in depth, not a
replacement for server-side authorization. Identity and session tables are
server-only and do not contain tenant data. Do not expose a database connection
or tenant context helper to browser code.

The authentication layer uses Better Auth with PostgreSQL-backed sessions,
email/password sign-in, verified email, password reset and database-backed
rate limits. Tenant owners can create spaces; owners and administrators can
invite collaborators and manage allowed roles. Invitation acceptance requires
an authenticated, verified account with the invited email address.

The Business Brain endpoint now requires an authenticated user and active
tenant, and uses that tenant's saved company profile as context. Conversation
history, missions, billing and file storage still need their application flows
to be connected before being considered operational.

### Database setup

Use separate PostgreSQL databases and credentials for development, automated
tests, and production. Example variable files are committed without real
credentials:

- `.env.development.example`
- `.env.test.example`
- `.env.production.example`

For local development, create an ignored `.env.local` from the development
example and replace the placeholders. `DATABASE_URL` is the restricted runtime
role. `DATABASE_MIGRATION_URL` is a separate migration role and is required by
Drizzle Kit. Configure `APP_BASE_URL` and `BETTER_AUTH_URL` to the same
application origin, `BETTER_AUTH_SECRET` (at least 32 characters), SMTP
credentials and the server-side `OPENAI_API_KEY` as appropriate for each
environment. In Codespaces, when neither URL is configured, the application
derives the exact HTTPS origin for port 3000 from `CODESPACE_NAME` and
`GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN`. If both URLs are configured, their
origins must match; only the configured origin is trusted. Production secrets
must be injected by the
deployment secret manager, not committed to Git or exposed through
`NEXT_PUBLIC_*`. The development and test SMTP examples use a local mail
catcher; configure a real SMTP provider before expecting account verification,
password recovery or invitations to be delivered.

Generate and apply migrations from `app/`:

```bash
npm run db:generate
npm run db:check
npm run db:migrate
```

Migration commands use `DATABASE_MIGRATION_URL` from `.env.local` or the
process environment. Review generated SQL, especially the RLS policies, before applying it to a
shared or production database. Do not use `drizzle-kit push` against
production. The application database role must be granted only the
permissions needed to use the schema and must not bypass RLS.
The authentication rate-limit table includes the UUID `id` required by
Better Auth 1.7.20. Migration `0006_sweet_mysterio` backfills this identifier
for existing rate-limit rows and preserves the uniqueness of their keys.

### Authentication and tenant tests

The ordinary unit suite does not call OpenAI. PostgreSQL isolation tests run
only when `TEST_DATABASE_URL` points to a dedicated test database with all
migrations applied:

```bash
cp .env.test.example .env.test
ENV_FILE=.env.test npm run db:migrate
npm test
npm run test:db
```

Never point `TEST_DATABASE_URL` at development or production data: the test
creates and removes isolated fixture users and tenants. The test verifies
tenant-scoped reads, membership checks and cross-tenant write rejection.

### Business Brain and OpenAI

The Workspace currently sends requests to the server-side Business Brain route.
OpenAI is accessed only on the server through `OPENAI_API_KEY`; never rename it
to a `NEXT_PUBLIC_` variable or include it in client-side code. The Business
Brain requires a verified session and active tenant and reads the tenant's
saved company profile. Integration tests can make real OpenAI calls and may
incur charges; do not run them as part of database-only validation.

To verify a real response from OpenAI, set `OPENAI_API_KEY` in the shell and run:

```bash
npm run test:openai
```

The integration test is skipped when `OPENAI_API_KEY` is not set. It makes real
OpenAI API calls when enabled and may incur API usage charges.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
