This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

### Prévisualisation locale isolée

Pour visualiser l'interface sans PostgreSQL ni intégrations réelles :

```bash
npm run preview:local
```

Lancer la commande depuis `app/`, puis ouvrir le port privé 3000 dans
Codespaces. Le serveur écoute sur `127.0.0.1:3000` ; il ne rend pas le port
public. Arrêter le serveur avec `Ctrl+C` : le lanceur transmet le signal à
Next.js afin que le port soit libéré.

`npm run dev` et `npm run preview:local` utilisent le même port 3000 : ne pas
les lancer simultanément. `npm run dev` nécessite une base de développement
explicitement autorisée par le garde-fou PostgreSQL ; choisir
`preview:local` pour une visualisation sans base. Le bandeau de l'aperçu
indique que les données sont fictives. Les opérations réelles, la conversation,
les intégrations et l'administration sont désactivées ; les requêtes inconnues
et les modifications sont refusées. Ce mode ne teste ni l'authentification,
ni les permissions ou les fonctionnalités métier réelles.

Ce serveur utilise un projet Next distinct limité au développement, sans
routes API de production et sans variables de base ou d'intégration dans son
processus enfant. Il refuse un fichier `.env` dans `preview/` et ne charge
pas Google Fonts. La commande `npm run dev`, les routes réelles et le
garde-fou PostgreSQL restent inchangés.

### Surfaces Liquid Glass

Les tokens `--glass-*` et les variantes partagées sont définis dans
`src/app/globals.css`. Pour une nouvelle surface, utiliser `glass-primary`
(panneau principal), `glass-secondary` (carte), `glass-interactive`
(contrôle), `glass-floating` (surface flottante), `glass-navigation`
(navigation) ou `glass-input` (champ), en conservant les styles d'état et de
disposition propres au composant. Le flou est réservé aux grandes surfaces,
réduit sur mobile et remplacé par un fond opaque si le navigateur ne prend
pas en charge `backdrop-filter`. Les actions principales et leurs états métier
conservent leurs traitements spécifiques.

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
settings are seeded or hard-coded as tenant data. The six built-in agent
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

The Business Brain endpoint requires an authenticated user and active tenant,
and uses that tenant's saved company profile as context. The mission API also
offers an owner-only `plan` action that uses the Business Brain router and
persists the resulting plan and assignments. This action does not execute
agents.
Conversation history, billing and file storage still need their application
flows to be connected before being considered operational.

### Persistent mission API

After applying migration `0007_flippant_lilandra.sql`, `/api/missions` provides
tenant-scoped mission creation, tasks, dependencies, priority and due dates,
explicit user shares, deliverable versions, reviews and mission events.
Its owner-only `plan` action analyzes a director's request, creates a draft
mission and its assigned tasks atomically, and records Jarvis as the central
coordinator. For a multi-agent plan, the final Jarvis task depends on all
specialist contribution tasks, not on another Jarvis task. A Jarvis-only plan
creates one independent Jarvis task instead of an impossible self-consolidation.
This creates a persistent plan; it does not run the assigned agents.
Selecting Jarvis in the Workspace chat invokes this action in the first
workspace returned for the active tenant.
Creation and management are restricted to the tenant owner. A named tenant
member can read a shared mission, and can review deliverables only when the
owner explicitly enables validation for that share and explicitly shares the
specific version with the member. This applies to both human- and
agent-submitted versions. Sharing a mission alone exposes neither version
contents nor deliverable titles or legacy mission results. A submitter cannot
review their own version; a second authorized person is required. Revoking a
mission share also removes its version shares. The mission overview in the
existing control center remains owner-only.

The new lifecycle is separate from the legacy mission status; legacy rows are
not converted automatically. PostgreSQL RLS enforces tenant membership, while
the mission service enforces per-user sharing and validation rights. There is
no independently authenticated agent process; the internal executor derives
the agent from the stored assignment and sends only the task-scoped context.
Planning does not run agents, and no deployment scheduler, alert or external
action is provided. Automatic worker batches are currently rejected before
database access; task execution requires an explicit authenticated owner
request. Mission execution is not an automatic consequence of creating a
plan. The plan action
requires an authenticated tenant owner request; it does not create missions
spontaneously. The owner marks a mission as delivered manually; the API does
not transmit deliverables.

### Interface Classic Premium

L'application utilise une navigation horizontale et une palette claire ivoire
et or. Le menu se replie sur les petits écrans. Les intégrations et la
gouvernance des actions restent accessibles depuis les paramètres et les
espaces de travail. Les illustrations spatiales existantes sont masquées
dans cette présentation ; elles ne représentent pas des métriques réelles.
Le compteur d'espaces dans Analytics concerne uniquement les espaces
accessibles dans la session.
La vue d'ensemble affiche les missions accessibles dans les espaces de la
session : les priorités proviennent des missions ouvertes marquées hautes ou
urgentes et les missions récentes sont triées par date de création. La
performance globale reste indiquée comme indisponible.

Le test de rendu statique isolé `node --test scripts/spatial-ui.test.cjs`
vérifie les sept vues et la progression des tâches sans accès réseau ; il ne
remplace pas un audit visuel et fonctionnel dans un navigateur.

### Missions interface

Unexpected 500 errors from the mission, session, workspace control-center and
Google integration routes return a correlation reference. In Next.js development mode, look up a
new reference from `app/` with `node scripts/mission-diagnostics.mjs <UUID>`.
The structured record contains only the route, operation, timestamp, error
type and PostgreSQL or connection code; it excludes error messages and SQL
parameters. This cannot recover errors that occurred before structured logging
was enabled or entries no longer present in the development log. Production
logging must collect the `OSR_SERVER_ERROR` line from the server log.
Production access logs should redact OAuth callback query strings because
Google returns a short-lived authorization code there.
Better Auth diagnostics are also sanitized, because its default logger can
otherwise print database errors containing session-token query parameters.

