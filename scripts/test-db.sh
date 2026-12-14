#!/usr/bin/env bash
# Checks the schema and its security rules against a throwaway local Postgres.
# Stubs the Supabase roles, then runs the migration and seed twice (they must be re-runnable).
set -euo pipefail
DB=${DB:-tinsel_test}
P="psql -q --set=client_min_messages=warning -v ON_ERROR_STOP=1 -qX -d $DB"
dropdb --if-exists "$DB"; createdb "$DB"
psql -qX -d "$DB" <<'SQL'
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;
create schema if not exists extensions;
grant usage on schema public, extensions to anon, authenticated, service_role;
grant all on schema public to anon, authenticated; -- Supabase grants this, so RLS has to do the work
SQL
export PGOPTIONS="-c client_min_messages=warning"
for i in 1 2; do for m in supabase/migrations/*.sql; do $P -f "$m"; done; $P -f supabase/seed.sql; done
$P -f scripts/test-db.sql
echo "All database checks passed."
