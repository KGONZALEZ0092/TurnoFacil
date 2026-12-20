# Esquema real del proyecto Supabase (leído el 2026-12-20)

Extraído de la API REST (OpenAPI) del proyecto: **solo estructura**, sin datos.
Es el esquema que ya existe en producción y al que debe adaptarse `SupabaseRepository`.

> Lo que añade TurnoFácil va en `supabase/migrations/20261220120000_turnofacil_sobre_esquema_existente.sql`
> (aditiva: no borra ni renombra nada). Ver «Cómo encaja TurnoFácil» al final.

Observaciones:
- Ni siquiera `service_role` tiene `SELECT` en las tablas (permisos revocados a nivel de tabla):
  no se pudieron contar filas ni leer políticas RLS, triggers o cuerpos de funciones.
- No existe tabla de carta/productos (las líneas guardan `title` y `unit_price_cents`).
- No existen ajustes del local (`alert_minutes`, `has_kitchen_display`) ni reparto de propinas guardado.
- `payments` tiene una fila por método (`amount_cents`), sin desglose tarjeta/efectivo, e incluye `client_op_id` (idempotencia offline).
- `time_entries` son sesiones (`clock_in`/`clock_out`/`break_minutes`/`paused_at`) con correcciones en `time_entry_corrections`.
- `shifts` es el cuadrante semanal; la caja de turno es `cash_shifts`.
- `staff_members_public` es una vista sin `pin_hash`; `pin_auth_attempts` registra intentos de PIN.

Notación: `col:tipo` · `?` = opcional · `PK`/`FK` · `=valor` por defecto.

## `bound_devices`

- `id`: uuid PK `=gen_random_uuid()`
- `restaurant_id`: uuid FK
- `device_link_id`: uuid? FK
- `role`: text
- `device_label`: text
- `device_fingerprint`: text
- `last_seen_at`: timestamp with time zone  `=now()`
- `revoked_at`: timestamp with time zone?
- `created_at`: timestamp with time zone  `=now()`
- `battery_level`: int32?
- `battery_charging`: boolean?
- `is_online`: boolean  `=True`

## `cash_shifts`

- `id`: uuid PK `=gen_random_uuid()`
- `restaurant_id`: uuid FK
- `opened_at`: timestamp with time zone  `=now()`
- `closed_at`: timestamp with time zone?
- `status`: text  `=open`

## `device_links`

- `id`: uuid PK `=gen_random_uuid()`
- `restaurant_id`: uuid FK
- `role`: text
- `token_hash`: text
- `label`: text  `=Enlace de vinculación`
- `expires_at`: timestamp with time zone
- `revoked_at`: timestamp with time zone?
- `created_by`: uuid?
- `created_at`: timestamp with time zone  `=now()`

## `order_items`

- `id`: uuid PK `=gen_random_uuid()`
- `restaurant_id`: uuid FK
- `order_id`: uuid FK
- `station`: text
- `title`: text
- `qty`: int32  `=1`
- `unit_price_cents`: int32  `=0`
- `notes`: text  `=`
- `status`: text  `=pending`
- `created_at`: timestamp with time zone  `=now()`
- `ready_at`: timestamp with time zone?
- `updated_at`: timestamp with time zone  `=now()`

## `orders`

- `id`: uuid PK `=gen_random_uuid()`
- `restaurant_id`: uuid FK
- `table_id`: uuid FK
- `opened_by_staff_id`: uuid? FK
- `status`: text  `=open`
- `opened_at`: timestamp with time zone  `=now()`
- `closed_at`: timestamp with time zone?
- `updated_at`: timestamp with time zone  `=now()`

## `payments`

- `id`: uuid PK `=gen_random_uuid()`
- `restaurant_id`: uuid FK
- `cash_shift_id`: uuid FK
- `order_id`: uuid FK
- `client_op_id`: text?
- `method`: text
- `amount_cents`: int32
- `tip_cents`: int32  `=0`
- `created_at`: timestamp with time zone  `=now()`

## `pin_auth_attempts`

- `id`: uuid PK `=gen_random_uuid()`
- `restaurant_id`: uuid FK
- `actor_user_id`: uuid?
- `device_key`: text  `=default`
- `success`: boolean
- `reason`: text
- `created_at`: timestamp with time zone  `=now()`