The Missions screen lists accessible official-lifecycle missions across the
active company's workspaces. Owners can create drafts, assign tasks and
dependencies, grant the three execution capabilities individually, change
allowed mission states and refresh supervision. Shared missions remain
read-only for other members. The manual `execute_task` API action uses the
existing transactional execution service and accepts only specialists, never
Jarvis. It requires an explicit owner action, permissions and a runnable task.
The screen offers execution only for the conservative ready-task list; tasks
with dependencies require separate contribution grants and are not started
from this screen. A network failure may leave the provider outcome uncertain:
inspect the persisted run and reconcile it before any retry. The screen does
not start a worker. Automatic worker batches are currently rejected before
database access or expired-run recovery, because they do not carry an explicit
human requester for each run. Reconciliation is not implemented in this screen.

The mission detail also shows deliverable status, authorized versions and
version-scoped review history. A human with mission validation rights and
access to the current version can accept it or request correction with a
comment. The owner can submit a corrected human version when the mission is
in progress; the same user cannot review their own submission. Owners can
explicitly grant a collaborator mission validation and share each version
separately. Revoking a share prevents subsequent authorized reads but cannot
recall information already seen. A review is bound to the displayed version
to prevent a stale decision. Comparison displays authorized versions as text,
not an automatic diff. Partial acceptance within a single
deliverable and agent-generated revisions are not supported by this interface.

The PostgreSQL test is skipped unless `TEST_DATABASE_URL` is set. The API
integration test additionally requires `TEST_MISSION_API_URL` and
`TEST_MISSION_API_SECRET` for a running test server configured with the same
database, application URL and authentication secret. Use a dedicated migrated
test database: these tests create and delete their own records.

### Persistent agent execution model

Migration `0008_clear_nebula.sql` additively extends `agent_runs` with an
optional mission-task link, idempotency key, attempt number, last error, and
lease expiry. Existing runs remain intact and unlinked. Migration
`0009_certain_captain_stacy.sql` adds agent-run attribution for text deliverable
versions without removing user attribution. Neither migration is applied
automatically. Mission tasks have
their own pending/running/succeeded/failed/blocked/cancelled state, separate
from both `agent_runs.status` and the nine-state mission lifecycle. Database
constraints enforce task/tenant scope, unique non-null idempotency keys, at
most one pending or running execution per task, and a single source identity
for each deliverable version. Migration `0010_colorful_shocker.sql` adds the
retry classification to `agent_runs` and a persisted next-attempt timestamp to
`mission_tasks`; it is additive and is not applied automatically.

The server-only `executeAssignedAgentTask` service takes a mission, task and
idempotency key; it derives the canonical agent from the persisted assignment
instead of accepting an agent identity from its caller. It reuses the
transactional claim, enabled-agent and dependency checks, and verifies mission
management rights. An owner must explicitly grant `read_mission`,
`execute_task` and `prepare_contribution` to the assigned agent for that
mission before it can run. OpenAI receives the mission objective, assigned
task and only explicitly authorized dependency contributions—never the full
company profile, conversation history or unrelated mission data. A specialist
may receive a dependency from the same agent or Jarvis, not directly from
another specialist. The generic execution path continues to reject dependent
Jarvis tasks; the worker consolidation path is disabled with worker batches.
Each prompt
includes the selected profile's specialized instructions, limitations and
effective permissions. The structured response is validated before its JSON
result and text-only deliverable versions are stored; deliverable versions are
attributed to the agent run, not impersonated as user submissions. The run,
task status and audit event are updated transactionally. OpenAI failures are
persisted as failed runs/tasks; repeated idempotency keys do not call the model
again, and the existing attempt cap and lease recovery remain in force.

This is a callable internal server service, not a public agent-identity
endpoint. Automatic worker scanning and task claims are disabled. The service
has no external tools or file generator, so it only produces reviewable text
and never performs external actions.

### Explicit inter-agent permissions

Migrations `0011_lumpy_mordo.sql`, `0012_goofy_bulldozer.sql` and
`0013_serious_mercury.sql` add mission-scoped capability grants, exact
run/version grants and human version shares with tenant RLS and composite
foreign keys. They are additive and must be reviewed and applied using the
deployment migration procedure, not automatically in production. Existing
tasks receive no implicit grants after migration.

The three permission families are data, operational and administrative.
`read_mission`, `read_contribution` and `read_run` are required for an agent
to read the non-deliverable projection of an authorized run; reading versions
also requires `read_deliverable` and `read_version`. Each run and each version
must additionally have a separate, active grant for that beneficiary. The
producer is taken from the persisted run; the beneficiary of a read is taken
from the persisted task assignment, not a client agent parameter. The read is
limited to runs of declared task dependencies. Human membership, owner mission
rights, agent activation and all grants are rechecked on the server. An
output's embedded deliverables are not returned by the run projection.

### Jarvis contribution preparation

The server-only `getJarvisContributions` service accepts a mission scope and a
persisted coordinator task ID, not a caller-supplied agent identity. It requires
an active tenant membership with owner mission-management access, a pending,
running or failed task assigned to an enabled Jarvis, and explicit mission
capabilities `read_mission`, `read_contribution`, `read_run`,
`read_deliverable`, `read_version` and `prepare_consolidation`. Each successful
dependency requires an active run grant and a separate grant for every latest
deliverable version. Grant fingerprints, dependency scope, producer and
revocation are checked again on every read. No grants are created by the service.

Declared dependencies of the coordinator task are treated as mandatory; the
schema has no optional-dependency flag. Task and producer metadata are exposed
under `read_mission`, but unauthorized run outputs and version contents are
never returned. The latest run and latest version of each deliverable are used:
new runs, changed content, human replacements and new versions do not inherit
old grants. The result distinguishes available, pending, running, blocked, failed,
missing, empty, invalid and unauthorized contributions and includes the
grant IDs, version numbers and validation states for permitted results.
`canConsolidate` is false with no dependencies or any unavailable contribution,
or if a deliverable is draft, rejected or requires correction. Submitted
deliverables are counted as pending validation but do not alone prevent
preparing a consolidation; this is not human approval.

Reads and refusals are audited without result content. Mission locking
serializes the standard mission and grant operations until the transaction
commits; revocation cannot recall data already returned. This internal service
does not itself execute Jarvis, call OpenAI, change mission status or perform
validation. The disabled worker path was its only automatic caller.
No new migration is needed for this service.

### Jarvis consolidation engine

