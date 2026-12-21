# Contexto del Proyecto: TurnoFácil (`turnofacil.es`)

PWA SaaS ligera para la gestión operativa de bares, chiringuitos y restaurantes pequeños en España.

## 1. Filosofía y modelo de negocio
- **Objetivo:** sustituir el papel, las comandas perdidas, WhatsApp y Excel en sala/barra/cocina sin la complejidad ni el coste de un ERP/TPV fiscal.
- **No es software fiscal:** operativa interna (sala, comandas, KDS, caja de turno, propinas, fichajes y cuadrantes). Las pre-cuentas son comprobantes internos y **no sustituyen** la facturación legal (Veri*factu / TicketBAI).
- **Cero hardware obligatorio (BYOD):** móviles del equipo, tablets o portátiles/TPV viejos con navegador moderno. Modo híbrido para locales sin pantalla en cocina.
- **Modelo SaaS:** suscripción mensual **por local** (sin licencias por dispositivo ni por camarero).

## 2. Stack técnico y arquitectura
- **Frontend:** TypeScript, React, Vite, Tailwind CSS.
- **Backend / Datos:** Supabase (PostgreSQL, Auth, Realtime, RLS multi-tenant por `restaurant_id`).
- **Offline-first (PWA):** manifest instalable + cola local en `IndexedDB`/`localStorage` con reintento automático.
- **Patrón repositorio desacoplado:** interfaz común con dos implementaciones:
  1. `SupabaseRepository` (producción, multi-tenant con RLS y Realtime).
  2. `DemoMemoryRepository` (fallback en memoria para demos sin internet ni datos reales).

## 3. Acceso, roles y seguridad (`/acceso`)
Entrada rápida: `Soy Camarero`, `Soy Cocina / Barra`, `Soy Gerente` + **Demo guiada (Bar La Esquina)**.
- **Vinculación por QR / enlace (`/vincular?token=...`):** el gerente genera enlaces revocables y con caducidad (`device_links`) que asocian un dispositivo a `restaurant_id` + rol (`waiter` | `kitchen`). Queda en `bound_devices` y se puede revocar.
- **PIN de 4 dígitos:** validado siempre en servidor (hash vía RPC/Edge Function; nunca PINs en claro en cliente). Botón *"Cambiar de camarero / Bloquear PIN"*.
- **Roles:**
  - `owner` / `manager`: acceso total (Plano Servicio/Editar, KDS, Caja, Equipo, Ajustes, QRs/dispositivos).
  - `waiter`: Plano en modo Servicio, comandas, cobro/pre-cuenta, aviso KDS y fichaje propio. No edita plano, no cierra caja, no toca Equipo.
  - `kitchen`: KDS a pantalla completa (sin Caja, Equipo ni edición de plano).

## 4. Módulos principales
1. **Plano (`Plano`)** — zonas configurables; coordenadas en % (0–100) con drag & drop táctil (pointer events) y snap opcional.
   - *Editar:* mesas (`square`, `rect`, `circle`), `bar`, `wall`, `column`; nombre/alias, `w_pct`/`h_pct`, forma/estilo, rotación (texto siempre horizontal con `rotate(-rotation_deg)`), sillas alrededor. Paredes/columnas con tiradores de redimensionado.
   - *Servicio:* oculta edición; bottom sheet por mesa con estado (`libre`, `ocupada`, `cuenta pedida`, `por limpiar`), camarero, comanda por categorías, notas rápidas, envío a barra/cocina, unión temporal de mesas y cobro. No se pueden borrar mesas con comanda abierta.
2. **KDS** — tarjetas en tiempo real con semáforo (`EN TIEMPO`, `DEMORA`, `CRÍTICA`) según `alert_minutes`; filtros (`Todo`, `Barra`, `Cocina`, `Solo demora / críticas`), `Ocultar listas`, `Sonido ON`, botones `Lista` / `Reabrir`. En móvil 1 columna, botones `>= 48px`. Modo sin pantalla (`has_kitchen_display = false`).
3. **Caja (`Caja`)** — `Efectivo`, `Tarjeta`, `Propinas`, `Mesas cerradas`; cobros del turno, export `CSV`, `Cerrar turno`; reparto de propinas (horas, peso o partes iguales); pre-cuenta imprimible 58/80 mm (`@media print`) como comprobante interno.
4. **Equipo (`Equipo`)** — alta/edición y reset de PIN; kiosco de fichaje (entrada, pausa, salida); cuadrante semanal con cambios de turno; export mensual de horas en `CSV` para gestoría.

