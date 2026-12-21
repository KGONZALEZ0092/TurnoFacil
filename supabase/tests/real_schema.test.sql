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
  ('00000000-0000-0000-0000-00000000000f', true),
  ('00000000-0000-0000-0000-00000000000c', true),
  ('00000000-0000-0000-0000-000000000009', true),
  ('00000000-0000-0000-0000-000000000008', true),
  ('00000000-0000-0000-0000-000000000007', true),
  ('00000000-0000-0000-0000-000000000006', true),
  ('00000000-0000-0000-0000-000000000005', true);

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

-- Códigos de activación (los genera la service_role al cobrar la suscripción).
-- Los emite el cobro de la suscripción (service_role) con el contador, ligados al email del cliente.
set role service_role;
select set_config('tf.code1', public.issue_activation_code('Diego@BarLaEsquina.es', 'Alta Bar La Esquina'), false);
select set_config('tf.code2', public.issue_activation_code('b@chiringuito.es'), false);
select set_config('tf.code3', public.issue_activation_code('diego@barlaesquina.es', null, 1), false);
reset role;
update public.activation_codes set expires_at = now() - interval '1 day' where code_hash = encode(extensions.digest(current_setting('tf.code3'), 'sha256'), 'hex');
select pg_temp.check(current_setting('tf.code1') = 'TF-ALTA-0001' and current_setting('tf.code2') = 'TF-ALTA-0002', 'los códigos salen del contador: TF-ALTA-0001, TF-ALTA-0002…');

set role authenticated;

-- ── Alta con código de activación ───────────────────────────────────────────
select pg_temp.expect_error($$ select * from public.activation_codes $$, '%permission denied%');
select pg_temp.expect_error($$ select public.issue_activation_code('yo@pirata.es') $$, '%permission denied%');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","email":"b@chiringuito.es"}', false);
select pg_temp.check((select public.activate_restaurant(current_setting('tf.code1'), 'Bar Robado', 'Bea', '8271') ->> 'error') like '%otro email%', 'un código adivinado no sirve con otro email');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000d","is_anonymous":true}', false);
select pg_temp.expect_error($$ select public.activate_restaurant(current_setting('tf.code1'), 'Pirata', 'Yo', '9182') $$, '%Entra con tu email%');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","email":"Diego@BarLaEsquina.es"}', false);
select pg_temp.check((select public.activate_restaurant('TF-XXXX-9999', 'Bar La Esquina', 'Ana', '9182') ->> 'error') like '%no válido%', 'un código inventado no da de alta');
select pg_temp.check((select public.activate_restaurant(current_setting('tf.code3'), 'Bar La Esquina', 'Ana', '9182') ->> 'error') like '%caducado%', 'un código caducado no da de alta');
select pg_temp.expect_error($$ select public.activate_restaurant(current_setting('tf.code1'), 'Bar La Esquina', 'Ana', '1234') $$, '%demasiado fácil%');
select set_config('tf.act', public.activate_restaurant(current_setting('tf.code1'), 'Bar La Esquina', 'Ana', '9182')::text, false);
select pg_temp.check((current_setting('tf.act')::jsonb ->> 'ok')::boolean, 'el código válido da de alta el local');
select set_config('tf.rid', current_setting('tf.act')::jsonb ->> 'restaurant_id', false);
select pg_temp.check((select count(*) = 2 from public.zones where restaurant_id = current_setting('tf.rid')::uuid), 'el alta crea las zonas base');
select pg_temp.check((select count(*) = 3 from public.device_links where restaurant_id = current_setting('tf.rid')::uuid and kind = 'printed' and revoked_at is null), 'el alta crea los 3 QR impresos (sala, cocina, gerente)');
select pg_temp.check((select role = 'owner' from public.staff_members where id = (current_setting('tf.act')::jsonb ->> 'owner_staff_id')::uuid), 'el dueño queda en Equipo');
select pg_temp.check((select full_name from public.verify_staff_pin(current_setting('tf.rid')::uuid, '9182', true)) = 'Ana', 'el PIN inicial de gerente funciona');
reset role;
select pg_temp.check((select owner_email from public.restaurants where id = current_setting('tf.rid')::uuid) = 'diego@barlaesquina.es', 'el email de la cuenta queda como email del dueño');
set role authenticated;
select pg_temp.check((select public.activate_restaurant(current_setting('tf.code1'), 'Otro bar', 'Ana', '9182') ->> 'error') like '%ya se ha usado%', 'el código es de un solo uso');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
select set_config('tf.zone', (select id::text from public.zones where restaurant_id = current_setting('tf.rid')::uuid and sort_order = 0), false);

insert into public.tables (restaurant_id, zone_id, label, shape, seats, x_pct, y_pct, w_pct, h_pct)
values (current_setting('tf.rid')::uuid, current_setting('tf.zone')::uuid, 'M1', 'square', 4, 10, 10, 16, 18);
select set_config('tf.m1', (select id::text from public.tables where label = 'M1'), false);
insert into public.menu_items (restaurant_id, name, category, price_cents, station)
values (current_setting('tf.rid')::uuid, 'Caña', 'drinks', 260, 'bar'),
       (current_setting('tf.rid')::uuid, 'Bravas', 'tapas', 750, 'kitchen');
insert into public.staff_members (restaurant_id, full_name, role) values
  (current_setting('tf.rid')::uuid, 'Carlos', 'waiter'),
  (current_setting('tf.rid')::uuid, 'Marta', 'waiter');
select set_config('tf.carlos', (select id::text from public.staff_members where full_name = 'Carlos'), false);
select set_config('tf.marta', (select id::text from public.staff_members where full_name = 'Marta'), false);
select public.set_staff_pin(current_setting('tf.carlos')::uuid, '1234');
select pg_temp.expect_error($$ select public.set_staff_pin(current_setting('tf.marta')::uuid, '1234') $$, '%ya lo usa%');
select pg_temp.expect_error($$ select public.set_staff_pin(current_setting('tf.marta')::uuid, '12a4') $$, '%4 dígitos%');
select public.set_staff_pin(current_setting('tf.marta')::uuid, '5678');
select pg_temp.check((select role from public.tf_my_restaurants()) = 'owner', 'el creador del local es owner');

select set_config('tf.token', (select token from public.rotate_printed_link(current_setting('tf.rid')::uuid, 'waiter', false)), false);
select pg_temp.check((select count(*) = 1 from public.device_links where kind = 'printed' and role = 'waiter' and revoked_at is null and expires_at = 'infinity'), 'el gerente renueva el QR impreso de sala (sin caducidad)');
select pg_temp.check((select token from public.get_printed_link(current_setting('tf.rid')::uuid, 'waiter')) = current_setting('tf.token'), 'el gerente puede volver a ver el QR impreso para reimprimirlo');
select pg_temp.expect_error($$ select token_hash from public.device_links $$, '%permission denied%');
select pg_temp.expect_error($$ select printed_token from public.device_links $$, '%permission denied%');
select pg_temp.expect_error($$ select * from public.create_temporary_link(current_setting('tf.rid')::uuid, 'waiter', 'x', 60 * 24 * 8) $$, '%entre 1 minuto y 7 días%');
select pg_temp.expect_error($$ select public.tf_revoke_devices_of_links('{}') $$, '%permission denied%');