Migration `0014_quick_squirrel_girl.sql` adds the versioned
`jarvis_consolidations` table, tenant RLS, scoped foreign keys and unique
mission/version and idempotency keys. Review and apply it through the normal
deployment migration procedure; it is not applied automatically.

The internal `consolidateJarvisMissionInTransaction` helper requires a
single-use execution capability bound to a persisted Jarvis run and transaction.
Calls without that identity fail before reading contributions or invoking
OpenAI. Its only production caller is the worker dispatch path, which is
currently disabled. If later enabled, it must retain the owner,
assigned-agent, lease, task-grant and exact contribution/version checks above.

No new consolidation report can currently be created: the worker batch is
disabled and standalone calls lack a valid run capability. Existing reports
remain subject to current authorization checks. No call validates, completes
or delivers the mission. Non-owners need both mission access and an explicit
share of a report version. There is no public endpoint.

The mission lock is held from the authorization check through the model call
and persistence. Standard grant revocation therefore waits for an in-flight
call to commit; it cannot recall data already sent to OpenAI. A process or
database failure after transmission but before commit can leave an ambiguous
provider execution: database idempotency does not guarantee exactly-once
provider execution. Audit records contain references and error categories, not
the report or source contents. RLS isolates tenants, while mission-level
authorization remains an application responsibility; any future report read
endpoint must enforce access to its historical sources and revocations.

For owners, `/api/missions` supports `grant_agent_capability`,
`revoke_agent_capability`, `grant_agent_contribution`,
`revoke_agent_contribution`, `grant_complete_agent_contribution`,
`grant_version_share` and `revoke_version_share`. Each uses `workspaceId` and
`missionId`; grant actions take a beneficiary agent ID, permission or run ID
and, for a version grant, the exact `versionId` (`null` means run projection).
Complete contribution grants require the caller's explicit `versionIds` list;
it must match all versions currently attached to that run. Replaying a stale
list after a version is added is refused. Revoke actions take the returned
`grantId`. Human version grants use `userId` and `versionId` and require an
existing mission share. `GET /api/missions?...&view=agent_permissions`
returns the grants and the 100 most recent authorization events to the owner;
older events remain in `audit_events`.

Grants have author and revocation timestamps and are idempotent while active.
A content fingerprint binds a grant to the persisted result or version and its
title; changed content is refused until explicitly reauthorized. A new run or
version is never inherited. The administrative family is catalogued but
database constraints and the service prohibit granting it to agents.
Operational capabilities for resume, reassignment and consolidation are
reserved definitions and do not implement those actions. Authorization,
revocation and allowed/denied reads are audited without result contents.
Failures before an authenticated tenant membership exists cannot be written
to that tenant's RLS-protected audit table.

Manual reads and execution are serialized with relevant revocations. The
execution path revalidates before sending data and holds database locks during
the model request, potentially for the full model timeout; account for this
contention and connection occupancy in deployment. A revocation waits for an
already locked request to finish before committing and cannot recall data
already sent. Later result persistence rechecks current identity and grants.

### Durable agent worker

`npm run worker:build` only compiles the worker. Runtime batch execution is
currently disabled: `runAgentTaskWorkerBatch` fails before opening a database
transaction, recovering expired runs or claiming tasks. Do not schedule or run
`worker:once`, `worker:run` or `worker:supervise` until each automatic attempt
has a durable, explicitly authorized human requester. The configured worker
user is not evidence of such a request. This also keeps Jarvis worker
consolidation disabled. The previous retry, dispatch and batch behavior
described by older documentation is not currently reachable.

The identity test never starts the mission worker or calls an external
provider. It checks role privileges, persisted identities, invalid scopes,
expired/reused capabilities, lock-based revocation serialization and the
worker's early fail-closed guard. Worker-dependent PostgreSQL integration
scenarios are explicitly skipped while the worker is disabled; they must not
be reported as passing.

For human provenance, `missions.created_by_user_id` records the mission
creator. `agent_runs.requested_by_user_id` records the authenticated owner who
requested that specific run; it is never inferred from the creator. The
assigned executor is identified by the persisted task assignment and
`agent_runs.workspace_agent_id`. Human permission grant/revocation records
identify the authorizing owner, while reconciliation decisions record their
authenticated actor in `mission_events.actor_user_id` and the run ID. A
reconciliation decision authorizes only the described recovery step; it does
not grant an agent permission or authorize an external operation. Historical
runs with a null requester remain readable as history but cannot pass the
execution-identity check.

Use a migration role separate from the application role. Neither role should
own RLS-protected tables or have `BYPASSRLS`; tenant session variables are
trusted application configuration, not an authentication boundary for SQL
clients. Restrict direct SQL access.

Automatic worker processing is disabled in code before database access,
expired-run recovery, task selection or model transmission. Do not configure
a scheduler or run `worker:once`, `worker:run` or `worker:supervise` as an
execution service. The worker account is not a human requester. Re-enabling
automatic processing requires a durable, per-attempt human authorization
model and tests; no environment flag or internal-call bypass may substitute.
The Jarvis consolidation helper also requires the one-use capability for the
exact persisted run and fails closed without it.

Human reconciliation and resume routes exist for eligible failed runs and
require an authenticated owner, provider-failure evidence, and a current
`resume_authorized` decision. The actor is recorded with the decision; the new
attempt records its own requester and rechecks permissions. This is not a
generic approval for external actions. Before any recovery, preserve run IDs,
dispatch markers, events and provider evidence. A dispatch marker is
conservative and cannot establish whether a provider received the request;
database idempotency is not exactly-once provider execution. No external
provider or Google integration is enabled by these controls.

Inter-agent source grants control future reads and calls, not existing report
versions already shared with humans. A revoked source grant does not
automatically revoke a human report share; review and revoke affected version
shares separately under the applicable data policy. The specialist dependency
reader expects the specialist output contract, whereas a worker consolidation
run stores report references instead. Consequently, forwarding a worker Jarvis
report as a specialist dependency is not currently supported; do not treat
centralized multi-round collaboration as operational.

Worker-dependent PostgreSQL scenarios for automatic specialist/Jarvis
execution are skipped while worker batches are disabled. The HTTP mission
integration test can exercise a manual specialist execution with a strictly
local mock; it does not demonstrate worker execution or production provider
behavior.

