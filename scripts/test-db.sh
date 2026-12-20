#!/usr/bin/env bash
# Aplica las migraciones sobre un Postgres local con un stub de Supabase y
# ejecuta los tests de RLS/RPC. Requiere un Postgres accesible vía PG* env vars
# (por defecto: localhost, usuario postgres).
set -euo pipefail
cd "$(dirname "$0")/.."
DB="${TF_TEST_DB:-turnofacil_test}"
psql -q -v ON_ERROR_STOP=1 -d postgres -c "drop database if exists $DB" -c "create database $DB"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -c "do \$\$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end \$\$;"
grep -v '^create role' supabase/tests/supabase_stub.sql | psql -q -v ON_ERROR_STOP=1 -d "$DB"
for f in supabase/migrations/*.sql; do psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$f"; done
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f supabase/tests/rls_rpc.test.sql