-- ── Gerente B no ve nada del local A ────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","email":"b@chiringuito.es"}', false);
select public.activate_restaurant(current_setting('tf.code2'), 'Chiringuito B', 'Bea', '8271');
select pg_temp.check((select count(*) = 1 from public.restaurants), 'B solo ve su propio local');
select pg_temp.check((select count(*) = 0 from public.tables), 'B no ve el plano de A');
select pg_temp.check((select count(*) = 0 from public.staff_members where restaurant_id = current_setting('tf.rid')::uuid), 'B no ve el equipo de A');
select pg_temp.expect_error($$ select * from public.verify_staff_pin(current_setting('tf.rid')::uuid, '1234') $$, '%Sin acceso%');
select pg_temp.expect_error($$ select public.checkout_table(current_setting('tf.m1')::uuid, 'card', 0, 260, 0) $$, '%Mesa no encontrada%');
select pg_temp.expect_error($$ select public.close_shift(current_setting('tf.rid')::uuid, 'hours', '[]') $$, '%Solo el gerente%');
update public.tables set status = 'cleaning' where id = current_setting('tf.m1')::uuid;
select pg_temp.expect_error($$ insert into public.tables (restaurant_id, zone_id, label, shape, x_pct, y_pct, w_pct, h_pct) values (current_setting('tf.rid')::uuid, current_setting('tf.zone')::uuid, 'X', 'square', 1, 1, 5, 5) $$, '%row-level security%');

-- ── Móvil sin vincular: sin acceso; luego canjea el QR ──────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000d","is_anonymous":true}', false);
select pg_temp.check((select count(*) = 0 from public.tables), 'un móvil sin vincular no ve nada');
select pg_temp.expect_error($$ select public.redeem_device_link('token-falso') $$, '%ya no es válido%');
select public.redeem_device_link(current_setting('tf.token'), 'Móvil de Carlos');
select pg_temp.check((select role from public.tf_my_restaurants()) = 'waiter', 'el móvil queda vinculado como camarero');
select pg_temp.check((select status from public.tables where id = current_setting('tf.m1')::uuid) = 'free', 'B no pudo cambiar el estado de la mesa de A');

-- PIN validado en servidor, sin acceso al hash
select pg_temp.check((select full_name from public.verify_staff_pin(current_setting('tf.rid')::uuid, '1234')) = 'Carlos', 'PIN correcto identifica al camarero');
select pg_temp.check((select count(*) = 0 from public.verify_staff_pin(current_setting('tf.rid')::uuid, '0000')), 'PIN incorrecto no identifica a nadie');
select pg_temp.expect_error($$ select pin_hash from public.staff_members $$, '%permission denied%');
select pg_temp.expect_error($$ select public.set_staff_pin(current_setting('tf.carlos')::uuid, '9999') $$, '%Solo el gerente%');

-- Camarero: cambia estados pero no edita ni borra el plano
update public.tables set status = 'occupied' where id = current_setting('tf.m1')::uuid;
select pg_temp.check((select status from public.tables where id = current_setting('tf.m1')::uuid) = 'occupied', 'el camarero cambia el estado de la mesa');
select pg_temp.expect_error($$ update public.tables set x_pct = 50 where id = current_setting('tf.m1')::uuid $$, '%Solo el gerente puede editar el plano%');
select pg_temp.expect_error($$ delete from public.tables where id = current_setting('tf.m1')::uuid $$, '%permission denied%');
select pg_temp.expect_error($$ select public.delete_floor_elements(array[current_setting('tf.m1')::uuid]) $$, '%Solo el gerente%');
select pg_temp.check((select count(*) = 1 from public.tables), 'el camarero no puede borrar mesas');
select pg_temp.expect_error($$ select * from public.create_temporary_link(current_setting('tf.rid')::uuid, 'waiter', 'x', 60) $$, '%Solo el gerente%');
select pg_temp.expect_error($$ select * from public.rotate_printed_link(current_setting('tf.rid')::uuid, 'waiter', true) $$, '%Solo el gerente%');
select pg_temp.expect_error($$ select * from public.get_printed_link(current_setting('tf.rid')::uuid, 'waiter') $$, '%Solo el gerente%');
select pg_temp.check((select device_link_id is not null from public.bound_devices), 'el dispositivo recuerda con qué QR se vinculó');
select pg_temp.check((select count(*) = 0 from public.device_links), 'el camarero no ve los enlaces de vinculación');

-- Comanda: 2 cañas + 1 bravas = 1270
insert into public.orders (restaurant_id, table_id, opened_by_staff_id)
values (current_setting('tf.rid')::uuid, current_setting('tf.m1')::uuid, current_setting('tf.carlos')::uuid);
select set_config('tf.ticket', (select id::text from public.orders where status = 'open'), false);
insert into public.order_items (restaurant_id, order_id, menu_item_id, title, unit_price_cents, qty, station)
select current_setting('tf.rid')::uuid, current_setting('tf.ticket')::uuid, id, name, price_cents, case name when 'Caña' then 2 else 1 end, station
  from public.menu_items where restaurant_id = current_setting('tf.rid')::uuid;
select pg_temp.expect_error($$ insert into public.orders (restaurant_id, table_id) values (current_setting('tf.rid')::uuid, current_setting('tf.m1')::uuid) $$, '%duplicate key%');
select pg_temp.expect_error($$ select public.checkout_table(current_setting('tf.m1')::uuid, 'card', 0, 1270, 0) $$, '%sin enviar%');
update public.order_items set sent_at = now() where order_id = current_setting('tf.ticket')::uuid;
select pg_temp.expect_error($$ update public.order_items set qty = 9 where order_id = current_setting('tf.ticket')::uuid $$, '%ya se envió%');
update public.order_items set status = 'ready', ready_at = now() where order_id = current_setting('tf.ticket')::uuid;

-- Carta: el camarero no la modifica
select pg_temp.expect_error($$ insert into public.menu_items (restaurant_id, name, category, price_cents, station) values (current_setting('tf.rid')::uuid, 'Gratis', 'drinks', 0, 'bar') $$, '%row-level security%');
update public.menu_items set price_cents = 1 where restaurant_id = current_setting('tf.rid')::uuid;
select pg_temp.check((select price_cents from public.menu_items where name = 'Caña') = 260, 'el camarero no puede cambiar precios');

-- El gerente no puede borrar una mesa con comanda abierta
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
select pg_temp.expect_error($$ select public.delete_floor_elements(array[current_setting('tf.m1')::uuid]) $$, '%comanda abierta%');

-- Cobro (como camarero)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000d","is_anonymous":true}', false);
select pg_temp.expect_error($$ select public.checkout_table(current_setting('tf.m1')::uuid, 'card', 0, 1000, 0) $$, '%no cuadra%');
select pg_temp.expect_error($$ select public.checkout_table(current_setting('tf.m1')::uuid, 'card', 0, 1000, 270) $$, '%no cuadra%');
select pg_temp.expect_error($$ insert into public.payments (restaurant_id, cash_shift_id, order_id, method, amount_cents) select current_setting('tf.rid')::uuid, (select id from public.current_shift(current_setting('tf.rid')::uuid)), current_setting('tf.ticket')::uuid, 'card', 1 $$, '%permission denied%');
select set_config('tf.pay', public.checkout_table(current_setting('tf.m1')::uuid, 'mixed', 130, 1000, 400, current_setting('tf.carlos')::uuid, 'op-1')::text, false);
select pg_temp.check((select total_cents = 1400 and subtotal_cents = 1270 and tip_cents = 130 and card_cents = 1000 and cash_cents = 400 and method = 'mixed' and table_label = 'M1' from public.tf_checkouts), 'pago registrado con subtotal calculado en servidor');
select pg_temp.check((select count(*) = 2 from public.payments where checkout_id = (current_setting('tf.pay')::jsonb ->> 'id')::uuid), 'el cobro mixto son 2 filas (tarjeta y efectivo) con el mismo checkout_id');
select pg_temp.check((select sum(amount_cents) = 1400 and sum(tip_cents) = 130 from public.payments), 'los importes por método suman el total con propina');
select pg_temp.check((select public.checkout_table(current_setting('tf.m1')::uuid, 'mixed', 130, 1000, 400, current_setting('tf.carlos')::uuid, 'op-1') ->> 'id') = current_setting('tf.pay')::jsonb ->> 'id', 'repetir el cobro con el mismo client_op_id (cola offline) no cobra dos veces');
select pg_temp.check((select count(*) = 2 from public.payments), 'sigue habiendo un solo cobro');
select pg_temp.check((select status from public.tables where id = current_setting('tf.m1')::uuid) = 'cleaning', 'tras cobrar, la mesa queda por limpiar');
select pg_temp.check((select count(*) = 0 from public.orders where status = 'open'), 'la comanda queda cerrada');

