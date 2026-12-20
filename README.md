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
3. En **Authentication → URL Configuration** añade la URL donde publiques la app (p. ej. `https://turnofacil.es`) a *Site URL* / *Redirect URLs*: el enlace mágico del dueño vuelve ahí.
4. Correos al dueño (códigos del QR de gerente): `supabase functions deploy send-email-outbox`,
   `supabase secrets set RESEND_API_KEY=… MAIL_FROM="TurnoFácil <avisos@tu-dominio>"` y un *Database Webhook*
   (INSERT en `public.email_outbox` → la función).
5. Compila con `VITE_BACKEND=supabase` (además de `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY`).
   Sin esa variable, o con `?demo` en la URL, arranca la demo guiada.
6. El dueño entra con su email (enlace mágico) y da de alta el local con su código de activación (`activate_restaurant`).
   Los códigos se emiten con `issue_activation_code(email)` (solo `service_role`).

- `npm run test:db` aplica la migración sobre una réplica local del esquema real (con un stub de Supabase) y comprueba RLS y RPC: aislamiento entre locales, permisos por rol, PIN, cobro, cierre de turno, vinculación. También comprueba que la migración aborta si el esquema no encaja.
- `npm run test:e2e:supabase` (requiere `POSTGREST_BIN`) prueba `SupabaseRepository` de punta a punta contra PostgREST con ese mismo esquema.
- `npm run test:e2e:prod` (requiere `POSTGREST_BIN` y Playwright) abre la app de producción en un navegador contra ese esquema: entrada, alta del dueño, QR de sala, vincular un móvil y PIN.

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
