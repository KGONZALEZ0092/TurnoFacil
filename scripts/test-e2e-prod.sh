#!/usr/bin/env bash
# Prueba la app de PRODUCCIÓN en un navegador real: build con VITE_BACKEND=supabase contra
# Postgres local (stub + réplica del esquema real + migración), PostgREST y un Auth mínimo
# (scripts/e2e-prod/fake-supabase.cjs). Recorre: entrada sin sesión, alta del dueño con código,
# entrar como gerente, QR de sala, vincular un móvil, PIN y recarga.
# Requiere: Postgres vía PG*, POSTGREST_BIN y Playwright con Chromium.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${POSTGREST_BIN:?Indica la ruta del binario de PostgREST en POSTGREST_BIN}"
DB="${TF_E2E_DB:-turnofacil_prod_e2e}"
SECRET="turnofacil-e2e-secret-de-al-menos-32-caracteres"
WORK="$(mktemp -d)"
trap 'kill $(jobs -p) 2>/dev/null || true; rm -rf "$WORK"' EXIT

psql -q -v ON_ERROR_STOP=1 -d postgres -c "drop database if exists $DB" -c "create database $DB"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f supabase/tests/supabase_stub.sql -f supabase/tests/real_schema_replica.sql
psql -q -v ON_ERROR_STOP=1 -d "$DB" -1 -f supabase/migrations/20261220120000_turnofacil_sobre_esquema_existente.sql
psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL'
do $$ begin if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator login noinherit; end if; end $$;
grant anon, authenticated, service_role to authenticator;
insert into public.activation_codes (code_hash, issued_to_email) values (encode(extensions.digest('TF-ALTA-0001', 'sha256'), 'hex'), 'dueno@bar-prueba.es');
insert into auth.users (id, is_anonymous) values ('00000000-0000-0000-0000-0000000000a1', false);
SQL

cat > "$WORK/pgrst.conf" <<CONF
db-uri = "postgres://authenticator@/$DB?host=${PGHOST:-/var/run/postgresql}&port=${PGPORT:-5432}"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "$SECRET"
server-port = 54330
CONF
"$POSTGREST_BIN" "$WORK/pgrst.conf" > "$WORK/pgrst.log" 2>&1 &
SECRET="$SECRET" DB="$DB" node scripts/e2e-prod/fake-supabase.cjs > "$WORK/auth.log" 2>&1 &
VITE_BACKEND=supabase VITE_SUPABASE_URL=http://localhost:54331 VITE_SUPABASE_PUBLISHABLE_KEY=clave-publica-de-prueba \
  npx vite build --outDir "$WORK/dist" --emptyOutDir > /dev/null
npx vite preview --outDir "$WORK/dist" --port 4174 --strictPort --bypass-lock > "$WORK/preview.log" 2>&1 &
for _ in $(seq 1 50); do curl -sf -o /dev/null http://127.0.0.1:54331/rest/v1/ && curl -sf -o /dev/null http://localhost:4174/ && break; sleep 0.3; done

OUT_DIR="${OUT_DIR:-$WORK}" node scripts/e2e-prod/browser.cjs