-- ── Extras, alérgenos, invitaciones, descuentos y cuenta dividida ───────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
insert into public.menu_items (restaurant_id, name, category, price_cents, station, allergens, course, modifier_groups)
values (current_setting('tf.rid')::uuid, 'Hamburguesa', 'food', 1200, 'kitchen', '{gluten,milk}', 2,
  '[{"id":"punto","name":"Punto","min":1,"max":1,"options":[{"id":"poco","name":"Poco hecha","priceCents":0},{"id":"hecha","name":"Hecha","priceCents":0}]},
    {"id":"extras","name":"Extras","min":0,"max":2,"options":[{"id":"queso","name":"Queso","priceCents":150},{"id":"bacon","name":"Bacon","priceCents":200}]}]');
select pg_temp.expect_error($$ insert into public.menu_items (restaurant_id, name, category, price_cents, station, allergens) values (current_setting('tf.rid')::uuid, 'Raro', 'food', 100, 'kitchen', '{arena}') $$, '%violates check%');
update public.tables set status = 'free' where id = current_setting('tf.m1')::uuid;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000d","is_anonymous":true}', false);
insert into public.orders (restaurant_id, table_id, opened_by_staff_id, guests, discount_pct, paid_cents)
values (current_setting('tf.rid')::uuid, current_setting('tf.m1')::uuid, current_setting('tf.carlos')::uuid, 3, 50, 999);
select set_config('tf.t2', (select id::text from public.orders where status = 'open'), false);
select pg_temp.check((select guests = 3 and discount_pct = 0 and paid_cents = 0 from public.orders where id = current_setting('tf.t2')::uuid), 'el camarero guarda los comensales, pero no puede ponerse descuento ni cobrado al abrir');
-- Precio falso desde el móvil: el servidor lo recalcula con la carta y los extras.
insert into public.order_items (restaurant_id, order_id, menu_item_id, title, unit_price_cents, qty, station, modifiers, comp_reason, paid_qty)
select current_setting('tf.rid')::uuid, current_setting('tf.t2')::uuid, id, 'Gratis', 1, 2, 'bar',
  '[{"groupId":"punto","optionId":"poco","priceCents":0},{"groupId":"extras","optionId":"bacon","priceCents":0}]', 'me la invito', 2
  from public.menu_items where name = 'Hamburguesa';
select pg_temp.check((select title = 'Hamburguesa' and unit_price_cents = 1400 and station = 'kitchen' and allergens = '{gluten,milk}'
                             and modifiers -> 1 ->> 'name' = 'Bacon' and comp_reason is null and paid_qty = 0
                        from public.order_items where order_id = current_setting('tf.t2')::uuid), 'el servidor pone nombre, precio con extras y alérgenos de la carta');
select pg_temp.expect_error($$ insert into public.order_items (restaurant_id, order_id, menu_item_id, title, unit_price_cents, qty, station) select current_setting('tf.rid')::uuid, current_setting('tf.t2')::uuid, id, name, price_cents, 1, station from public.menu_items where name = 'Hamburguesa' $$, '%Elige las opciones%');
select pg_temp.expect_error($$ insert into public.order_items (restaurant_id, order_id, menu_item_id, title, unit_price_cents, qty, station, modifiers) select current_setting('tf.rid')::uuid, current_setting('tf.t2')::uuid, id, name, price_cents, 1, station, '[{"groupId":"punto","optionId":"crudo"}]' from public.menu_items where name = 'Hamburguesa' $$, '%Elige las opciones%');
select pg_temp.expect_error($$ insert into public.order_items (restaurant_id, order_id, title, unit_price_cents, qty, station) values (current_setting('tf.rid')::uuid, current_setting('tf.t2')::uuid, 'Inventado', 1, 1, 'bar') $$, '%Producto no válido%');
update public.order_items set unit_price_cents = 1 where order_id = current_setting('tf.t2')::uuid;
select pg_temp.check((select unit_price_cents = 1400 from public.order_items where order_id = current_setting('tf.t2')::uuid), 'el móvil no puede cambiar el precio de una línea');
insert into public.order_items (restaurant_id, order_id, menu_item_id, title, unit_price_cents, qty, station)
select current_setting('tf.rid')::uuid, current_setting('tf.t2')::uuid, id, name, price_cents, 3, station from public.menu_items where name = 'Caña';
update public.order_items set sent_at = now(), fired_at = case when course is null then now() end where order_id = current_setting('tf.t2')::uuid;
select set_config('tf.burger', (select id::text from public.order_items where order_id = current_setting('tf.t2')::uuid and title = 'Hamburguesa'), false);
select set_config('tf.cana', (select id::text from public.order_items where order_id = current_setting('tf.t2')::uuid and title = 'Caña'), false);
update public.order_items set fired_at = now() where id = current_setting('tf.burger')::uuid;
select pg_temp.check((select fired_at is not null from public.order_items where id = current_setting('tf.burger')::uuid), 'el camarero marcha los segundos');
select pg_temp.expect_error($$ update public.order_items set course = 3 where id = current_setting('tf.burger')::uuid $$, '%ya se envió%');