### Operational controls and isolated provider testing

The audit tables are not tamper-proof: the runtime database role can write
them, tenant deletion cascades to events, and pre-authentication denials may
not be recorded in the tenant journal. Mission events contain actor, tenant,
workspace, mission, action, time and contextual details; authorization events
contain actor, tenant, mission, action and decision, with workspace and
resource references in metadata where available. Do not copy result contents,
credentials or complete request payloads to external logs.

Before production, design and independently verify an append-only export to a
separately administered, retention-locked audit store, with authenticated
delivery, monitoring of lag and failures, access controls, retention and
periodic restore/verification. A hash chain without an independently protected
anchor does not prevent rewriting the chain. Export, sequencing and gap
detection must handle transaction rollbacks and concurrent commits; do not
claim immutable or complete audit coverage until these properties are tested.
No external service is configured by this repository.

#### E7 operational design and current limits

`audit-chain.ts` defines a versioned SHA-256 chain over explicit event fields,
ordered context keys, a per-tenant sequence and the preceding hash. Verification
requires the complete chain and an independently trusted sequence/head anchor;
the helper is not connected to the operational audit tables. Altering a record,
breaking a link or truncating a chain is detectable only against a protected
anchor. An attacker controlling both archive and anchor can rewrite history.
`audit-archive.ts` provides separate writer, audited-reader and anchor-store
interfaces and verifies the entire chain against the anchor on restoration.
These are contracts, not deployed storage or an exporter. Adapter implementations
must enforce tenant isolation, separate identities, access logging, unique event
IDs and atomic conditional appends. If the archive append succeeds but anchor
advancement fails, stop and reconcile the unanchored suffix with an authorized
operator; do not blindly retry. Local tests use in-memory simulated adapters,
not independent storage or real privilege enforcement.

Before deploying an archive, use a separately administered account and
retention-locked append-only storage, with tenant-scoped encryption and
authorized readers, separate writer and verifier identities, and independently
stored signed checkpoints. The application role must not delete, overwrite,
change retention or alter checkpoints; archive administrators' break-glass
privileges and any provider ability to bypass retention must be explicitly
documented and independently audited. Proposed baseline: retain audit records
for 365 days, extend under an authorized legal hold, then securely delete after
the hold and retention have expired; keep checkpoint and key-recovery procedures
for the same period. This is a proposed policy, not an implemented setting;
legal, privacy and operational owners must approve or change it before use.
Export must be transactional or reliably
replayable with idempotent event IDs, commit-order sequencing and gap monitoring;
hashing a subset of database events does not establish completeness. Test
concurrent commits, rollback, access denial, restoration and independent anchor
verification before trusting it.

`operational-alerts.server.ts` provides an owner-only, mission-scoped manual
scan and acknowledgment. It persists open, acknowledged, resolved and reopened
states as mission events under the mission lock; identical open or acknowledged
conditions are not re-emitted on every scan. It detects blocked tasks, expired
leases, marked ambiguous calls, repeated failures and selected authorization
denials recorded during the previous 15 minutes. Severity and tenant, workspace,
mission, task and run references are included where available. Owner-only access
to the operational mission journal is provided by `mission-audit.server.ts`.
These services are internal and are not exposed through an API or scheduled.

The alert history is the ordinary mutable mission journal, not an independent
archive. It does not record every observation, delivery, recipient or occurrence
count. Denials not written to the tenant audit table are also invisible.
No notifications are sent by this code.

For explicitly configured workers, `AGENT_WORKER_ID` enables an owner-scoped
heartbeat at startup, every 30 seconds, and at exit. After `worker:build`, a
separate invocation of `npm run worker:supervise` uses `DATABASE_URL`,
`AGENT_WORKER_TENANT_ID`, `AGENT_WORKER_USER_ID` and the same
`AGENT_WORKER_ID`. Optional `WORKER_HEARTBEAT_TIMEOUT_MS` and
`WORKER_BACKLOG_THRESHOLD` default to 120000 and 5. The supervisor detects
stopped or failed workers, missing heartbeats, pending backlog, expired leases,
blocked tasks, repeated failures and unacknowledged mission alerts. It records
deduplicated open/resolved transitions in the tenant audit table. It is
independent of the worker process but not of the operational database; an
external scheduler and monitoring of the supervisor itself are still required.
It sends no notifications. `readWorkerAlertHistory` and
`acknowledgeWorkerAlert` are authenticated owner-only server functions;
acknowledgment is serialized with scans, records the actor, and does not
resolve the condition or trigger corrective action. A resolved condition
opens a new alert if it recurs. There is currently no API or UI for these
functions, so an operator cannot yet use them through the application.
Use unique worker IDs and configure cadence and thresholds: a `stopped` pulse
is normal at the end of a one-shot scheduled job and can cause false alerts.
The history is mutable, has no retention mechanism, and is not an archive.

The authenticated missions API exposes owner-only `run_reconciliation` inspection,
`reconcile_run` decisions and `resume_reconciled_run`. Inspect the blocked run
and check provider records manually. The displayed transmission state is
conservative; unknown or possibly sent does not mean a request was rejected.
Record `confirmed_failure` with `provider_confirmed_failure` or
`provider_confirmed_not_received` and a non-sensitive evidence reference only
after an authorized human verifies it, then record `resume_authorized` and
explicitly request resumption using its decision ID. These are human
attestations, not automatic provider verification. Never store credentials or
provider payloads in evidence. The latest decision, ownership, mission state,
agent permissions, assignment and dependencies are rechecked transactionally.
A new run links the preceding run and decision; repeated requests cannot create
a duplicate. Execution follows the existing guarded provider path. Jarvis
consolidation still requires its explicit activation flag. Active leases are
refused, ambiguous outcomes are never retried automatically, and additional
older unsafe attempts can conservatively prevent a further retry. Decisions are
recorded in ordinary mutable mission events, not an immutable archive, and are
hidden from shared mission readers.

Revoking an agent contribution grant records each dependent report and active
report-version shares requiring human review in the tenant audit journal.
This is a point-in-time warning, not automatic revocation, continuous
monitoring or removal of historical reports. Review access separately; subsequent
shares and copies already read or transmitted are not recalled. The journal
itself remains mutable and subject to tenant deletion.