## 5. Reglas de trabajo
- Código tipado, limpio y desacoplado de la UI: todo cambio debe funcionar en `SupabaseRepository` y en `DemoMemoryRepository`.
- Filtrar siempre por `restaurant_id` en consultas/mutaciones de Supabase.
- Legibilidad y objetivos táctiles grandes (uso rápido, manos húmedas).

## Estado actual del código
- `src/App.jsx`: UI del prototipo (JS) **conectada al `Repository`** vía `src/repositories/react.tsx` (`useRepository`, `useRepoQuery`). `main.tsx` arranca la demo (`DemoMemoryRepository`) salvo con `VITE_BACKEND=supabase` (y URL/clave en `.env`): entonces `src/app/ProductionApp.tsx` decide el local antes de montar `App` (prop `production = { owner, device, onSignOut }`). `?demo` en la URL fuerza la demo. Pendiente: pasar pantallas a componentes TS.
- `src/features/menu/MenuEditor.tsx`: gestión de la carta (solo gerente): alta, edición de precios, agotado y baja. Las líneas de comanda copian nombre y precio, así que cambiar o quitar un producto no altera lo ya pedido.
- `src/features/devices/DeviceAccessPanel.tsx`: QR y dispositivos (solo gerente, en Equipo).
  - **QR impresos** por rol (Sala / Cocina): no caducan; se **renuevan** (el anterior deja de valer) con opción de desconectar también los dispositivos que entraron con QR anteriores.
  - **Enlaces temporales** (1 h–7 días) que se muestran una sola vez; anularlos desconecta sus dispositivos.
  - `bound_devices.linkId` guarda con qué QR entró cada dispositivo. Desconectar uno suelto también es posible.
  - `App.jsx`: pantalla `/vincular?token=…`, el acceso recuerda el dispositivo y lo expulsa si el gerente lo desconecta.
  - **QR Gerente** (solo impreso, sin enlaces temporales): escanearlo crea una *solicitud* (`manager_bind_requests`) que no da acceso. Se confirma con un código de 6 dígitos enviado al email del dueño (5 intentos, 10 min, ligado a la sesión que lo pidió) o con la aprobación de un gerente en Equipo. Renovar el QR anula las solicitudes pendientes.
  - Un dispositivo de gerente entra siempre con **PIN de gerente** (`verifyPin(pin, { managerOnly: true })`). En Supabase solo tiene permisos mientras está desbloqueado (`manager_unlocked_until`, 12 h); «Bloquear PIN» llama a `lockSession()`.
  - PIN: 5 fallos seguidos bloquean 15 min (`PIN_MAX_FAILURES`, `PIN_LOCK_MINUTES`). Un dispositivo vinculado no cambia de rol por el PIN.
  - En demo el email del dueño se muestra en un «Buzón del dueño» (`DemoMemoryRepository.demoOutbox()`). En producción se encolan en `email_outbox` y los envía la Edge Function `supabase/functions/send-email-outbox` (Resend; disparada por un Database Webhook; reserva cada fila con `sent_at` y descarta lo de más de 15 min).
  - **Producción** (`ProductionApp.tsx`): sin sesión → entrada (QR para el equipo, enlace mágico para el dueño). Email sin local → alta (`OnboardingForm` con el email ya puesto). `/vincular?token` → nombre del dispositivo y `bindDeviceWithToken`; QR de gerente → código del email o aprobación (sondeo cada 5 s). El dispositivo se recuerda en `localStorage` `tf.device` (solo para la pantalla; el acceso real es la sesión). Si `tf_my_restaurants` sale vacío, el dispositivo fue desconectado: se cierra la sesión. En `App`, en producción, en sala se entra siempre con PIN y no hay «Demo guiada» ni selector de rol.
- **Alta de local** (`src/features/onboarding/`, `src/domain/onboarding.ts`, `src/repositories/Onboarding.ts`): va aparte de `Repository` porque el local aún no existe (`useOnboarding()`).
  - Código de activación de un solo uso **generado por contador** (`TF-ALTA-0001`, `0002`…, `formatActivationCode`); en Supabase lo emite `issue_activation_code(email)` (solo service_role) y queda **ligado al email** de quien contrata (un contador se adivina). En demo `issueActivationCode()` y el formulario lo trae puesto.
  - Además: nombre del local, nombre y **email obligatorio** del dueño, PIN de gerente (se rechazan 1111/1234…).
  - Crea zonas base, una carta y mesas de ejemplo, el dueño en Equipo y los 3 QR impresos; luego bienvenida con guía rápida.
  - Demo: `DemoMemoryRepository.activateRestaurant` sustituye la demo por el local nuevo (códigos del contador de la demo); «Demo guiada» vuelve a Bar La Esquina.
  - Supabase: `SupabaseOnboarding` exige sesión con email (enlace mágico) y llama a `activate_restaurant` (tabla `activation_codes` con hash; 10 fallos/hora). Sustituye a `create_restaurant`. Falta generar los códigos al cobrar la suscripción.