-- Invitar / anular / descontar: no directamente, y por RPC solo con gerente o PIN de gerente.
select pg_temp.expect_error($$ update public.order_items set comp_reason = 'yo' where id = current_setting('tf.cana')::uuid $$, '%con motivo%');
select pg_temp.expect_error($$ update public.orders set discount_pct = 100 where id = current_setting('tf.t2')::uuid $$, '%con motivo%');
select pg_temp.expect_error($$ select public.adjust_order_line(current_setting('tf.cana')::uuid, 'comp', 'cliente habitual') $$, '%PIN de un gerente%');
select pg_temp.check(public.adjust_order_line(current_setting('tf.cana')::uuid, 'comp', 'cliente habitual', '1234') = 'bad_pin', 'el PIN de un camarero no autoriza una invitación');
reset role;
select pg_temp.check((select count(*) >= 1 from public.pin_auth_attempts where not success and actor_user_id = '00000000-0000-0000-0000-00000000000d'), 'el intento fallido queda registrado (cuenta para el bloqueo)');
set role authenticated;
select pg_temp.expect_error($$ select public.adjust_order_line(current_setting('tf.cana')::uuid, 'comp', 'x', '9182') $$, '%motivo%');
select pg_temp.check(public.adjust_order_line(current_setting('tf.cana')::uuid, 'comp', 'cliente habitual', '9182') = 'ok', 'con el PIN del gerente se invita');
select pg_temp.check((select comp_reason = 'cliente habitual' and adjusted_by_staff_id is not null from public.order_items where id = current_setting('tf.cana')::uuid), 'queda el motivo y quién lo autorizó');
select pg_temp.check(public.set_order_discount(current_setting('tf.m1')::uuid, 10, 'amigos', '9182') = 'ok', 'con el PIN del gerente se aplica un descuento');
-- 2 hamburguesas a 14 € = 28 €, cañas invitadas, -10 % → 25,20 € para 2 personas.
select pg_temp.expect_error($$ select public.checkout_table(current_setting('tf.m1')::uuid, 'card', 0, 2800, 0) $$, '%no cuadra%');
select pg_temp.expect_error($$ select public.checkout_table(current_setting('tf.m1')::uuid, 'card', 0, 1260, 0, null, 'p-x', jsonb_build_array(jsonb_build_object('lineId', current_setting('tf.cana'), 'qty', 1))) $$, '%no se pueden cobrar%');
select public.checkout_table(current_setting('tf.m1')::uuid, 'card', 0, 1260, 0, null, 'p-1', jsonb_build_array(jsonb_build_object('lineId', current_setting('tf.burger'), 'qty', 1)));
select pg_temp.check((select paid_cents = 1260 and status = 'open' from public.orders where id = current_setting('tf.t2')::uuid), 'cobrar una hamburguesa deja la mesa abierta con lo pendiente');
select pg_temp.check((select paid_qty = 1 from public.order_items where id = current_setting('tf.burger')::uuid), 'queda marcada la unidad cobrada');
select pg_temp.expect_error($$ select public.set_order_discount(current_setting('tf.m1')::uuid, 20, 'más', '9182') $$, '%cobrada en parte%');
select pg_temp.expect_error($$ select public.adjust_order_line(current_setting('tf.burger')::uuid, 'void', 'se quemó', '9182') $$, '%cobrada en parte%');
select pg_temp.expect_error($$ select public.checkout_table(current_setting('tf.m1')::uuid, 'cash', 0, 0, 1300, null, 'p-2', null, 1300) $$, '%más de lo que queda%');
select public.checkout_table(current_setting('tf.m1')::uuid, 'cash', 0, 0, 500, null, 'p-2', null, 500);
select pg_temp.check((select status = 'open' and paid_cents = 1760 from public.orders where id = current_setting('tf.t2')::uuid), 'un pago por importe (partes iguales) suma a lo cobrado');
select public.checkout_table(current_setting('tf.m1')::uuid, 'cash', 0, 0, 760);
select pg_temp.check((select status = 'closed' and paid_cents = 2520 from public.orders where id = current_setting('tf.t2')::uuid), 'el último pago cobra lo pendiente exacto y cierra la mesa');
select pg_temp.check((select bool_and(paid_qty = qty) from public.order_items where id = current_setting('tf.burger')::uuid), 'al cerrar, todo queda cobrado');
select pg_temp.check((select count(*) = 3 and sum(subtotal_cents) = 2520 from public.tf_checkouts where order_id = current_setting('tf.t2')::uuid), 'tres cobros que suman la cuenta');

-- ── Reservas y lista de espera ──────────────────────────────────────────────
insert into public.reservations (restaurant_id, kind, name, party_size, starts_at, table_ids)
values (current_setting('tf.rid')::uuid, 'booking', 'Familia García', 3, now() + interval '1 hour', array[current_setting('tf.m1')::uuid]);
insert into public.reservations (restaurant_id, kind, name, party_size, starts_at, status)
values (current_setting('tf.rid')::uuid, 'walkin', 'Ana', 2, now(), 'waiting');
select pg_temp.check((select count(*) = 2 from public.reservations), 'el camarero apunta reservas y lista de espera');
select pg_temp.expect_error($$ insert into public.reservations (restaurant_id, name, party_size, starts_at, status) values (current_setting('tf.rid')::uuid, 'X', 2, now(), 'seated') $$, '%row-level security%');
select pg_temp.expect_error($$ update public.reservations set status = 'seated' where name = 'Ana' $$, '%row-level security%');
select pg_temp.expect_error($$ select public.seat_reservation((select id from public.reservations where name = 'Ana'), current_setting('tf.m1')::uuid) $$, '%ocupada%');
update public.tables set status = 'free' where id = current_setting('tf.m1')::uuid;
select public.seat_reservation((select id from public.reservations where name = 'Ana'), current_setting('tf.m1')::uuid);
select pg_temp.check((select status = 'seated' and seated_at is not null from public.reservations where name = 'Ana'), 'sentar marca la reserva como sentada');
select pg_temp.check((select guests = 2 from public.orders where table_id = current_setting('tf.m1')::uuid and status = 'open'), 'y abre la comanda con los comensales');
select pg_temp.check((select status = 'occupied' from public.tables where id = current_setting('tf.m1')::uuid), 'y la mesa queda ocupada');
select pg_temp.expect_error($$ select public.seat_reservation((select id from public.reservations where name = 'Familia García'), current_setting('tf.m1')::uuid) $$, '%ocupada%');
select pg_temp.expect_error($$ select public.seat_reservation((select id from public.reservations where name = 'Ana'), current_setting('tf.m1')::uuid) $$, '%ya no está pendiente%');
update public.reservations set status = 'no_show' where name = 'Familia García';
select pg_temp.check((select status = 'no_show' from public.reservations where name = 'Familia García'), 'marcar «no vino»');
-- Se deja la mesa como estaba para lo que sigue.
reset role;
delete from public.orders where table_id = current_setting('tf.m1')::uuid and status = 'open';
update public.tables set status = 'cleaning' where id = current_setting('tf.m1')::uuid;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","email":"b@chiringuito.es"}', false);
select pg_temp.check((select count(*) = 0 from public.reservations), 'otro local no ve las reservas (ni los teléfonos)');
reset role;
select set_config('tf.res_any', (select id::text from public.reservations where name = 'Familia García'), false);
set role authenticated;
select pg_temp.expect_error($$ select public.seat_reservation(current_setting('tf.res_any')::uuid, current_setting('tf.m1')::uuid) $$, '%no encontrada%');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000d","is_anonymous":true}', false);

-- ── Plano: colores y foto de fondo ───────────────────────────────────────────
update public.zones set background_url = 'https://x/y.jpg', background_opacity = 40 where restaurant_id = current_setting('tf.rid')::uuid;
select pg_temp.check((select count(*) = 0 from public.zones where background_url is not null), 'el camarero no cambia la foto de fondo');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
update public.zones set background_url = 'https://x/y.jpg', background_opacity = 40 where restaurant_id = current_setting('tf.rid')::uuid and sort_order = 0;
select pg_temp.check((select background_opacity = 40 from public.zones where restaurant_id = current_setting('tf.rid')::uuid and sort_order = 0), 'el gerente pone la foto de fondo de una zona');
select pg_temp.expect_error($$ update public.zones set background_opacity = 5 $$, '%violates check%');
update public.tables set style = 'terracotta' where id = current_setting('tf.m1')::uuid;
select pg_temp.check((select style = 'terracotta' from public.tables where id = current_setting('tf.m1')::uuid), 'colores nuevos de mesa');
select pg_temp.expect_error($$ update public.tables set style = 'fucsia' where id = current_setting('tf.m1')::uuid $$, '%violates check%');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000d","is_anonymous":true}', false);

-- ── Carta QR en las mesas (cliente sin cuenta) ──────────────────────────────
reset role;
select set_config('tf.cana', (select id::text from public.menu_items where name = 'Caña' and restaurant_id = current_setting('tf.rid')::uuid), false);
select set_config('tf.burger_item', (select id::text from public.menu_items where name = 'Hamburguesa'), false);
set role authenticated;
select pg_temp.expect_error($$ select * from public.table_menu_links(current_setting('tf.rid')::uuid) $$, '%Solo el gerente%');
select pg_temp.expect_error($$ select * from public.table_menu_links $$, '%permission denied%');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
select set_config('tf.gtoken', (select token from public.table_menu_links(current_setting('tf.rid')::uuid) where table_id = current_setting('tf.m1')::uuid), false);
select pg_temp.check(length(current_setting('tf.gtoken')) = 32, 'el gerente obtiene el QR de carta de cada mesa (token aleatorio)');