For each tenant, the operator should monitor task `blocked` status and
`blockedReason`, running runs with an expired `leaseExpiresAt`, unrecovered
dispatch markers, failed runs and `lastError`, scheduled job heartbeats,
nonzero worker exits, pending reviews and authorization denials. The worker's
JSON `processed`, `recovered`, and dependency counters are batch summaries,
not health checks: a zero exit and an empty batch do not establish availability.
Configure thresholds and expected job cadence and establish on-call ownership
and escalation in the deployment platform; escalation is not implemented here. Restrict
access to logs and never emit provider credentials or result bodies.

Backups must include the complete database and migration journal, be encrypted
and access-controlled, and have documented retention and independently tested
restoration. Rehearse restore into a separate isolated database with sanitized
data, verify RLS roles, mission/version/event counts and review behavior, and
record recovery time and data-loss bounds. No backup or automated restore
service is supplied. Roll back application/worker deployment with scheduling
stopped; restore a database only through an approved, rehearsed recovery plan,
as restoring an older snapshot discards subsequent changes. The stop procedure
above is not an instantaneous cancellation of an in-flight provider call.

#### E8 backup and restoration rehearsal

The E8 local rehearsal used PostgreSQL 16 in a disposable container, two
synthetic tenants, and a runtime role without `BYPASSRLS`. Migrations `0000`
through `0014` were applied only to the source test database. A custom-format
`pg_dump` was restored with `pg_restore --exit-on-error` into an empty database.
The migration journal contained 15 entries; source and restored mission, run,
capability, version, audit and migration records matched. The test also checked
task, deliverable and mission-event counts, enabled and forced RLS on the
mission-related tables, cross-tenant read isolation and the existing RLS write
tests on the restored database. Removing the synthetic audit row inside a
rolled-back transaction was detected against its known expected count. Counts
and test fingerprints are not a cryptographic proof of complete backups and
cannot establish that records absent before the snapshot were present.

Before any real backup or restoration, an authorized operator must approve
the source, target, time, retention and recovery objectives. Stop schedulers
and worker launches, isolate the restore target, inventory the database version,
extensions, migration journal, required roles, grants, RLS policies and external
artifacts, and record a protected manifest with snapshot time, counts and
cryptographic digest. Capture a consistent database backup using an approved
backup identity and an encrypted, access-controlled independent destination.
`pg_dump` does not back up cluster roles or provide point-in-time recovery;
separately protect and rehearse role/grant provisioning and, where required,
base backups and WAL archiving. Never put passwords in command arguments or logs.
Verify backup readability and digest against a separately protected manifest.

Restore only to a newly provisioned, explicitly identified isolated database,
with compatible PostgreSQL and extensions, using `pg_restore --exit-on-error`.
Recreate and check non-superuser application roles and grants, then verify the
migration journal, constraints, indexes, policies and `FORCE ROW LEVEL SECURITY`.
Compare the independently recorded manifest and representative mission, task,
run, permission, deliverable, version and audit records; exercise authorized
and cross-tenant denied reads and writes with the actual restricted role.
Independently verify and restore any external archive and anchors as well.
Document missing records, recovery time and potential data loss; reconcile
in-flight provider calls and decision history before any authorized restart.
Do not overwrite a live database or resume workers as part of the rehearsal.
No backup service, role restoration automation, WAL archive, production RPO/RTO
or production restore test is implemented here.

#### E8 deployment audit and gates

Authentication uses Better Auth sessions, email verification, password
requirements, database rate limits, secure production cookies and an origin
check on mission writes. Tenant membership is rechecked in database transactions;
mission and agent access additionally require scoped permissions. Six profiles
remain defined, with Jarvis at autonomy level 3. Planning places specialist
contributions before Jarvis consolidation; agent dependency reads require
explicit grants and the permitted coordination path. Nine lifecycle states,
version review separation, run idempotency and lease/dispatch guards remain in
place. These controls are not a substitute for an independent security review.

The `AGENT_WORKER_JARVIS_CONSOLIDATION` flag does not enable worker execution;
the batch is rejected regardless of that flag. An explicit human
`resume_reconciled_run` may still execute the currently assigned Jarvis task
after the required reconciliation and permission checks. That mission action
does not authorize Google or another external integration. Do not start a
worker. Existing audit histories are mutable,
the independent archive/exporter and external alerting are not deployed, and
database outage can blind the current supervisor. Export completeness,
independent retention and identities, monitoring of the monitor, a human alert
interface, real provider failure semantics, backup restoration and RLS under
the intended production roles all require separate validation. Supply
`DATABASE_URL`, `DATABASE_MIGRATION_URL`, authentication/SMTP credentials and
`OPENAI_API_KEY` through approved secret management, with distinct migration
and RLS-restricted application roles; never log secrets. External services,
provider calls, changes to retention, migrations and worker activation require
explicit human authorization. No production readiness is asserted by E8.

`npm test` uses mocked provider responses. To exercise the API `plan` action,
start only an isolated local test server with
`OSR_TEST_MOCK_OPENAI=true`, `NODE_OPTIONS=--import=./scripts/mock-openai-test.mjs`,
a loopback `APP_BASE_URL` and a dummy `OPENAI_API_KEY`; set
`TEST_MOCK_OPENAI_PLAN=true` for the local API integration test. The preload
rejects production mode and non-loopback application URLs, intercepts provider
requests and permits only synthetic planning and specialist responses. Never use this
preload with real credentials. A separate `npm run test:openai`
uses the synthetic fixture and contacts the real provider only when
`OSR_ALLOW_REAL_OPENAI_TEST=true` and a test key is supplied. Obtain explicit
account, budget and data-transfer approval first; use an isolated test account
and synthetic data, inject the key through a secret manager, and do not print
it. This smoke test covers the Business Brain, not the full mission/worker
workflow or the API `plan` action. A fully isolated end-to-end provider test,
including planning, specialist execution, consolidation and human review,
remains a production prerequisite; no real provider call was made for E6.

### Agent profiles and execution limits

