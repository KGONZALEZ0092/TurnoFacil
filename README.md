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

1. El proyecto ya tiene su esquema (ver `supabase/SCHEMA_EXISTENTE.md`). La propuesta de `supabase/draft/` **no** se aplica tal cual.
2. Activa **Authentication → Providers → Anonymous sign-ins**: los móviles y tablets de sala/cocina se vinculan con una sesión anónima + QR.
3. El gerente entra con email; `create_restaurant('Nombre')` crea el local y le hace `owner`.

`npm run test:db` aplica las migraciones en un Postgres local con un stub de Supabase y comprueba RLS y RPC (aislamiento entre locales, permisos por rol, PIN, cobro, cierre de turno, vinculación).

## Arquitectura

```
src/domain/          tipos + lógica pura (cobro, propinas, fichajes, KDS, plano)
src/repositories/    interfaz Repository
  demo/              DemoMemoryRepository (demo sin red)
  supabase/          SupabaseRepository (producción, RLS + Realtime)
supabase/draft/      propuesta de esquema, RLS y RPC (referencia)
src/App.jsx          UI (conectada al Repository; en migración a TS)
```

Contexto completo del proyecto y reglas de trabajo: [`CLAUDE.md`](./CLAUDE.md).
