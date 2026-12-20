# TurnoFácil

PWA para bares y restaurantes pequeños: plano de mesas, comandas, pantalla de cocina (KDS), caja de turno, propinas y fichajes.

> Herramienta de operativa interna. Las pre-cuentas **no** son facturas fiscales (Veri*factu / TicketBAI).

## Desarrollo

```bash
npm install
cp .env.example .env   # rellena la URL y la clave publishable de Supabase
npm run dev
npm test               # tests de dominio y del repositorio demo
npm run build          # typecheck + build de producción
```

## Supabase

1. El proyecto ya tiene su esquema (ver `supabase/SCHEMA_EXISTENTE.md`). TurnoFácil añade lo que falta con
   `supabase/migrations/20261220120000_turnofacil_sobre_esquema_existente.sql` (aditiva; si el esquema no es
   compatible, aborta sin aplicar nada).
2. Activa **Authentication → Providers → Anonymous sign-ins**: los móviles y tablets de sala/cocina se vinculan con una sesión anónima + QR.
3. El dueño entra con email y da de alta el local con su código de activación (`activate_restaurant`).

- `npm run test:db` aplica la migración sobre una réplica local del esquema real (con un stub de Supabase) y comprueba RLS y RPC: aislamiento entre locales, permisos por rol, PIN, cobro, cierre de turno, vinculación. También comprueba que la migración aborta si el esquema no encaja.
- `npm run test:e2e:supabase` (requiere `POSTGREST_BIN`) prueba `SupabaseRepository` de punta a punta contra PostgREST con ese mismo esquema.

## Arquitectura

```
src/domain/          tipos + lógica pura (cobro, propinas, fichajes, KDS, plano)
src/repositories/    interfaz Repository
  demo/              DemoMemoryRepository (demo sin red)
  supabase/          SupabaseRepository (producción, RLS + Realtime)
supabase/migrations/ migración aditiva sobre el esquema real
supabase/tests/      réplica del esquema real + tests de RLS/RPC
src/App.jsx          UI (conectada al Repository; en migración a TS)
```

Contexto completo del proyecto y reglas de trabajo: [`CLAUDE.md`](./CLAUDE.md).