- **Equipo** (`src/features/team/TeamPanel.tsx`, solo gerente): pestañas *Ahora* (quién trabaja y fichajes de las últimas 24 h en directo; avisa de quien tiene turno y no ha fichado), *Fichajes* (histórico por jornadas con `buildWorkSessions`, totales por persona y CSV para gestoría), *Cuadrante* (tabla personas × lunes–domingo con turnos Mañana/Tarde/Noche, `SHIFT_SLOTS`; copiar semana anterior) y *Personas* (alta, edición y PIN).
  - Cuadrante: `listRotaShifts` / `upsertRotaShift` / `deleteRotaShift` sobre la tabla `shifts` (dominio en `src/domain/rota.ts`; un turno que empieza antes de las 05:00 cuenta para el día anterior).
  - `ClockButton` en el encabezado: fichaje real de quien tiene la sesión (entrada, pausa, vuelta, salida). Entrar en la app **no** ficha.
  - **Kiosco de fichaje** (`KioskScreen.tsx`): tablet compartida, cada persona teclea su PIN y ficha. Se abre desde el acceso (demo o dispositivo vinculado) y desde Equipo. `clockByPin(pin, action)` → RPC `clock_staff_by_pin` (PIN validado en servidor con el mismo bloqueo por fallos). No usa la cola offline.
  - **Correcciones** (`CorrectionDialog.tsx`, botón «Corregir» y «Añadir jornada» en Fichajes): `correctWorkSession` → RPC `correct_work_session` (solo gerente). Motivo obligatorio (≥ 5 caracteres), máx. 16 h, sin solapes ni futuro (`validateSessionCorrection`); guarda los valores anteriores en `time_entry_corrections` y el motivo sale en el CSV. Salida anterior a la entrada = día siguiente (`correctionTimes`).
  - **Cambios de turno**: en el kiosco, «Mis turnos y cambios» (`KioskShifts.tsx`) → `requestShiftSwap({ pin, shiftId, toStaffId|null, note, withdraw? })` (RPC `request_shift_swap`, con PIN). El gerente aprueba (eligiendo quién se queda el turno) o rechaza en Cuadrante (`SwapRequests.tsx`, `resolveShiftSwap` → `resolve_shift_swap`). `RotaShift.swap`; columnas nuevas `shifts.swap_to_staff_id/swap_note/swap_requested_at`; el trigger `tf_shifts_guard` borra la solicitud si el turno cambia de persona.
- **Pedidos** (`src/features/orders/OrderHistory.tsx`, solo gerente): cobros de hoy, ayer o 7 días (día de servicio de 05:00 a 05:00) con sus líneas, búsqueda y **Reimprimir ticket**. `listClosedOrders({from,to})`: en demo `closedTickets`; en Supabase `tf_checkouts` + `orders`/`order_items`.
- **Servicio avanzado** (`src/features/orders/`, dominio en `src/domain/order.ts`):
  - **Extras/modificadores** (`menu_items.modifier_groups`, `ModifierPicker`): el selector se abre solo si hay un grupo obligatorio; si solo hay opcionales, botón lateral «Opciones». El servidor recalcula precio y título (`tf_order_items_price`).
  - **Alérgenos** (14 de la UE, `AllergenChips`) en carta, comanda y KDS. **Comensales** por mesa (`orders.guests`).
  - **Tiempos** (primeros/segundos/postres, `course`): lo que no es del primer tiempo espera en cocina hasta «Marchar» (`fireCourse`, `isOnKds`, `isHeld`). «Servido» por línea.
  - **Invitar / Anular** líneas y **Descuento** % con motivo obligatorio; el camarero necesita PIN de gerente (`adjustLine`, `setDiscount` → RPC `adjust_order_line`, `set_order_discount`).
  - **Dividir la cuenta** (`SplitBill`): todo, por productos, a partes iguales o importe libre; `checkout_table` admite pagos parciales (`paid_qty`, `orders.paid_cents`) y cierra al quedar 0.
  - **Para recoger** (`PickupBar`): aviso y vibración al camarero cuando cocina marca algo como Lista.