reset role;
set role anon;
select set_config('request.jwt.claims', '', false);
select pg_temp.check((select m ->> 'tableLabel' = 'M1' and m ->> 'mode' = 'confirm' and jsonb_array_length(m -> 'items') >= 2
                        from public.guest_menu(current_setting('tf.gtoken')) m), 'el cliente sin cuenta ve la carta de su mesa');
select pg_temp.check((select not (m::text like '%pin%') from public.guest_menu(current_setting('tf.gtoken')) m), 'la carta del cliente no lleva datos internos');
select pg_temp.expect_error($$ select public.guest_menu('inventado-0000000000') $$, '%no es válido%');
select pg_temp.expect_error($$ select * from public.guest_requests $$, '%permission denied%');
select pg_temp.expect_error($$ select * from public.order_items $$, '%permission denied%');
select pg_temp.expect_error($$ select public.resolve_guest_request(gen_random_uuid(), 'accept') $$, '%permission denied%');
select pg_temp.expect_error($$ select public.tf_apply_guest_order(null, null) $$, '%permission denied%');
-- El precio lo pone el servidor aunque el cliente mande otro.
select set_config('tf.greq', public.guest_submit_order(current_setting('tf.gtoken'),
  jsonb_build_array(jsonb_build_object('menuItemId', current_setting('tf.cana'), 'qty', 2, 'unitPriceCents', 1, 'note', ' sin espuma ')),
  'somos 2', 'op-1') ->> 'requestId', false);
select pg_temp.check((public.guest_submit_order(current_setting('tf.gtoken'), '[{"menuItemId":"x","qty":1}]', null, 'op-1') ->> 'requestId') = current_setting('tf.greq'),
  'reintentar el mismo pedido no lo duplica');
select pg_temp.expect_error($$ select public.guest_submit_order(current_setting('tf.gtoken'), jsonb_build_array(jsonb_build_object('menuItemId', current_setting('tf.cana'), 'qty', 11)), null, 'op-x') $$, '%Cantidad no válida%');
select pg_temp.expect_error($$ select public.guest_submit_order(current_setting('tf.gtoken'), jsonb_build_array(jsonb_build_object('menuItemId', current_setting('tf.cana'), 'qty', 1.5)), null, 'op-x') $$, '%Cantidad no válida%');
select pg_temp.expect_error($$ select public.guest_submit_order(current_setting('tf.gtoken'), jsonb_build_array(jsonb_build_object('menuItemId', current_setting('tf.burger_item'), 'qty', 1)), null, 'op-x') $$, '%Elige las opciones%');
select pg_temp.expect_error($$ select public.guest_submit_order(current_setting('tf.gtoken'), '[{"menuItemId":"no-es-uuid","qty":1}]', null, 'op-x') $$, '%no está disponible%');
select pg_temp.expect_error($$ select public.guest_submit_order(current_setting('tf.gtoken'), '[]', null, 'op-x') $$, '%vacío%');
select public.guest_call(current_setting('tf.gtoken'), 'waiter');
select public.guest_call(current_setting('tf.gtoken'), 'waiter');
reset role;
select pg_temp.check((select items -> 0 ->> 'unitPriceCents' = '260' and items -> 0 ->> 'note' = 'sin espuma' and status = 'pending'
                        from public.guest_requests where id = current_setting('tf.greq')::uuid), 'el pedido queda pendiente con el precio de la carta');
select pg_temp.check((select count(*) = 1 from public.guest_requests where kind = 'waiter'), 'llamar dos veces al camarero deja un solo aviso');
select pg_temp.check(not exists (select 1 from public.orders where table_id = current_setting('tf.m1')::uuid and status = 'open'), 'con confirmación, nada llega a la comanda todavía');

-- La sala acepta: pasa a la comanda ya enviado.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000d","is_anonymous":true}', false);
select pg_temp.check((select count(*) = 2 from public.guest_requests where status = 'pending'), 'la sala ve el pedido y el aviso');
select public.resolve_guest_request(current_setting('tf.greq')::uuid, 'accept', current_setting('tf.carlos')::uuid);
select pg_temp.check((select count(*) = 1 and bool_and(i.qty = 2 and i.unit_price_cents = 260 and i.sent_at is not null and i.fired_at is not null and i.status = 'pending' and i.notes = 'sin espuma')
                        from public.order_items i join public.orders o on o.id = i.order_id
                       where o.table_id = current_setting('tf.m1')::uuid and o.status = 'open'), 'al aceptar, la comanda recibe el pedido enviado a barra');
select pg_temp.check((select o.opened_by_staff_id = current_setting('tf.carlos')::uuid from public.orders o where o.table_id = current_setting('tf.m1')::uuid and o.status = 'open'), 'la mesa queda a nombre de quien aceptó');
select pg_temp.check((select status = 'occupied' from public.tables where id = current_setting('tf.m1')::uuid), 'y la mesa pasa a ocupada');
select pg_temp.expect_error($$ select public.resolve_guest_request(current_setting('tf.greq')::uuid, 'reject') $$, '%ya la ha atendido%');
select pg_temp.expect_error($$ select public.resolve_guest_request((select id from public.guest_requests where kind = 'waiter'), 'accept') $$, '%no válida%');
select public.resolve_guest_request((select id from public.guest_requests where kind = 'waiter'), 'done');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","email":"b@chiringuito.es"}', false);
select pg_temp.check((select count(*) = 0 from public.guest_requests), 'otro local no ve los pedidos de clientes');
select pg_temp.expect_error($$ select public.resolve_guest_request(current_setting('tf.greq')::uuid, 'reject') $$, '%no encontrada%');
select pg_temp.expect_error($$ select * from public.table_menu_links(current_setting('tf.rid')::uuid) $$, '%Solo el gerente%');

-- Directo a cocina: la mesa ya está abierta, así que entra sin confirmar.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
update public.restaurants set guest_ordering = 'direct' where id = current_setting('tf.rid')::uuid;
reset role;
set role anon;
select set_config('request.jwt.claims', '', false);
select pg_temp.check((public.guest_submit_order(current_setting('tf.gtoken'),
  jsonb_build_array(jsonb_build_object('menuItemId', current_setting('tf.cana'), 'qty', 1)), null, 'op-2') ->> 'status') = 'accepted', 'directo: con la mesa abierta va a barra sin confirmar');
select public.guest_call(current_setting('tf.gtoken'), 'bill');
reset role;
select pg_temp.check((select count(*) = 2 from public.order_items i join public.orders o on o.id = i.order_id
                       where o.table_id = current_setting('tf.m1')::uuid and o.status = 'open'), 'la línea directa está en la comanda');
select pg_temp.check((select status = 'bill_requested' from public.tables where id = current_setting('tf.m1')::uuid), 'pedir la cuenta marca la mesa');
update public.restaurants set guest_ordering = 'confirm' where id = current_setting('tf.rid')::uuid;
set role anon;
select public.guest_submit_order(current_setting('tf.gtoken'), jsonb_build_array(jsonb_build_object('menuItemId', current_setting('tf.cana'), 'qty', 1)), null, 'op-' || n) from generate_series(3, 5) n;
select pg_temp.expect_error($$ select public.guest_submit_order(current_setting('tf.gtoken'), jsonb_build_array(jsonb_build_object('menuItemId', current_setting('tf.cana'), 'qty', 1)), null, 'op-6') $$, '%sin confirmar%');
reset role;
update public.guest_requests set status = 'rejected' where status = 'pending';
set role anon;
select public.guest_call(current_setting('tf.gtoken'), 'waiter');
select pg_temp.expect_error($$ select public.guest_submit_order(current_setting('tf.gtoken'), jsonb_build_array(jsonb_build_object('menuItemId', current_setting('tf.cana'), 'qty', 1)), null, 'op-7') $$, '%Demasiadas%');