## `restaurant_members`

- `id`: uuid PK `=gen_random_uuid()`
- `restaurant_id`: uuid FK
- `user_id`: uuid
- `role`: text
- `created_at`: timestamp with time zone  `=now()`

## `restaurants`

- `id`: uuid PK `=gen_random_uuid()`
- `name`: text
- `slug`: text
- `created_at`: timestamp with time zone  `=now()`

## `shifts`

- `id`: uuid PK `=gen_random_uuid()`
- `restaurant_id`: uuid FK
- `staff_id`: uuid FK
- `starts_at`: timestamp with time zone
- `ends_at`: timestamp with time zone
- `zone_id`: uuid? FK
- `swap_requested`: boolean  `=False`
- `swap_approved_by`: uuid? FK

## `staff_members`

- `id`: uuid PK `=gen_random_uuid()`
- `restaurant_id`: uuid FK
- `user_id`: uuid?
- `full_name`: text
- `role`: text
- `pin_hash`: text
- `active`: boolean  `=True`
- `hourly_tip_weight`: numeric  `=1.0`
- `created_at`: timestamp with time zone  `=now()`

## `staff_members_public`

- `id`: uuid? PK
- `restaurant_id`: uuid? FK
- `user_id`: uuid?
- `full_name`: text?
- `role`: text?
- `active`: boolean?
- `hourly_tip_weight`: numeric?
- `created_at`: timestamp with time zone?

## `table_groups`

- `id`: uuid PK `=gen_random_uuid()`
- `restaurant_id`: uuid FK
- `label`: text
- `primary_table_id`: uuid FK
- `member_table_ids`: uuid[]
- `order_id`: uuid? FK
- `status`: text  `=active`
- `created_by`: uuid?
- `created_at`: timestamp with time zone  `=now()`
- `closed_at`: timestamp with time zone?

## `tables`

- `id`: uuid PK `=gen_random_uuid()`
- `restaurant_id`: uuid FK
- `zone_id`: uuid FK
- `label`: text
- `shape`: text
- `x_pct`: numeric  `=0`
- `y_pct`: numeric  `=0`
- `w_pct`: numeric  `=12`
- `h_pct`: numeric  `=12`
- `rotation_deg`: int32  `=0`
- `seats`: int32  `=0`
- `status`: text  `=free`
- `assigned_staff_id`: uuid? FK
- `updated_at`: timestamp with time zone  `=now()`

## `time_entries`

- `id`: uuid PK `=gen_random_uuid()`
- `restaurant_id`: uuid FK
- `staff_id`: uuid FK
- `clock_in`: timestamp with time zone  `=now()`
- `clock_out`: timestamp with time zone?
- `break_minutes`: int32  `=0`
- `source`: text  `=pin`
- `paused_at`: timestamp with time zone?

## `time_entry_corrections`

- `id`: uuid PK `=gen_random_uuid()`
- `restaurant_id`: uuid FK
- `time_entry_id`: uuid FK
- `corrected_by_staff_id`: uuid? FK
- `corrected_by_user_id`: uuid  `=auth.uid()`
- `prev_clock_in`: timestamp with time zone
- `prev_clock_out`: timestamp with time zone?
- `prev_break_minutes`: int32
- `new_clock_in`: timestamp with time zone
- `new_clock_out`: timestamp with time zone?
- `new_break_minutes`: int32
- `reason`: text
- `created_at`: timestamp with time zone  `=now()`

## `zones`

- `id`: uuid PK `=gen_random_uuid()`
- `restaurant_id`: uuid FK
- `name`: text
- `sort_order`: int32  `=0`
- `layout_variant`: text  `=default`
- `created_at`: timestamp with time zone  `=now()`

## Funciones RPC

