import json, re, sys
d = json.load(open(sys.argv[1]))
defs = d['definitions']
views = {'staff_members_public'}
TYPES = {'uuid':'uuid','text':'text','int32':'integer','int64':'bigint','numeric':'numeric','boolean':'boolean',
         'timestamp with time zone':'timestamptz','uuid[]':'uuid[]','jsonb':'jsonb','date':'date'}
out = ["-- Réplica del esquema real de Supabase (proyecto del usuario), generada desde la API OpenAPI",
       "-- el 2026-12-20. Solo estructura: columnas, tipos, NOT NULL, valores por defecto y claves",
       "-- foráneas. NO incluye restricciones CHECK, políticas RLS, triggers ni funciones (no son",
       "-- visibles por la API). Sirve para probar la migración en local; no se aplica en Supabase.",
       "-- Regenerar: python3 scripts/replica_from_openapi.py spec.json > supabase/tests/real_schema_replica.sql", ""]
fks = []
for t in sorted(defs):
    if t in views: continue
    p = defs[t]['properties']; req = set(defs[t].get('required', []))
    cols = []
    for c, v in p.items():
        typ = TYPES[v['format']]
        line = f"  {c} {typ}"
        desc = v.get('description','')
        if '<pk/>' in desc: line += " primary key"
        if 'default' in v:
            dv = v['default']
            if isinstance(dv, bool): line += f" default {'true' if dv else 'false'}"
            elif isinstance(dv, (int, float)): line += f" default {dv}"
            elif re.fullmatch(r"[a-z_.]+\(\)", dv): line += f" default {dv}"
            else: line += " default '" + dv.replace("'", "''") + "'"
        if c in req and '<pk/>' not in desc: line += " not null"
        cols.append(line)
        m = re.search(r"<fk table='(\w+)' column='(\w+)'/>", desc)
        if m: fks.append(f"alter table public.{t} add foreign key ({c}) references public.{m.group(1)} ({m.group(2)});")
    out.append(f"create table public.{t} (\n" + ",\n".join(cols) + "\n);")
out.append("")
out += fks
out.append("""
create view public.staff_members_public as
  select id, restaurant_id, user_id, full_name, role, active, hourly_tip_weight, created_at from public.staff_members;
""")
for t in sorted(defs):
    if t in views: continue
    out.append(f"alter table public.{t} enable row level security;")
out.append("-- Como se observó en el proyecto real: sin permisos de tabla para los roles de la API.")
out.append("revoke all on all tables in schema public from anon, authenticated, service_role;")
print("\n".join(out))