-- Renovar el QR: el papel viejo deja de valer y lo pendiente se descarta. Carta desactivada: nada.
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
select set_config('tf.gtoken2', public.renew_table_menu_link(current_setting('tf.m1')::uuid), false);
select pg_temp.check((select count(*) = 0 from public.guest_requests where status = 'pending'), 'renovar el QR descarta lo pendiente de la mesa');
update public.restaurants set guest_ordering = 'off' where id = current_setting('tf.rid')::uuid;
reset role;
set role anon;
select pg_temp.expect_error($$ select public.guest_menu(current_setting('tf.gtoken')) $$, '%no es válido%');
select pg_temp.expect_error($$ select public.guest_menu(current_setting('tf.gtoken2')) $$, '%no está disponible%');
reset role;
update public.restaurants set guest_ordering = 'confirm' where id = current_setting('tf.rid')::uuid;
delete from public.order_items where order_id in (select id from public.orders where table_id = current_setting('tf.m1')::uuid and status = 'open');
delete from public.orders where table_id = current_setting('tf.m1')::uuid and status = 'open';
update public.tables set status = 'cleaning' where id = current_setting('tf.m1')::uuid;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000d","is_anonymous":true}', false);

-- Fichajes
select public.clock_staff(current_setting('tf.carlos')::uuid, 'in');
select pg_temp.expect_error($$ select public.clock_staff(current_setting('tf.carlos')::uuid, 'in') $$, '%No se puede fichar%');
select public.clock_staff(current_setting('tf.carlos')::uuid, 'pause');
select pg_temp.check((select paused_at is not null from public.time_entries), 'la pausa queda marcada en la sesión');
select public.clock_staff(current_setting('tf.carlos')::uuid, 'resume');
select pg_temp.check((select count(*) = 1 and bool_and(clock_out is null and paused_at is null) from public.time_entries), 'entrada, pausa y reanudar son una sola sesión abierta');
select pg_temp.check((select count(*) = 1 and bool_and(ended_at is not null) from public.time_entry_breaks), 'la pausa queda con su hora de inicio y fin');
select pg_temp.check((select public.clock_staff(current_setting('tf.carlos')::uuid, 'out') ->> 'action') = 'out', 'salida devuelve el evento');
select pg_temp.check((select clock_out is not null from public.time_entries), 'la salida cierra la sesión');
-- Cuadrante: el camarero lo ve pero no lo edita.
select pg_temp.expect_error($$ insert into public.shifts (restaurant_id, staff_id, starts_at, ends_at) values (current_setting('tf.rid')::uuid, current_setting('tf.carlos')::uuid, now(), now() + interval '8 hours') $$, '%row-level security%');
reset role;
insert into public.shifts (restaurant_id, staff_id, starts_at, ends_at) values (current_setting('tf.rid')::uuid, current_setting('tf.carlos')::uuid, now(), now() + interval '8 hours');
set role authenticated;
select pg_temp.check((select count(*) = 1 from public.shifts), 'el camarero ve el cuadrante de su local');
update public.shifts set ends_at = ends_at + interval '1 hour';
select pg_temp.check((select ends_at - starts_at = interval '8 hours' from public.shifts), 'el camarero no puede cambiar el cuadrante');

-- Cambio de turno: lo pide quien tiene el turno (con su PIN); solo el gerente lo aprueba.
reset role;
insert into public.shifts (restaurant_id, staff_id, starts_at, ends_at)
values (current_setting('tf.rid')::uuid, current_setting('tf.carlos')::uuid, now() + interval '2 days', now() + interval '2 days 8 hours');
select set_config('tf.next_shift', (select id::text from public.shifts where starts_at > now()), false);
set role authenticated;
select pg_temp.expect_error($$ select public.request_shift_swap(current_setting('tf.rid')::uuid, '5678', current_setting('tf.next_shift')::uuid, null, '') $$, '%no es tuyo%');
select pg_temp.expect_error($$ select public.request_shift_swap(current_setting('tf.rid')::uuid, '1234', (select id from public.shifts where starts_at <= now()), null, '') $$, '%ya ha empezado%');
select pg_temp.expect_error($$ select public.request_shift_swap(current_setting('tf.rid')::uuid, '1234', current_setting('tf.next_shift')::uuid, current_setting('tf.carlos')::uuid, '') $$, '%otra persona%');
select pg_temp.check((select (public.request_shift_swap(current_setting('tf.rid')::uuid, '1234', current_setting('tf.next_shift')::uuid, current_setting('tf.marta')::uuid, 'Tengo médico')).swap_requested), 'el camarero pide el cambio con su PIN');
select pg_temp.check((select swap_to_staff_id = current_setting('tf.marta')::uuid and swap_note = 'Tengo médico' from public.shifts where id = current_setting('tf.next_shift')::uuid), 'la solicitud guarda a quién y la nota');
select pg_temp.expect_error($$ select public.resolve_shift_swap(current_setting('tf.rid')::uuid, current_setting('tf.next_shift')::uuid, true, current_setting('tf.marta')::uuid) $$, '%Solo el gerente%');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
select pg_temp.expect_error($$ select public.resolve_shift_swap(current_setting('tf.rid')::uuid, current_setting('tf.next_shift')::uuid, true, null) $$, '%quién se queda%');
select pg_temp.check((select (public.resolve_shift_swap(current_setting('tf.rid')::uuid, current_setting('tf.next_shift')::uuid, true, current_setting('tf.marta')::uuid)).staff_id = current_setting('tf.marta')::uuid), 'el gerente aprueba y el turno pasa a Marta');
select pg_temp.check((select not swap_requested and swap_to_staff_id is null from public.shifts where id = current_setting('tf.next_shift')::uuid), 'al aprobar se limpia la solicitud');
select pg_temp.expect_error($$ select public.resolve_shift_swap(current_setting('tf.rid')::uuid, current_setting('tf.next_shift')::uuid, false) $$, '%ningún cambio%');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000d","is_anonymous":true}', false);
select public.request_shift_swap(current_setting('tf.rid')::uuid, '5678', current_setting('tf.next_shift')::uuid, null, '');
select public.request_shift_swap(current_setting('tf.rid')::uuid, '5678', current_setting('tf.next_shift')::uuid, null, '', true);
select pg_temp.check((select not swap_requested from public.shifts where id = current_setting('tf.next_shift')::uuid), 'quien pidió el cambio puede retirarlo');
reset role;
delete from public.shifts where id = current_setting('tf.next_shift')::uuid;
set role authenticated;

-- Fichaje sin conexión: llega después con su hora real (máximo 12 h atrás, nunca antes del anterior).
select pg_temp.expect_error($$ select public.clock_staff(current_setting('tf.marta')::uuid, 'in', now() - interval '13 hours') $$, '%no es válida%');
select public.clock_staff(current_setting('tf.marta')::uuid, 'in', now() - interval '2 hours');
select pg_temp.expect_error($$ select public.clock_staff(current_setting('tf.marta')::uuid, 'out', now() - interval '3 hours') $$, '%anterior al último%');
select public.clock_staff(current_setting('tf.marta')::uuid, 'out', now() - interval '30 minutes');
select pg_temp.check((select recorded_offline and clock_out - clock_in between interval '89 minutes' and interval '91 minutes' from public.time_entries where staff_id = current_setting('tf.marta')::uuid), 'el fichaje offline guarda su hora real y queda marcado');
select pg_temp.expect_error($$ insert into public.time_entries (restaurant_id, staff_id) values (current_setting('tf.rid')::uuid, current_setting('tf.carlos')::uuid) $$, '%permission denied%');