- **Estadísticas** (`src/features/stats/StatsPanel.tsx`, `src/domain/stats.ts`, solo gerente): hoy/ayer/7/30 días sobre `listClosedOrders`: ventas, ticket medio, por comensal, ventas por hora, lo más vendido, por camarero, tiempos de cocina/barra, invitaciones/anulaciones/descuentos.
- **Reservas** (`src/features/reservations/ReservationsPanel.tsx`, `src/domain/reservations.ts`; gerente y camarero): reservas por día y **lista de espera** (`kind: walkin`). Sentar sugiere mesas libres con sitio (`suggestTables`) y abre la comanda con los comensales (`seatReservation` → RPC `seat_reservation`); «No vino», cancelar, reactivar. El plano marca las mesas con reserva próxima (`nextBookingByTable`, 2 h). Tabla `reservations` (RLS por local, Realtime).
- **Carta QR en las mesas** (`src/features/guest/`, dominio `src/domain/guest.ts`, servicio `src/repositories/GuestMenu.ts`): cada mesa tiene su QR (`/carta?t=<token>`, página pública `GuestMenuPage`, sin cuenta). Modo en Ajustes (`guestOrdering`): `off`, `menu` (solo ver), `confirm` (la sala acepta), `direct` (a cocina si la mesa ya está abierta; si no, confirma la sala).
  - El cliente pide (precios y opciones los calcula el servidor), llama al camarero o pide la cuenta (marca la mesa). Límites: 10 por producto, 30 unidades, 3 pedidos sin confirmar, 8 peticiones/10 min por mesa; `clientOpId` evita duplicados.
  - Sala: `GuestRequestsBar` (vibra; «Aceptar y enviar» pasa el pedido a la comanda ya enviado, «Rechazar», «Atendido»). Gerente: `TableQrSheet` (hoja A4 por mesa, «Renovar» invalida el QR y descarta lo pendiente, «Probar» abre la vista del cliente; en demo dentro de la app, tokens `mesa-<id>`).
  - `Repository`: `listTableMenuLinks`, `renewTableMenuLink`, `listGuestRequests`, `resolveGuestRequest`. Cliente: `GuestMenuService` (demo: `DemoMemoryRepository`; Supabase: `SupabaseGuestMenu`, RPC `guest_menu`, `guest_submit_order`, `guest_call`, `guest_request_status` abiertas a `anon`). Tablas `table_menu_links`, `guest_requests`; precio común en `tf_price_line`.
- **Editor de plano** (`src/features/floor/`, dominio en `src/domain/floor.ts`): 9 colores por elemento (`ELEMENT_STYLES`, clases en `palette.ts`; en servicio manda el color del estado y el elegido sale como franja), ancho/alto ±1 %, mover con flechas y «Duplicar» (`duplicateElement`, `nextLabel`) en `ElementStylePanel` (escritorio y móvil).
  - **Foto de fondo por zona** (`ZoneBackgroundControls`, `setZoneBackground(zoneId, { image?, opacity? })`): JPG/PNG/WebP reducida en el navegador (`shrinkImage`, ≤1600 px, ≤2 MB), estirada al lienzo para que las coordenadas en % coincidan; transparencia 10–100 %. Demo: data URL en memoria. Supabase: bucket público `floor-plans/<restaurant_id>/…` (lo crea la migración, solo gerentes suben/borran) y columnas `zones.background_url/background_opacity`.
- **Ticket imprimible** (`src/features/receipt/ReceiptDialog.tsx`, `src/domain/receipt.ts`): pre-cuenta desde la mesa y copia de un cobro; 58/80 mm (`@page receipt58/receipt80` en `index.css`, solo se imprime el ticket). Siempre con el aviso «Comprobante interno. No es una factura…».
- **Ajustes** (`src/features/settings/SettingsPanel.tsx`, solo gerente): nombre, minutos de aviso del KDS (`alertMinutes`, crítica al doble), pantalla en cocina sí/no y reparto de propinas por defecto (el cierre de turno lo propone).
- **Notas rápidas** en la comanda (`QUICK_NOTES` en `src/domain/menu.ts`, por categoría + nota libre): se elige la nota y se toca el producto; una misma bebida con y sin nota son líneas distintas.
- `src/features/devices/QrSheet.tsx`: hoja A4 imprimible con los 3 QR (Gerente en zona recortable). Desde la bienvenida y desde Equipo. `@page` A4 en `index.css`.
- **Cola offline** (`src/repositories/offline/OfflineRepository.ts`, `withOfflineQueue(repo, { storage })`): envuelve cualquier `Repository`.
  - Lecturas: guarda la última respuesta y la sirve sin red. Servicio (añadir/quitar producto, enviar, Lista/Reabrir, estado de mesa, cobro, fichaje): se aplica al momento sobre lo guardado y se encola; se reintenta solo (evento `online` + cada 15 s), en orden. Lo demás (plano, carta, equipo, cierre de caja, QR) exige conexión.
  - Cobro con `clientOpId` (idempotente en ambas implementaciones y en `checkout_table`); fichaje con su hora real (`clock(..., { at })`, máx. 12 h atrás, `time_entries.recorded_offline`).
  - Lo que el servidor rechaza al sincronizar se descarta y se avisa (`OfflineStatusBar`). Demo: botón «Probar sin conexión». Supabase: usar `browserStorage()` para que la cola sobreviva a recargas.
  - `public/sw.js`: service worker (solo en build) para abrir la app sin red; no guarda llamadas a Supabase.
