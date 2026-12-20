#!/usr/bin/env bash
# Prueba la migración de TurnoFácil sobre una réplica local del esquema real de Supabase
# (stub de Supabase + réplica + migración) y ejecuta los tests de RLS/RPC.
# Requiere un Postgres accesible vía variables PG* (PGHOST, PGPORT, PGUSER).
set -euo pipefail
cd "$(dirname "$0")/.."
DB="${TF_TEST_DB:-turnofacil_test}"
MIGRATION=supabase/migrations/20261220120000_turnofacil_sobre_esquema_existente.sql

fresh_db() {
  psql -q -v ON_ERROR_STOP=1 -d postgres -c "drop database if exists $DB" -c "create database $DB"
  psql -q -v ON_ERROR_STOP=1 -d "$DB" -f supabase/tests/supabase_stub.sql -f supabase/tests/real_schema_replica.sql
}

# 1) La comprobación previa aborta (sin aplicar nada) si una restricción no admite los valores de TurnoFácil.
fresh_db
psql -q -v ON_ERROR_STOP=1 -d "$DB" -c "alter table public.tables add constraint shape_check check (shape in ('square', 'rect', 'circle'))"
if out=$(psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$MIGRATION" 2>&1); then
  echo "FALLO: la migración debía abortar con una restricción incompatible"; exit 1
fi
grep -q "no es compatible" <<<"$out" || { echo "FALLO: mensaje inesperado:"; echo "$out"; exit 1; }
if [ "$(psql -tA -d "$DB" -c "select to_regclass('public.menu_items') is null")" != t ]; then
  echo "FALLO: la migración abortada dejó cambios"; exit 1
fi
echo "ok · la comprobación previa aborta sin cambios si el esquema no es compatible"

# 2) Migración completa + tests de RLS/RPC.
fresh_db
psql -q -v ON_ERROR_STOP=1 -d "$DB" -1 -f "$MIGRATION"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f supabase/tests/real_schema.test.sql