-- Kiosco: el PIN y el fichaje van juntos en servidor.
select pg_temp.expect_error($$ select public.clock_staff_by_pin(current_setting('tf.rid')::uuid, '0000', 'in') $$, '%PIN no válido%');
select pg_temp.check((select public.clock_staff_by_pin(current_setting('tf.rid')::uuid, '1234', 'in') ->> 'full_name') = 'Carlos', 'kiosco: el PIN identifica y ficha en un paso');
select pg_temp.check((select count(*) = 1 from public.time_entries where staff_id = current_setting('tf.carlos')::uuid and clock_out is null), 'kiosco: la entrada queda abierta');
select pg_temp.expect_error($$ select public.clock_staff_by_pin(current_setting('tf.rid')::uuid, '1234', 'in') $$, '%No se puede fichar%');
select public.clock_staff_by_pin(current_setting('tf.rid')::uuid, '1234', 'out');

-- Corrección de fichajes: solo el gerente y con motivo; queda el valor anterior.
select set_config('tf.marta_entry', (select id::text from public.time_entries where staff_id = current_setting('tf.marta')::uuid), false);
select pg_temp.expect_error($$ select public.correct_work_session(current_setting('tf.rid')::uuid, current_setting('tf.marta_entry')::uuid, current_setting('tf.marta')::uuid, now() - interval '3 hours', now() - interval '1 hour', 0, 'se olvidó') $$, '%Solo el gerente%');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
select pg_temp.expect_error($$ select public.correct_work_session(current_setting('tf.rid')::uuid, current_setting('tf.marta_entry')::uuid, current_setting('tf.marta')::uuid, now() - interval '3 hours', now() - interval '1 hour', 0, 'ok') $$, '%motivo%');
select pg_temp.expect_error($$ select public.correct_work_session(current_setting('tf.rid')::uuid, current_setting('tf.marta_entry')::uuid, current_setting('tf.marta')::uuid, now() - interval '1 hour', now() - interval '3 hours', 0, 'se olvidó de fichar') $$, '%no válido%');
select pg_temp.expect_error($$ select public.correct_work_session(current_setting('tf.rid')::uuid, current_setting('tf.marta_entry')::uuid, current_setting('tf.marta')::uuid, now() - interval '3 hours', now() - interval '1 hour', 120, 'se olvidó de fichar') $$, '%pausas%');
select public.correct_work_session(current_setting('tf.rid')::uuid, current_setting('tf.marta_entry')::uuid, current_setting('tf.marta')::uuid, now() - interval '3 hours', now() - interval '1 hour', 15, 'Entró antes y no fichó');
select pg_temp.check((select clock_out - clock_in = interval '2 hours' and break_minutes = 15 from public.time_entries where id = current_setting('tf.marta_entry')::uuid), 'la corrección cambia la jornada');
select pg_temp.check((select count(*) = 1 and bool_and(prev_clock_out - prev_clock_in between interval '89 minutes' and interval '91 minutes' and reason = 'Entró antes y no fichó') from public.time_entry_corrections), 'la corrección guarda los valores anteriores y el motivo');
select pg_temp.expect_error($$ select public.correct_work_session(current_setting('tf.rid')::uuid, null, current_setting('tf.marta')::uuid, now() - interval '2 hours', now() - interval '30 minutes', 0, 'jornada olvidada') $$, '%solapa%');
select public.correct_work_session(current_setting('tf.rid')::uuid, null, current_setting('tf.marta')::uuid, now() - interval '30 hours', now() - interval '24 hours', 20, 'Ayer no fichó nada');
select pg_temp.check((select count(*) = 2 from public.time_entries where staff_id = current_setting('tf.marta')::uuid), 'se puede añadir una jornada que no se fichó');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000d","is_anonymous":true}', false);

-- Cierre de turno
select pg_temp.expect_error($$ select public.close_shift(current_setting('tf.rid')::uuid, 'hours', '[]') $$, '%Solo el gerente%');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
select pg_temp.expect_error(format($$ select public.close_shift(current_setting('tf.rid')::uuid, 'hours', '[{"staffId":"%s","shareCents":100}]') $$, current_setting('tf.carlos')), '%no coincide%');
select public.close_shift(current_setting('tf.rid')::uuid, 'hours',
  format('[{"staffId":"%s","shareCents":130},{"staffId":"%s","shareCents":0}]', current_setting('tf.carlos'), current_setting('tf.marta'))::jsonb);
select pg_temp.check((select share_cents from public.tip_allocations) = 130, 'reparto de propinas guardado');
select pg_temp.check((select count(*) = 1 from public.cash_shifts where closed_at is null and restaurant_id = current_setting('tf.rid')::uuid), 'se abre un turno nuevo');
select pg_temp.check((select count(*) = 0 from public.payments p join public.cash_shifts s on s.id = p.cash_shift_id where s.closed_at is null and s.restaurant_id = current_setting('tf.rid')::uuid), 'el turno nuevo empieza sin cobros');

-- Carta: el gerente cambia precios y quita productos sin alterar lo ya cobrado
update public.menu_items set price_cents = 300 where name = 'Caña';
select pg_temp.check((select unit_price_cents from public.order_items where title = 'Caña' and order_id = current_setting('tf.ticket')::uuid) = 260, 'cambiar el precio no altera lo ya pedido');
delete from public.menu_items where name = 'Caña';
select pg_temp.check((select menu_item_id is null and unit_price_cents = 260 from public.order_items where title = 'Caña' and order_id = current_setting('tf.ticket')::uuid), 'quitar un producto conserva la línea con su precio');
select pg_temp.expect_error($$ insert into public.menu_items (restaurant_id, name, category, price_cents, station) values (current_setting('tf.rid')::uuid, 'BRAVAS', 'tapas', 100, 'kitchen') $$, '%duplicate key%');

-- Ahora sí se puede quitar la mesa: como tiene cobros, se archiva (no se pierde el historial).
insert into public.tables (restaurant_id, zone_id, label, shape, x_pct, y_pct, w_pct, h_pct)
values (current_setting('tf.rid')::uuid, current_setting('tf.zone')::uuid, 'Pared', 'wall', 0, 0, 40, 2);
select public.delete_floor_elements(array[current_setting('tf.m1')::uuid, (select id from public.tables where label = 'Pared')]);
select pg_temp.check((select archived_at is not null from public.tables where id = current_setting('tf.m1')::uuid), 'una mesa con historial se archiva');
select pg_temp.check(not exists (select 1 from public.tables where label = 'Pared'), 'un elemento sin historial se borra');
select pg_temp.check((select count(*) = 5 from public.payments), 'los cobros de la mesa archivada se conservan');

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
select pg_temp.expect_error($$ update public.device_links set expires_at = now() + interval '1 year' $$, '%permission denied%');
reset role;
update public.device_links set expires_at = now() - interval '1 minute' where kind = 'temporary';
set role authenticated;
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
select pg_temp.check((select count(*) = 0 from public.tables), 'el otro móvil revocado tampoco ve el plano');

-- ── QR de gerente con segunda barrera ───────────────────────────────────────
-- C = portátil de oficina que escanea el QR de gerente; 9 = alguien que intenta colarse.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
insert into public.staff_members (restaurant_id, full_name, role) values (current_setting('tf.rid')::uuid, 'Diego', 'manager');
select public.set_staff_pin((select id from public.staff_members where full_name = 'Diego'), '4567');
select set_config('tf.mtoken', (select token from public.rotate_printed_link(current_setting('tf.rid')::uuid, 'manager', false)), false);
select pg_temp.expect_error($$ select * from public.create_temporary_link(current_setting('tf.rid')::uuid, 'manager', 'x', 60) $$, '%QR de gerente%');
select pg_temp.expect_error($$ select owner_email from public.restaurants $$, '%permission denied%');
select pg_temp.expect_error($$ update public.bound_devices set role = 'manager' $$, '%permission denied%');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","is_anonymous":true}', false);