- **Instalar como app (PWA)**: `public/manifest.webmanifest` con iconos en `public/icons/` (normales y *maskable*, `apple-touch-icon`, favicon). Los PNG se generan desde los SVG con `node scripts/make-icons.cjs` (Chromium de Playwright) y se suben al repo.
  - `src/features/pwa/installPrompt.ts`: guarda `beforeinstallprompt` al arrancar (`captureInstallPrompt` en `main.tsx`; así no sale la barra automática, tampoco en la carta del cliente). `InstallAppButton` («Instalar app») en el acceso de la demo y en la entrada de producción: abre el diálogo del navegador o, en iPhone/iPad, explica Compartir → Añadir a pantalla de inicio. Oculto si ya está instalada.
  - En iPhone la app instalada no comparte sesión con Safari: hay que instalarla antes de vincular el dispositivo o entrar con el enlace del email.
- `src/domain/`: tipos y lógica pura (cobro, propinas, fichajes, KDS, plano). Sin dependencias de UI ni backend. Importes en céntimos.
- `src/repositories/Repository.ts`: interfaz común, ligada a un `restaurantId`.
  - `demo/DemoMemoryRepository.ts` + `demo/seed.ts` (Bar La Esquina).
  - `supabase/SupabaseRepository.ts` (+ `mappers.ts`, `session.ts` para Auth/vinculación).
  - Cualquier operación nueva se añade a la interfaz y a **ambas** implementaciones, con test.
- **Supabase real**: esquema propio del proyecto → `supabase/SCHEMA_EXISTENTE.md` (incluye la tabla «Cómo encaja TurnoFácil»). `SupabaseRepository` ya usa ese esquema (`tables`, `orders`/`order_items`, `cash_shifts`, `staff_members`, `time_entries` como sesiones…).
  - Lo que falta lo añade `supabase/migrations/20261220120000_turnofacil_sobre_esquema_existente.sql`: **aditiva**, con comprobación previa que aborta sin cambios si el esquema no encaja. **Aún no está aplicada** en el proyecto real (hay que hacerlo desde el SQL Editor o el conector, enseñando antes el SQL al usuario).
  - Operaciones sensibles (PIN, cobro, cierre de turno, fichaje, vinculación) **solo** por RPC `security definer`. Nombres nuevos: no tocar las `*_rpc` existentes.
  - En el proyecto real el inicio de sesión anónimo está **desactivado**: hay que activarlo para vincular dispositivos.
- `supabase/tests/`: `real_schema_replica.sql` (réplica generada con `scripts/replica_from_openapi.py`), `supabase_stub.sql` y `real_schema.test.sql` (`npm run test:db`). `src/repositories/supabase/SupabaseRepository.e2e.test.ts` contra PostgREST (`npm run test:e2e:supabase`).

- **Tamaño táctil:** botones ≥ 44–48 px (`min-h-11`/`min-h-12`; acciones principales `min-h-14`). Avisos (toast) arriba, sin tapar «Cobrar». En servicio, vista **Lista** de mesas (por defecto en móvil, se recuerda en `tf.serviceLayout`) o **Mapa**; «Unir mesas» es un modo (se tocan las mesas), sin casillas pequeñas.

## Comandos
- `npm run dev` · `npm run build` (incluye `tsc -b`) · `npm test` (vitest) · `npm run test:db` (requiere Postgres local, vars `PG*`) · `npm run test:e2e:supabase` (además `POSTGREST_BIN`) · `npm run test:e2e:prod` (app de producción en navegador, con Auth mínimo de `scripts/e2e-prod/`).
- Supabase: `.env` con `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` (ver `.env.example`). Nunca la `service_role` en el cliente.
