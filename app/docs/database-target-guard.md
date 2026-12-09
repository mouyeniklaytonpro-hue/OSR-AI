# Database target guard

The target policy currently allows one development application target and one
migration target. Both destructive-test lists remain empty. The known Neon
production identity is explicitly blocked, even if it is added to an allowlist.
Do not add production targets to any allowlist.

Authorization identifies a connection tuple; it does not prove that the
database is physically independent of production or that the role has suitable
privileges. Independently verify the target, table ownership, role attributes,
and inherited privileges before migrations or connected tests. Reserve the
owner role for migrations and use a separate, restricted application role.

## What the guard checks

The guard fingerprints the PostgreSQL host, port, database name, login role,
and transport policy into a non-secret `dbt_<sha256>` target ID. Passwords and
URL query values are never included in the fingerprint or guard output.
Only numeric loopback targets (`127.0.0.1` and `::1`) may use cleartext;
every other target must use a DNS host and explicitly use
`sslmode=verify-full`. Application connections also set postgres.js to
`verify-full` explicitly, overriding environment SSL defaults. SSL overrides
such as `ssl=false` are rejected. A target is accepted only when its exact ID
is listed in the matching usage section of
`scripts/database-target-policy.json`: `development`, `destructiveTest`,
`destructiveTestAdmin`, or `migration`. The elevated E4 test role has a
separate `destructiveTestAdmin` list. The known production identity is denied
even if its ID is accidentally added to an allowlist.

Tests select their database through `TEST_DATABASE_URL`. They never fall back
to `DATABASE_URL` or `DATABASE_MIGRATION_URL`. PostgreSQL integration tests
validate their target before opening a client or executing SQL. Some also set
`DATABASE_URL` to the test target internally; calls through `getDatabase()`
then require that target to be authorized for `development` as well. The
optional `TEST_E4_ADMIN_DATABASE_URL` has its own authorization check. For HTTP
tests, separately verify the database used by the local server: the test
client's guard does not validate the server's environment.

The `dev` and `start` package commands validate `DATABASE_URL` before starting
the application server. An independently verified runtime target must be
explicitly approved.

The `db:generate`, `db:check`, and `db:migrate` package commands pass through a
wrapper that rejects alternate configuration, URL, schema, dialect, and
other CLI options. Only `generate`, `check`, and `migrate` are accepted; the
default Drizzle configuration independently validates its operation and
requires an authorized `DATABASE_MIGRATION_URL` for migration. Schema
generation and checking use a non-routable placeholder URL and do not connect.
An arbitrary direct invocation of a third-party Drizzle executable with a
separately supplied configuration file is outside this repository's wrapper;
do not make migration credentials available to such processes.
`NODE_ENV=development` does not grant authorization.

Compiled tests are emitted to a clean, dedicated `build-tests/` directory by
`scripts/compile-tests.mjs`; placing it directly under the app root preserves
the compiled tests' relative import path to the guard. The previous cache
directory is not reused. Worker artifacts are built to `build-worker/`,
fingerprinted, and the guarded worker launcher refuses to run them if their
sources have changed since compilation. Direct execution of old compiled
worker or Next artifacts can bypass current checks; do not execute them.

## Preparing isolated targets

1. Provision a disposable PostgreSQL test instance independent of Neon
   production. Use a dedicated test database and non-superuser test role with
   `NOBYPASSRLS`; do not copy production data.
2. Separately provision a development database and role. Keep it distinct
   from both the test target and production.
3. Before authorizing either target, independently verify its host, database,
   login role, role attributes, privileges, and network/environment ownership.
   The fingerprint identifies a connection tuple; it does not prove that the
   role is least-privileged or that the database is disposable.
4. Put the test URL in a protected `.env.test` file and the migration URL for
   the isolated database in a protected `.env.local` file. Keep both ignored
   by Git; never place production credentials in a Codespace.
5. From `app/`, obtain only the non-secret target IDs with
   `npm run db:target-id:test` and `npm run db:target-id:migration`. These
   commands do not connect to PostgreSQL. The migration URL's ID includes its
   login role, so test and migration roles on the same database have separate
   IDs.
6. After human review confirms the targets are independent and appropriately
   privileged, add only those exact IDs to
   `scripts/database-target-policy.json` in a reviewed change. Do not add
   production IDs.
7. Run unit tests with `npm run test:guards`. Run PostgreSQL tests only after
   `TEST_DATABASE_URL` has been approved; `npm run test:db` and
   `npm run test:identity:db` fail before compilation or SQL if the variable is
   missing or unauthorized.

The known `neondb_owner` production identity remains blocked. The guard is a
local defense in depth, not a substitute for database privilege separation,
independently verified targets, or deployment controls.