The six reusable application profiles are `marketing-seo` (Alex),
`content-creative` (Lina), `business-strategist` (Marcus),
`sales-analytics` (Elena), `training-executive` (Yanis) and `jarvis`. Each
profile's `systemInstructions` are included in the server-side model request;
the selected lead agent's instructions also constrain the consolidated answer.
The five specialists have a business autonomy target of level 4, while Jarvis
is level 3. These targets do not themselves grant tools or permissions.

These are consultative model profiles, not connected operators. The legacy
Business Brain conversation remains a synchronous, non-persistent flow. The
new mission executor can process one explicitly assigned task with a scoped
context, but provides no external tools, file-generation tools, persistent
agent memory, conversation history or direct specialist-to-specialist
delegation. Marketing, creative, CRM, financial, calendar, email, social,
meeting and learning-management integrations must not be described as
available. The model may prepare recommendations and text drafts, but cannot
publish, send, transact, modify external systems, produce binary deliverables,
or claim an action occurred. Approval requirements in agent results are
signals for human review, not a persisted approval gate that enables actions.

The Business Brain request is tenant-scoped: the active tenant is read from the
authenticated server session, membership is revalidated in PostgreSQL, and its
saved company profile is the only company context supplied to that legacy
conversation flow. Mission execution revalidates the active tenant and mission
rights, then uses only assignment-linked mission and task data. The six
profile definitions are application-wide rather than tenant-customizable;
`workspace_agents` supplies enabled assignment identities, not user-defined
instructions. Explicit agent capabilities authorize only the server-side
operations described above; they do not give the model database or external
tools. A mission share still exposes mission request, objective, task
descriptions, statuses and other mission metadata. There is no field-level
classification or detection of sensitive information copied into those
fields; do not share a mission with a user who must not see them.

Mission Control uses the existing mission list and supervision endpoints for
the current user's accessible workspaces. Its activity, deadlines, submitted
deliverables and alerts reflect only those responses; a failed supervision
request is shown as incomplete rather than as an empty result. Agent workspace
widgets use the same permission-scoped data. Business integrations, including
Gmail, Google Calendar and Google Drive, remain unavailable and cannot be
connected or operated from these widgets. Conversations remain in the current
browser session only and disappear on reload; no durable history is implied.

The Mission Control filters and read-only Kanban use the existing lifecycle:
draft and assigned are shown under "À traiter"; waiting and blocked under
"En attente" (with blocked status retained); in-progress and in-review have
their own columns; completed, delivered and archived appear under "Terminées".
Agent counts are derived from assigned tasks, not agent availability or a
unique mission owner. The activity panel includes accessible mission creation
dates and completed task executions, not a complete audit log. Submitted
deliverables are counted as pending validations; incomplete supervision is
explicitly reported. Local preview data is fictional and read-only.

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
For Google isolation, use an independently provisioned disposable database
with migrations through `0016_real_blue_blade.sql` applied by a separate
migration role. Set `DATABASE_MIGRATION_URL` only to that database for the
migration command and set `TEST_DATABASE_URL` to its non-superuser runtime
role without `BYPASSRLS`. Verify the database and role independently before
running either command; `db:migrate` uses `DATABASE_MIGRATION_URL`, not
`TEST_DATABASE_URL`. The tests do not create or migrate a database. Without
`TEST_DATABASE_URL`, the PostgreSQL tests are skipped, not validated.
The E4 persistence-failure subtest is skipped unless
`TEST_E4_ADMIN_DATABASE_URL` points to the same explicitly disposable
`osr_e4_*` database as `TEST_DATABASE_URL`, using a dedicated `osr_e4_*`
runtime role. It temporarily revokes and restores that role's insert privilege
on deliverable versions. Never enable it against a shared database or role.

#### Dedicated PostgreSQL identity audit

Provision a **new disposable PostgreSQL 16 instance**, locally or in an
isolated test environment, without copying production data. Restrict its
listener and network to the test process and create a fresh database such as
`osr_identity_audit`. Use separate migration and application logins: the
application role must be `NOSUPERUSER NOBYPASSRLS` and must not own the
database tables. After applying the reviewed migrations to this database
only, grant the application role `USAGE` on schemas `public` and `app`,
`SELECT, INSERT, UPDATE, DELETE` on the test tables in `public`, and
`USAGE, SELECT` on test sequences. Provision passwords via a secret manager
or protected local configuration, never shell history, logs, source control
or a browser. Do not use a trust-authenticated server on a shared network.

Set `DATABASE_MIGRATION_URL` and `TEST_DATABASE_URL` through protected
environment configuration to the **same disposable database**, respectively
using the migration and restricted application roles. Independently verify the
database host, name and roles before running anything; never print URLs. From
`app/`, run `npm run db:migrate` only against that disposable database, then:

```bash
npm run test:identity:db
REQUIRE_TEST_DATABASE=1 node --conditions=react-server --import tsx src/lib/db/tenant-isolation.integration.test.ts
```

The identity test never starts the mission worker or calls an external
provider. It checks role privileges, persisted identities, invalid scopes,
expired/reused capabilities and lock-based revocation serialization. The HTTP integration test is available when a dedicated local test API server,
signed session fixtures and the disposable database are configured. Its full
mocked-plan path checks spoofed browser parameters and persisted run identity;
without the local server it is skipped, not passed. The test removes its
fixture rows; destroy the disposable instance after verification and monitor
test failures, including cleanup failures. Real PostgreSQL success is not
implied by local unit tests.

### Business Brain and OpenAI

The Workspace opens with Alex selected and keeps session-only conversation
histories and drafts separately for each agent and for automatic selection.
The six-agent selector and automatic mode use the existing request flow. Its
compact business cards show accessible mission supervision, while external
agenda, email, document and specialist integrations remain explicitly
unconnected. Mission Control remains available for full mission details.

The Workspace currently sends requests to the server-side Business Brain route.
OpenAI is accessed only on the server through `OPENAI_API_KEY`; never rename it
to a `NEXT_PUBLIC_` variable or include it in client-side code. The Business
Brain requires a verified session and active tenant and reads the tenant's
saved company profile. Integration tests can make real OpenAI calls and may
incur charges; do not run them as part of database-only validation.

After explicit approval, provide a test `OPENAI_API_KEY` securely and run:

```bash
OSR_ALLOW_REAL_OPENAI_TEST=true npm run test:openai
```

The integration test is skipped without the explicit opt-in and fails if
opted in without a key. When enabled it makes real OpenAI API calls and may
incur API usage charges.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

### Google Workspace integrations

Migration `0015_google_workspace.sql` adds tenant-scoped Google OAuth state,
connections, per-agent/service/operation grants and an integration audit log.
It enables and forces RLS on all four tables and adds membership-scoped foreign
keys. Generate and review migrations with a dedicated migration role; this
migration has **not** been applied by the application or this development task.
Do not point migration commands at production without the separate deployment
approval and procedure.

Migration `0016_real_blue_blade.sql` replaces the audit connection foreign key
with `(tenant_id, connection_id) -> google_connections(tenant_id, id)` and
adds pending-revocation fields and consistency checks. Connection deletion now
uses `NO ACTION` for audit references. Inspect existing audit rows for
cross-tenant references before applying it: the migration deliberately fails
on inconsistent data. Grants already use a composite tenant/connection foreign
key, and connections and grantors are constrained to tenant memberships.
This migration was generated only; it has not been applied.

**Do not enable a real Google connection yet.** There is no authenticated
server-side agent execution identity in this connector. Agent data access,
including Jarvis, fails closed regardless of browser-supplied `agentId`; an
owner's grant only configures a permission and is not an identity. The
connection test is also disabled to avoid racing local revocation. A future
implementation must bind an authenticated server execution to the active
tenant and permitted agent, enforce the grant for each operation and serialize
use against revocation. Do not add a trusted internal-call bypass.

At server-controlled mission dispatch, a transaction locks the mission, run,
task, agent, memberships and required mission grants. It checks the database
tenant/user context, active tenant, current owner membership of both the
mission creator and executing user, mission lifecycle, assignment, canonical
profile, task and run status, lease, and explicit task permissions. A private
in-memory capability is bound to this transaction and run; it is single-use
and invalid after its callback, on a different transaction or after the lease.
Consumption also checks the PostgreSQL clock. The capability is never sent
to the client. The execution identity and audit record distinguish the stored
mission creator, the run requester and executing user. A creator who is no
longer an owner causes dispatch to fail closed. Jarvis and specialists use the
same checks.

The creator is recorded when the mission is created; it is **not necessarily
the person who later requested a particular execution**. Migration
`0017_familiar_grim_reaper.sql` adds the nullable `requested_by_user_id`
foreign key to `agent_runs`. Human-initiated claims record the authenticated
user; dispatch requires that same user to remain an active tenant owner.
Idempotent replay also requires the same requester. Historical runs remain
null, are not backfilled from the creator and fail the identity check.
Automatic worker claims are disabled until an explicit, durable human request
can be associated with each attempt; the worker's configured account is not
treated as a human requester. This also disables automatic retries and Jarvis
worker consolidation. Run recovery, if a worker is separately started, is not
a new claim. No worker was started for these tests.

Reconciliation decisions are mission events containing the authenticated
owner as `actor_user_id` and the run ID; a resumed attempt records the
requester separately and references the decision. A resume decision does not
grant agent permissions: they are checked again. `mission_approvals` is not a
generic per-operation authorization mechanism and does not establish approval
for an external action. A future sensitive external operation needs its own
operation-bound human approval and revocation checks.

Mission, run, task, agent, membership and active grant locks serialize
dispatch with changes and revocations. A revocation that commits before a
new check prevents that operation; one racing with an already locked operation
waits until its transaction finishes. An in-flight provider call cannot be
cancelled or undone by a later revocation. A preparation transaction may have
committed before revocation, but dispatch rechecks in a separate transaction;
result persistence also rechecks identity and grants before creating
deliverables. Subsequent operations need their own checks. Locks do not cover future external
systems or turn human evidence into verified provider evidence.

Existing RLS assumes trusted server/database configuration;
the capability factory is server-only and must never be exposed to a client as
an endpoint that accepts arbitrary run identifiers. For each future external
operation, create and consume a fresh capability inside the server-owned
execution transaction, and additionally verify the exact integration grant
and connection while coordinating with revocation. Identity alone does not
grant external access. Google remains disabled: the capability is not wired
to Google, and the PostgreSQL concurrency, tenant and revocation tests must
be run on a dedicated test database before considering activation.

Local revocation atomically removes operational tokens and grants, and queues
only the encrypted refresh token (or access token if no refresh token exists).
It does not attempt remote revocation automatically. An owner or administrator
must use **Traiter la révocation** to attempt it; failures remain pending and
are recorded without secrets. The token is cleared on confirmation or when
processing finds its seven-day deadline expired. A manual retry will not use a
token beyond seven days after local revocation, even if its stored expiry is
later. Expiry without confirmation does not mean Google revoked the token.
A locally revoked connection cannot be reactivated by OAuth; a new account
lifecycle needs a separate security design.

The independent `POST /api/internal/google-revocation-purge` task is prepared
but **not scheduled or deployed**. It accepts a Bearer secret only in the
authorization header. Set `GOOGLE_REVOCATION_PURGE_SECRET` to 32 random bytes
encoded as 64 hex characters via a server-side secret manager, and set
`GOOGLE_REVOCATION_PURGE_TENANT_ID` and `GOOGLE_REVOCATION_PURGE_USER_ID` to
one tenant and an active owner or administrator. Never use `NEXT_PUBLIC_` or
send the secret to a browser. The endpoint accepts no tenant or user from the
request; it verifies the configured membership, then atomically clears expired
pending token columns and writes tenant-scoped audit entries. The database
clock checks both the stored deadline and seven days since revocation.
Repeated or concurrent runs are idempotent and do not call Google. Successful
run counts and sanitized failures are logged.

Configure an external scheduler to POST over HTTPS with the secret injected
from a secret manager, independently of the mission worker. This configuration
supports **one tenant per deployment**; all tenants require separately
configured deployment targets or a separately designed, tenant-bound
multi-tenant scheduler. Monitor successful runs and overdue rows, alert on
failures, rotate the secret, and test recovery from outages on a disposable
database. Periodic execution has scheduling delay and failures can extend it:
**deletion by exactly seven days is not guaranteed** without an operational,
monitored infrastructure and an appropriate safety margin. Also, setting a
PostgreSQL column to NULL removes the live value, not necessarily old MVCC
tuples, WAL or backups. Physical media erasure requires a separately verified
database/backup retention or cryptographic-erasure strategy. These gaps block
real Google credentials; no autonomous worker or scheduler is started here.