- `bind_device_by_token_rpc(p_device_fingerprint, p_device_label, p_token)`
- `check_device_status_rpc(p_battery_charging?, p_battery_level?, p_device_session_id)`
- `clock_by_pin_rpc(p_device_key?, p_pin, p_restaurant_id, p_source?)`
- `correct_time_entry_rpc(p_corrected_by_staff_id?, p_new_break_minutes, p_new_clock_in, p_new_clock_out, p_reason, p_restaurant_id, p_time_entry_id)`
- `create_device_link_rpc(p_label, p_restaurant_id, p_role, p_ttl_hours?)`
- `is_restaurant_manager(target_restaurant_id)`
- `is_restaurant_member(target_restaurant_id)`
- `rls_auto_enable()`
- `set_staff_pin_rpc(p_new_pin, p_restaurant_id, p_staff_id)`
- `staff_shift_action_rpc(p_action, p_restaurant_id, p_staff_id)`
- `unlock_kiosk_rpc(p_device_key?, p_reason?, p_restaurant_id)`
- `verify_staff_pin_and_autoclock_rpc(p_device_key?, p_pin, p_restaurant_id)`
- `verify_staff_pin_rpc(p_device_key?, p_pin, p_restaurant_id)`

## Cómo encaja TurnoFácil (migración aditiva)

Antes de tocar nada, la migración comprueba columnas, restricciones `CHECK`, datos (una comanda
abierta por mesa, una caja abierta por local) y nombres de función. Si algo no encaja, **aborta sin
aplicar nada** y lista los problemas. Todo va en una transacción.

| Concepto del dominio | Tablas reales | Notas |
|---|---|---|
| Plano | `tables` (+ `style`, `created_at`, `archived_at`) | Las mesas con historial se **archivan** (`delete_floor_elements`). |
| Uniones de mesas | `table_groups` | Se deshacen borrando la fila (al cobrar o a mano). |
| Carta | `menu_items` (nueva) | `order_items.menu_item_id` opcional; la línea copia `title` y precio. |
| Comanda | `orders` + `order_items` (+ `sent_at`, `menu_item_id`) | `sent_at` nulo = borrador; `status` `pending` = enviada, `ready` = lista. |
| Cobro | `payments` (+ `checkout_id`, `table_label`, `staff_id`) | Un cobro mixto = una fila por método con el mismo `checkout_id`; la propina va en la primera. Vista `tf_checkouts` lo agrupa. `client_op_id` evita cobros dobles (cola offline). |
| Caja | `cash_shifts` (+ `tip_split_mode`, `closed_by`) + `tip_allocations` (nueva) | `close_shift` comprueba que el reparto cuadra al céntimo. |
| Ajustes | `restaurants` (+ `alert_minutes`, `has_kitchen_display`, `tip_split_mode`, `owner_email`) | |
| Equipo | `staff_members` (`hourly_tip_weight` = peso) | `pin_hash` (bcrypt) nunca sale del servidor. |
| Fichajes | `time_entries` (sesiones) + `time_entry_breaks` (nueva) | El cliente las convierte en eventos entrada/pausa/reanudar/salida. |
| PIN | `pin_auth_attempts` (`device_key = 'turnofacil'`) | 5 fallos seguidos → 15 min de bloqueo. |
| QR y dispositivos | `device_links` (+ `kind`, `printed_token`, `used_at`), `bound_devices` (+ `auth_user_id`, `manager_unlocked_until`) | QR impresos con `expires_at = 'infinity'`. |
| QR de gerente | `manager_bind_requests`, `email_outbox` (nuevas) | Código de 6 dígitos al email del dueño o aprobación de un gerente. |
| Alta | `activation_codes`, `activation_attempts` (nuevas) | Solo se guarda el hash del código. |

Funciones nuevas (no tocan las `*_rpc` existentes): `activate_restaurant`, `verify_staff_pin`,
`lock_device_session`, `set_staff_pin`, `clock_staff`, `current_shift`, `checkout_table`,
`close_shift`, `delete_floor_elements`, `create_temporary_link`, `rotate_printed_link`,
`get_printed_link`, `revoke_device_link`, `redeem_device_link`, `confirm_manager_binding`,
`get_manager_bind_request`, `decide_manager_bind_request`, `device_heartbeat`, y los permisos
`tf_role`, `tf_is_member`, `tf_is_manager`, `tf_my_restaurants`. Políticas RLS nuevas con prefijo `tf_`.

**Pendiente de revisar en el proyecto real** (no visible por la API): las políticas RLS que ya
existan (si alguna permite todas las filas, la migración lo avisa) y si las funciones `*_rpc`
existentes siguen siendo necesarias.
