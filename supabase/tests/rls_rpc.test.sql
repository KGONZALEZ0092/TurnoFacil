-- Test de integración de RLS y RPC contra un Postgres local.
-- Ejecutar con: npm run test:db  (ver scripts/test-db.sh)
\set ON_ERROR_STOP 1
\set QUIET 1

-- Usuarios: M = gerente local A, O = gerente local B, D = móvil (anónimo) a vincular en A.
insert into auth.users (id, is_anonymous) values
  ('00000000-0000-0000-0000-00000000000a', false),
  ('00000000-0000-0000-0000-00000000000b', false),
  ('00000000-0000-0000-0000-00000000000d', true),
  ('00000000-0000-0000-0000-00000000000e', true),
  ('00000000-0000-0000-0000-00000000000f', true);

create function pg_temp.expect_error(p_sql text, p_like text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'Se esperaba error (%) pero no lo hubo: %', p_like, p_sql;
exception when others then
  if sqlerrm not like p_like then
    raise exception 'Error inesperado en "%": % (esperado: %)', p_sql, sqlerrm, p_like;
  end if;
end $$;
create function pg_temp.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FALLO: %', p_msg; end if;
  raise notice 'ok · %', p_msg;
end $$;

set role authenticated;

-- ── Gerente A crea su local ─────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
select set_config('tf.rid', public.create_restaurant('Bar La Esquina')::text, false);
select set_config('tf.zone', (select id::text from public.zones where restaurant_id = current_setting('tf.rid')::uuid), false);

insert into public.floor_elements (restaurant_id, zone_id, label, shape, seats, x_pct, y_pct, w_pct, h_pct)
values (current_setting('tf.rid')::uuid, current_setting('tf.zone')::uuid, 'M1', 'square', 4, 10, 10, 16, 18);
select set_config('tf.m1', (select id::text from public.floor_elements where label = 'M1'), false);
insert into public.menu_items (restaurant_id, name, category, price_cents, station)
values (current_setting('tf.rid')::uuid, 'Caña', 'drinks', 260, 'bar'),
       (current_setting('tf.rid')::uuid, 'Bravas', 'tapas', 750, 'kitchen');
insert into public.staff (restaurant_id, full_name, role) values
  (current_setting('tf.rid')::uuid, 'Carlos', 'waiter'),
  (current_setting('tf.rid')::uuid, 'Marta', 'waiter');
select set_config('tf.carlos', (select id::text from public.staff where full_name = 'Carlos'), false);
select set_config('tf.marta', (select id::text from public.staff where full_name = 'Marta'), false);
select public.set_staff_pin(current_setting('tf.carlos')::uuid, '1234');
select pg_temp.expect_error($$ select public.set_staff_pin(current_setting('tf.marta')::uuid, '1234') $$, '%ya lo usa%');
select pg_temp.expect_error($$ select public.set_staff_pin(current_setting('tf.marta')::uuid, '12a4') $$, '%4 dígitos%');
select public.set_staff_pin(current_setting('tf.marta')::uuid, '5678');
select pg_temp.check((select role from public.tf_my_restaurants()) = 'owner', 'el creador del local es owner');

select set_config('tf.token', (select token from public.rotate_printed_link(current_setting('tf.rid')::uuid, 'waiter', false)), false);
select pg_temp.check((select count(*) = 1 from public.device_links where kind = 'printed' and expires_at is null), 'el gerente crea el QR impreso de sala (sin caducidad)');
select pg_temp.check((select token from public.get_printed_link(current_setting('tf.rid')::uuid, 'waiter')) = current_setting('tf.token'), 'el gerente puede volver a ver el QR impreso para reimprimirlo');
select pg_temp.expect_error($$ select token_hash from public.device_links $$, '%permission denied%');
select pg_temp.expect_error($$ select printed_token from public.device_links $$, '%permission denied%');
select pg_temp.expect_error($$ select * from public.create_temporary_link(current_setting('tf.rid')::uuid, 'waiter', 'x', 60 * 24 * 8) $$, '%entre 1 minuto y 7 días%');
select pg_temp.expect_error($$ select public.tf_revoke_devices_of_links('{}') $$, '%permission denied%');

-- ── Gerente B no ve nada del local A ────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b"}', false);
select public.create_restaurant('Chiringuito B');
select pg_temp.check((select count(*) = 1 from public.restaurants), 'B solo ve su propio local');
select pg_temp.check((select count(*) = 0 from public.floor_elements), 'B no ve el plano de A');
select pg_temp.check((select count(*) = 0 from public.staff where restaurant_id = current_setting('tf.rid')::uuid), 'B no ve el equipo de A');
select pg_temp.expect_error($$ select * from public.verify_staff_pin(current_setting('tf.rid')::uuid, '1234') $$, '%Sin acceso%');
select pg_temp.expect_error($$ select public.checkout_table(current_setting('tf.m1')::uuid, 'card', 0, 260, 0) $$, '%Mesa no encontrada%');
select pg_temp.expect_error($$ select public.close_shift(current_setting('tf.rid')::uuid, 'hours', '[]') $$, '%Solo el gerente%');
update public.floor_elements set status = 'cleaning' where id = current_setting('tf.m1')::uuid;
select pg_temp.expect_error($$ insert into public.floor_elements (restaurant_id, zone_id, label, shape, x_pct, y_pct, w_pct, h_pct) values (current_setting('tf.rid')::uuid, current_setting('tf.zone')::uuid, 'X', 'square', 1, 1, 5, 5) $$, '%row-level security%');

-- ── Móvil sin vincular: sin acceso; luego canjea el QR ──────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000d","is_anonymous":true}', false);
select pg_temp.check((select count(*) = 0 from public.floor_elements), 'un móvil sin vincular no ve nada');
select pg_temp.expect_error($$ select public.create_restaurant('Pirata') $$, '%cuenta de gerente%');
select pg_temp.expect_error($$ select public.redeem_device_link('token-falso') $$, '%ya no es válido%');
select public.redeem_device_link(current_setting('tf.token'), 'Móvil de Carlos');
select pg_temp.check((select role from public.tf_my_restaurants()) = 'waiter', 'el móvil queda vinculado como camarero');
select pg_temp.check((select status from public.floor_elements where id = current_setting('tf.m1')::uuid) = 'free', 'B no pudo cambiar el estado de la mesa de A');

-- PIN validado en servidor, sin acceso al hash
select pg_temp.check((select full_name from public.verify_staff_pin(current_setting('tf.rid')::uuid, '1234')) = 'Carlos', 'PIN correcto identifica al camarero');
select pg_temp.check((select count(*) = 0 from public.verify_staff_pin(current_setting('tf.rid')::uuid, '0000')), 'PIN incorrecto no identifica a nadie');
select pg_temp.expect_error($$ select pin_hash from public.staff $$, '%permission denied%');
select pg_temp.expect_error($$ select public.set_staff_pin(current_setting('tf.carlos')::uuid, '9999') $$, '%Solo el gerente%');

-- Camarero: cambia estados pero no edita ni borra el plano
update public.floor_elements set status = 'occupied' where id = current_setting('tf.m1')::uuid;
select pg_temp.check((select status from public.floor_elements where id = current_setting('tf.m1')::uuid) = 'occupied', 'el camarero cambia el estado de la mesa');
select pg_temp.expect_error($$ update public.floor_elements set x_pct = 50 where id = current_setting('tf.m1')::uuid $$, '%Solo el gerente puede editar el plano%');
delete from public.floor_elements where id = current_setting('tf.m1')::uuid;
select pg_temp.check((select count(*) = 1 from public.floor_elements), 'el camarero no puede borrar mesas');
select pg_temp.expect_error($$ select * from public.create_temporary_link(current_setting('tf.rid')::uuid, 'waiter', 'x', 60) $$, '%Solo el gerente%');
select pg_temp.expect_error($$ select * from public.rotate_printed_link(current_setting('tf.rid')::uuid, 'waiter', true) $$, '%Solo el gerente%');
select pg_temp.expect_error($$ select * from public.get_printed_link(current_setting('tf.rid')::uuid, 'waiter') $$, '%Solo el gerente%');
select pg_temp.check((select device_link_id is not null from public.bound_devices), 'el dispositivo recuerda con qué QR se vinculó');
select pg_temp.check((select count(*) = 0 from public.device_links), 'el camarero no ve los enlaces de vinculación');

-- Comanda: 2 cañas + 1 bravas = 1270
insert into public.tickets (restaurant_id, table_id, waiter_staff_id)
values (current_setting('tf.rid')::uuid, current_setting('tf.m1')::uuid, current_setting('tf.carlos')::uuid);
select set_config('tf.ticket', (select id::text from public.tickets where status = 'open'), false);
insert into public.ticket_lines (restaurant_id, ticket_id, menu_item_id, name, price_cents, qty, station)
select current_setting('tf.rid')::uuid, current_setting('tf.ticket')::uuid, id, name, price_cents, case name when 'Caña' then 2 else 1 end, station
  from public.menu_items where restaurant_id = current_setting('tf.rid')::uuid;
select pg_temp.expect_error($$ insert into public.tickets (restaurant_id, table_id) values (current_setting('tf.rid')::uuid, current_setting('tf.m1')::uuid) $$, '%duplicate key%');
select pg_temp.expect_error($$ select public.checkout_table(current_setting('tf.m1')::uuid, 'card', 0, 1270, 0) $$, '%sin enviar%');
update public.ticket_lines set status = 'sent', sent_at = now() where ticket_id = current_setting('tf.ticket')::uuid;
select pg_temp.expect_error($$ update public.ticket_lines set qty = 9 where ticket_id = current_setting('tf.ticket')::uuid $$, '%ya se envió%');
update public.ticket_lines set status = 'ready', ready_at = now() where ticket_id = current_setting('tf.ticket')::uuid;

-- Carta: el camarero no la modifica
select pg_temp.expect_error($$ insert into public.menu_items (restaurant_id, name, category, price_cents, station) values (current_setting('tf.rid')::uuid, 'Gratis', 'drinks', 0, 'bar') $$, '%row-level security%');
update public.menu_items set price_cents = 1 where restaurant_id = current_setting('tf.rid')::uuid;
select pg_temp.check((select price_cents from public.menu_items where name = 'Caña') = 260, 'el camarero no puede cambiar precios');

-- El gerente no puede borrar una mesa con comanda abierta
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
select pg_temp.expect_error($$ delete from public.floor_elements where id = current_setting('tf.m1')::uuid $$, '%comanda abierta%');

-- Cobro (como camarero)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000d","is_anonymous":true}', false);
select pg_temp.expect_error($$ select public.checkout_table(current_setting('tf.m1')::uuid, 'card', 0, 1000, 0) $$, '%no cuadra%');
select pg_temp.expect_error($$ select public.checkout_table(current_setting('tf.m1')::uuid, 'card', 0, 1000, 270) $$, '%no cuadra%');
select pg_temp.expect_error($$ insert into public.payments (restaurant_id, shift_id, table_label, method, subtotal_cents, total_cents, card_cents) select restaurant_id, id, 'M1', 'card', 1, 1, 1 from public.shifts $$, '%row-level security%');
select public.checkout_table(current_setting('tf.m1')::uuid, 'mixed', 130, 1000, 400, current_setting('tf.carlos')::uuid);
select pg_temp.check((select total_cents = 1400 and subtotal_cents = 1270 and tip_cents = 130 from public.payments), 'pago registrado con subtotal calculado en servidor');
select pg_temp.check((select status from public.floor_elements where id = current_setting('tf.m1')::uuid) = 'cleaning', 'tras cobrar, la mesa queda por limpiar');
select pg_temp.check((select count(*) = 0 from public.tickets where status = 'open'), 'la comanda queda cerrada');

-- Fichajes
select public.clock_staff(current_setting('tf.carlos')::uuid, 'in');
select pg_temp.expect_error($$ select public.clock_staff(current_setting('tf.carlos')::uuid, 'in') $$, '%No se puede fichar%');
select public.clock_staff(current_setting('tf.carlos')::uuid, 'pause');
select public.clock_staff(current_setting('tf.carlos')::uuid, 'resume');
select pg_temp.check((select count(*) = 3 from public.time_entries), 'secuencia de fichaje válida');
select pg_temp.expect_error($$ insert into public.time_entries (restaurant_id, staff_id, action) values (current_setting('tf.rid')::uuid, current_setting('tf.carlos')::uuid, 'out') $$, '%row-level security%');

-- Cierre de turno
select pg_temp.expect_error($$ select public.close_shift(current_setting('tf.rid')::uuid, 'hours', '[]') $$, '%Solo el gerente%');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
select pg_temp.expect_error(format($$ select public.close_shift(current_setting('tf.rid')::uuid, 'hours', '[{"staffId":"%s","shareCents":100}]') $$, current_setting('tf.carlos')), '%no coincide%');
select public.close_shift(current_setting('tf.rid')::uuid, 'hours',
  format('[{"staffId":"%s","shareCents":130},{"staffId":"%s","shareCents":0}]', current_setting('tf.carlos'), current_setting('tf.marta'))::jsonb);
select pg_temp.check((select share_cents from public.tip_allocations) = 130, 'reparto de propinas guardado');
select pg_temp.check((select count(*) = 1 from public.shifts where closed_at is null and restaurant_id = current_setting('tf.rid')::uuid), 'se abre un turno nuevo');
select pg_temp.check((select count(*) = 0 from public.payments p join public.shifts s on s.id = p.shift_id where s.closed_at is null and s.restaurant_id = current_setting('tf.rid')::uuid), 'el turno nuevo empieza sin cobros');

-- Carta: el gerente cambia precios y quita productos sin alterar lo ya cobrado
update public.menu_items set price_cents = 300 where name = 'Caña';
select pg_temp.check((select price_cents from public.ticket_lines where name = 'Caña') = 260, 'cambiar el precio no altera lo ya pedido');
delete from public.menu_items where name = 'Caña';
select pg_temp.check((select menu_item_id is null and price_cents = 260 from public.ticket_lines where name = 'Caña'), 'quitar un producto conserva la línea con su precio');
select pg_temp.expect_error($$ insert into public.menu_items (restaurant_id, name, category, price_cents, station) values (current_setting('tf.rid')::uuid, 'BRAVAS', 'tapas', 100, 'kitchen') $$, '%duplicate key%');

-- Ahora sí se puede borrar la mesa
delete from public.floor_elements where id = current_setting('tf.m1')::uuid;
select pg_temp.check(not exists (select 1 from public.floor_elements where id = current_setting('tf.m1')::uuid), 'el gerente borra una mesa sin comanda abierta');

-- ── Renovación de QR y revocación ───────────────────────────────────────────
-- Renovar SIN desconectar: el papel viejo deja de valer, el móvil sigue funcionando.
select set_config('tf.token2', (select token from public.rotate_printed_link(current_setting('tf.rid')::uuid, 'waiter', false)), false);
select pg_temp.check((select count(*) = 1 from public.device_links where kind = 'printed' and role = 'waiter' and revoked_at is null), 'solo hay un QR impreso activo por rol');
select pg_temp.check((select count(*) = 1 from public.bound_devices where revoked_at is null), 'renovar sin desconectar mantiene los móviles vinculados');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000e","is_anonymous":true}', false);
select pg_temp.expect_error($$ select public.redeem_device_link(current_setting('tf.token')) $$, '%ya no es válido%');
select public.redeem_device_link(current_setting('tf.token2'), 'Móvil de Lucía');
select pg_temp.check((select role from public.tf_my_restaurants()) = 'waiter', 'el QR nuevo vincula');

-- Enlace temporal caducado
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
select set_config('tf.tmp', (select token from public.create_temporary_link(current_setting('tf.rid')::uuid, 'kitchen', 'Tablet nueva', 30)), false);
update public.device_links set expires_at = now() - interval '1 minute' where kind = 'temporary';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000f","is_anonymous":true}', false);
select pg_temp.expect_error($$ select public.redeem_device_link(current_setting('tf.tmp')) $$, '%caducado%');

-- Renovar Y desconectar: caen los móviles que entraron con cualquier QR impreso anterior de sala.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
select pg_temp.check(
  (select cardinality(revoked_device_ids) = 2 and cardinality(revoked_link_ids) = 1
     from public.rotate_printed_link(current_setting('tf.rid')::uuid, 'waiter', true)),
  'renovar y desconectar revoca el QR anterior y los 2 móviles que entraron con QR impresos');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000d","is_anonymous":true}', false);
select pg_temp.check((select count(*) = 0 from public.restaurants), 'un dispositivo revocado pierde el acceso');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000e","is_anonymous":true}', false);
select pg_temp.check((select count(*) = 0 from public.floor_elements), 'el otro móvil revocado tampoco ve el plano');

-- ── Sin sesión (anon) ───────────────────────────────────────────────────────
reset role;
set role anon;
select set_config('request.jwt.claims', '', false);
select pg_temp.expect_error($$ select * from public.restaurants $$, '%permission denied%');
select pg_temp.expect_error($$ select public.redeem_device_link('x') $$, '%permission denied%');
reset role;
\echo 'RLS/RPC: todos los tests pasan'
