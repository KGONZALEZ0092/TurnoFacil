#!/usr/bin/env bash
# Prueba SupabaseRepository de punta a punta contra PostgREST + Postgres local:
# stub de Supabase + réplica del esquema real + migración, y la API REST delante.
# Requiere: Postgres accesible vía PG* y el binario de PostgREST (POSTGREST_BIN,
# https://github.com/PostgREST/postgrest/releases).
set -euo pipefail
cd "$(dirname "$0")/.."
: "${POSTGREST_BIN:?Indica la ruta del binario de PostgREST en POSTGREST_BIN}"
DB="${TF_E2E_DB:-turnofacil_e2e}"
SECRET="turnofacil-e2e-secret-de-al-menos-32-caracteres"
WORK="$(mktemp -d)"
trap 'kill $(jobs -p) 2>/dev/null || true; rm -rf "$WORK"' EXIT

psql -q -v ON_ERROR_STOP=1 -d postgres -c "drop database if exists $DB" -c "create database $DB"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f supabase/tests/supabase_stub.sql -f supabase/tests/real_schema_replica.sql
psql -q -v ON_ERROR_STOP=1 -d "$DB" -1 -f supabase/migrations/20261220120000_turnofacil_sobre_esquema_existente.sql
psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL'
do $$ begin if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator login noinherit; end if; end $$;
grant anon, authenticated, service_role to authenticator;
insert into public.activation_codes (code_hash) values (encode(extensions.digest('TF-E2E0-0001', 'sha256'), 'hex'));
insert into auth.users (id, is_anonymous) values
  ('00000000-0000-0000-0000-0000000000a1', false), ('00000000-0000-0000-0000-0000000000d1', true);
SQL

cat > "$WORK/pgrst.conf" <<CONF
db-uri = "postgres://authenticator@/$DB?host=${PGHOST:-/var/run/postgresql}&port=${PGPORT:-5432}"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "$SECRET"
server-port = 54330
CONF
"$POSTGREST_BIN" "$WORK/pgrst.conf" > "$WORK/pgrst.log" 2>&1 &
# supabase-js llama a /rest/v1/…: un proxy mínimo quita el prefijo.
node -e '
const http = require("http");
http.createServer((req, res) => {
  const p = http.request({ host: "127.0.0.1", port: 54330, path: req.url.replace(/^\/rest\/v1/, "") || "/", method: req.method, headers: req.headers },
    (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  p.on("error", (e) => { res.writeHead(502); res.end(String(e)); });
  req.pipe(p);
}).listen(54331);' &
for _ in $(seq 1 50); do curl -sf -o /dev/null http://127.0.0.1:54331/rest/v1/ && break; sleep 0.2; done

TF_E2E_REST_URL=http://127.0.0.1:54331 TF_E2E_JWT_SECRET="$SECRET" \
  npx vitest run src/repositories/supabase/SupabaseRepository.e2e.test.ts