Local mocked tests can be run with
`node --conditions=react-server --import tsx --test src/lib/google-crypto.test.ts src/lib/google-workspace.test.ts`.
They do not validate PostgreSQL transactions, concurrency, RLS or constraints.
With no `TEST_DATABASE_URL`, the PostgreSQL isolation test, including the
cross-tenant audit foreign-key check, is skipped. Use only a separately
provisioned disposable database, never a shared database.

Configure these server-only variables before enabling OAuth:

* `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from a Google Cloud OAuth
  client.
* `GOOGLE_TOKEN_ENCRYPTION_KEY`: exactly 32 random bytes, encoded as 64 hex
  characters or Base64. Generate a deployment-specific key with a secret
  manager; do not commit it. Changing the key makes existing encrypted tokens
  unreadable.
* `APP_BASE_URL` or `BETTER_AUTH_URL`: the application origin. Register the
  exact redirect URI `<origin>/api/integrations/google/callback` in the
  Google OAuth client.

The flow uses one-use tenant/user-bound state, a matching HTTP-only
SameSite=Lax cookie, PKCE S256 and offline access. Calendar and Gmail are
requested separately with `calendar.events.readonly` and `gmail.readonly`.
After OAuth, the server checks the Google identity and makes one bounded,
read-only call to the requested service before recording the connection.
Access and refresh tokens are encrypted with AES-256-GCM and are never
returned to the browser. Owners and administrators can revoke a connection and
configure a grant for each read operation; these grants do not currently
enable agent access, which still fails closed. Local revocation
blocks the connection and the UI reports pending remote revocation.

Calendar event summaries and Gmail message metadata are currently unavailable
in agent widgets even with explicit `list`/`read` grants. Email bodies,
sending, drafts and calendar writes are not implemented. Drive, Docs, Sheets,
Slides and Meet are listed as planned and cannot be granted or used.

## Centralized external-action governance

The Integrations view now includes one governance surface shared by the six
workspace agents. `external_action_grants` records explicit tenant/workspace/
agent/integration/service/operation permissions. The operation catalog assigns
the level server-side; the client cannot choose a stronger level. No grant is
created by default. Only tenant owners and administrators can change grants or
approve requests. Each grant also snapshots the agent profile it authorizes.
If the workspace agent's profile changes, the old grant no longer matches and
must be revoked before a permission can be granted to the new profile.

The four levels are distinct:

| Action | Required authorization boundary | Current status |
|---|---|---|
| Read/list/search | Exact read grant plus provider scope; never implies write | Governance model exists; no agent data read is enabled |
| Prepare | Exact preparation grant; parameters are stored as a `draft`, with no provider call | Persistence only; no Gmail draft or external document is created |
| Write | Exact create/update grant; separate from read and preparation | Permission can be recorded; provider execution is disabled |
| Sensitive | Exact grant and one-use human approval for the exact operation and payload | Pending/approved/rejected/expired/revoked/consumed lifecycle exists; no provider execution |

`external_action_approvals` binds each proposal to its tenant, persisted human
requester, exact workspace agent/profile, mission/run, integration/service/
operation, JSON parameters, SHA-256 fingerprint and a 15-minute expiry.
Preparation and write proposals remain drafts; sensitive proposals alone enter
the approval queue. Owners/admins' role and `approve_external_actions`
permission are snapshotted at decision time. Agents cannot reach the human
decision route. The route rejects client-supplied tenant, actor, agent, role,
permission or status fields.

Approval, rejection, expiry, revocation and single-use consumption are
transactional and recorded in `external_action_approval_events`. The audit
table has tenant RLS and no application-context update/delete policies.
Concurrent identical proposals in one run resolve to one active record;
approval decisions lock the row; consumption locks both approval and current
operation grant. A grant revoked before consumption blocks the action. Once an
authorization has been consumed and an external call begins, later revocation
cannot cancel or undo that already-started call. No external operation or
result-reconciliation provider currently calls this boundary, so an
`approved` record is **not evidence of an executed action**.

The payload is currently stored as tenant-RLS-protected JSONB so an authorized
human can inspect the exact operation. It is not application-encrypted at
rest; do not include credentials or reusable secrets in operation parameters.
Before real payloads are used, assess database encryption, backup retention
and data-minimization requirements. Audit metadata omits the payload itself.

Migration `0018_certain_sentinels.sql` creates the tenant-scoped grant,
approval and append-only event tables, their run/requester/agent foreign keys
and RLS policies. `0019_youthful_victor_mancha.sql` adds the idempotency index
for active identical operations and permits non-sensitive preparation/write
drafts. Migration `0020_bind_action_grant_to_agent_profile.sql` backfills
existing grants from their linked workspace-agent profiles and stores that
profile on each grant to prevent later profile changes from transferring
permissions. These migrations must be applied only to a disposable test
database until separately reviewed; they have not been applied to a shared or
production database as part of this work.

The catalog currently describes Google operation names only. These policy
records do not connect an integration, expand OAuth scopes or make a provider
available. Google remains disabled for agent operations; drafts stay local,
and email sending, file modification, deletion and all other external side
effects remain unimplemented.

A mission resume approval is not an approval to send, modify or delete
external data. Any future provider must revalidate the exact grant and
approval immediately before dispatch, serialize that check with permission
revocation, use a one-use authorization, and persist the actual provider
outcome (`succeeded`, `failed` or `unknown`) without claiming an uncertain
operation was rolled back.
The Gmail read scope is restricted and may require Google's app verification,
security assessment and additional review before public distribution. A real
Google Cloud client and user consent are required to verify a live connection;
the application does not simulate one.

#### Database target safety

PostgreSQL tests and Drizzle commands that access a database require an exact
target fingerprint in the reviewed allowlist. The shared Neon production
identity remains blocked. See [the database target guard guide](./docs/database-target-guard.md)
before provisioning or authorizing an isolated development or test database.
