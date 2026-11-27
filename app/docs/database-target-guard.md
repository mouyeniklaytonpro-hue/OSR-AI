# Database target guard

The current Neon `neondb` endpoint is shared by development and production and
uses the privileged `neondb_owner` role for both application and migration
connections. It is not safe for destructive PostgreSQL tests or migrations.
The checked-in target policy therefore has no allowed targets and explicitly
blocks the known Neon production identity. Do not add a production target to
the allowlist.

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

Tests read only `TEST_DATABASE_URL`. They never fall back to `DATABASE_URL` or
`DATABASE_MIGRATION_URL`. Every PostgreSQL integration test validates its
target during module initialization, before opening a client or executing SQL.
The optional `TEST_E4_ADMIN_DATABASE_URL` receives the same validation before
any test operation.

The `dev` and `start` package commands validate `DATABASE_URL` before starting
the application server. They remain blocked until an independently verified
runtime target is explicitly approved.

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
fingerprinted, and worker entry points refuse to run if their sources have
changed since compilation.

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

Until Neon development and production are separated, all Neon targets remain
unapproved by default, the known `neondb_owner` production identity is blocked,
and production migrations, PostgreSQL tests, worker execution, and real
integrations remain prohibited. The guard is a local defense in depth; it does
not make the current shared production database safe or replace deployment
controls.