select set_config('tf.req', (select public.redeem_device_link(current_setting('tf.mtoken'), 'Portátil oficina') -> 'request' ->> 'id'), false);
select pg_temp.check((select (public.get_manager_bind_request(current_setting('tf.req')::uuid) -> 'request' ->> 'status') = 'pending'), 'escanear el QR de gerente solo crea una solicitud pendiente');
select pg_temp.check((select (public.get_manager_bind_request(current_setting('tf.req')::uuid) -> 'request' ->> 'sent_to') = 'd***@barlaesquina.es'), 'el dispositivo ve el email del dueño enmascarado');
select pg_temp.check((select count(*) = 0 from public.restaurants), 'con la solicitud pendiente no ve nada del local');
select pg_temp.expect_error($$ select * from public.email_outbox $$, '%permission denied%');
select pg_temp.expect_error($$ select code_hash from public.manager_bind_requests $$, '%permission denied%');
select pg_temp.check((select (public.confirm_manager_binding(current_setting('tf.req')::uuid, '000000') ->> 'attempts_left')::int = 4), 'código incorrecto: quedan 4 intentos');

reset role;
select set_config('tf.code', (select substring(body from 'dispositivo: (\d{6})') from public.email_outbox order by id desc limit 1), false);
select pg_temp.check(current_setting('tf.code') ~ '^\d{6}$', 'el código de 6 dígitos sale en el correo al dueño');
select pg_temp.check((select code_hash <> current_setting('tf.code') from public.manager_bind_requests where id = current_setting('tf.req')::uuid), 'el código se guarda con hash');
set role authenticated;

-- Otra sesión con el código robado no puede usar la solicitud.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000009","is_anonymous":true}', false);
select pg_temp.expect_error($$ select public.confirm_manager_binding(current_setting('tf.req')::uuid, current_setting('tf.code')) $$, '%no encontrada%');
select pg_temp.expect_error($$ select public.get_manager_bind_request(current_setting('tf.req')::uuid) $$, '%no encontrada%');

-- El portátil confirma con el código: queda vinculado, pero bloqueado hasta el PIN de gerente.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","is_anonymous":true}', false);
select pg_temp.check((select (public.confirm_manager_binding(current_setting('tf.req')::uuid, current_setting('tf.code')) ->> 'ok')::boolean), 'el código correcto vincula el dispositivo de gerente');
select pg_temp.check((select role from public.tf_my_restaurants()) = 'manager', 'queda vinculado como gerente');
select pg_temp.check((select count(*) = 0 from public.restaurants), 'sin PIN de gerente no ve nada');
select pg_temp.expect_error($$ select public.close_shift(current_setting('tf.rid')::uuid, 'hours', '[]') $$, '%Solo el gerente%');
select pg_temp.check((select count(*) = 0 from public.verify_staff_pin(current_setting('tf.rid')::uuid, '1234', true)), 'el PIN de un camarero no desbloquea el dispositivo de gerente');
select pg_temp.check((select full_name from public.verify_staff_pin(current_setting('tf.rid')::uuid, '4567', true)) = 'Diego', 'el PIN de gerente lo desbloquea');
select pg_temp.check((select count(*) = 1 from public.restaurants), 'desbloqueado ve su local');
select pg_temp.check(exists (select 1 from public.get_printed_link(current_setting('tf.rid')::uuid, 'waiter')), 'desbloqueado puede gestionar los QR');
select public.lock_device_session();
select pg_temp.check((select count(*) = 0 from public.restaurants), '«Bloquear PIN» le quita los permisos al momento');

-- Bloqueo tras 5 PIN incorrectos seguidos (ni el correcto entra durante el bloqueo).
select count(*) from public.verify_staff_pin(current_setting('tf.rid')::uuid, '0000', true);
select count(*) from public.verify_staff_pin(current_setting('tf.rid')::uuid, '0001', true);
select count(*) from public.verify_staff_pin(current_setting('tf.rid')::uuid, '0002', true);
select count(*) from public.verify_staff_pin(current_setting('tf.rid')::uuid, '0003', true);
select count(*) from public.verify_staff_pin(current_setting('tf.rid')::uuid, '0004', true);
select pg_temp.expect_error($$ select * from public.verify_staff_pin(current_setting('tf.rid')::uuid, '4567', true) $$, '%Demasiados PIN%');

-- Aprobación desde un gerente conectado.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000008","is_anonymous":true}', false);
select set_config('tf.req2', (select public.redeem_device_link(current_setting('tf.mtoken'), 'Móvil de Diego') -> 'request' ->> 'id'), false);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
select pg_temp.check((select label from public.manager_bind_requests where status = 'pending') = 'Móvil de Diego', 'el gerente ve la solicitud pendiente');
select public.decide_manager_bind_request(current_setting('tf.req2')::uuid, true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000008","is_anonymous":true}', false);
select pg_temp.check((select public.get_manager_bind_request(current_setting('tf.req2')::uuid) -> 'device' ->> 'role') = 'manager', 'aprobada por un gerente, el dispositivo queda vinculado');

-- Un camarero no puede aprobar solicitudes.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000007","is_anonymous":true}', false);
select set_config('tf.req3', (select public.redeem_device_link(current_setting('tf.mtoken'), 'Desconocido') -> 'request' ->> 'id'), false);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000008","is_anonymous":true}', false);
select pg_temp.expect_error($$ select public.decide_manager_bind_request(current_setting('tf.req3')::uuid, true) $$, '%no encontrada%');
-- Rechazo: ya no se puede confirmar ni con código.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
select public.decide_manager_bind_request(current_setting('tf.req3')::uuid, false);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000007","is_anonymous":true}', false);
select pg_temp.expect_error($$ select public.confirm_manager_binding(current_setting('tf.req3')::uuid, '123456') $$, '%ya está resuelta%');

-- 5 códigos incorrectos anulan la solicitud.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000005","is_anonymous":true}', false);
select set_config('tf.req5', (select public.redeem_device_link(current_setting('tf.mtoken'), 'Fuerza bruta') -> 'request' ->> 'id'), false);
select public.confirm_manager_binding(current_setting('tf.req5')::uuid, '000000') from generate_series(1, 4);
select pg_temp.check((select (public.confirm_manager_binding(current_setting('tf.req5')::uuid, '000000') ->> 'attempts_left')::int = 0), 'al 5.º código incorrecto no quedan intentos');
select pg_temp.expect_error($$ select public.confirm_manager_binding(current_setting('tf.req5')::uuid, '000000') $$, '%ya está resuelta%');

-- Renovar el QR de gerente anula las solicitudes que venían del papel viejo.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000006","is_anonymous":true}', false);
select set_config('tf.req6', (select public.redeem_device_link(current_setting('tf.mtoken'), 'Foto del papel') -> 'request' ->> 'id'), false);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
select public.rotate_printed_link(current_setting('tf.rid')::uuid, 'manager', false);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000006","is_anonymous":true}', false);
select pg_temp.expect_error($$ select public.confirm_manager_binding(current_setting('tf.req6')::uuid, '000000') $$, '%ya está resuelta%');
select pg_temp.expect_error($$ select public.redeem_device_link(current_setting('tf.mtoken'), 'Otra vez') $$, '%ya no es válido%');

-- ── Sin sesión (anon) ───────────────────────────────────────────────────────
reset role;
set role anon;
select set_config('request.jwt.claims', '', false);
select pg_temp.expect_error($$ select * from public.restaurants $$, '%permission denied%');
select pg_temp.expect_error($$ select public.redeem_device_link('x') $$, '%permission denied%');
reset role;
\echo 'RLS/RPC: todos los tests pasan'
