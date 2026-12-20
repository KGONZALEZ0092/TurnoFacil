// Recorrido de la app de producción (lo lanza scripts/test-e2e-prod.sh).
const { chromium } = require('playwright');
const out = process.env.OUT_DIR || __dirname;
(async () => {
  const b = await chromium.launch();
  const errs = [];
  const watch = (p, who) => {
    p.on('pageerror', (e) => errs.push(`${who} pageerror: ${e.message}`));
    p.on('console', (m) => m.type() === 'error' && !/WebSocket|realtime|ERR_CONNECTION_REFUSED|404/.test(m.text()) && errs.push(`${who} console: ${m.text()}`));
  };
  let p;
  const step = async (name, fn) => { try { await fn(); console.log('ok ·', name); } catch (e) { console.log('FALLO ·', name, '→', e.message.split('\n')[0]); await p.screenshot({ path: `${out}/fail.png`, fullPage: true }); console.log(errs); await b.close(); process.exit(1); } };

  // 1) Sin sesión: pantalla de entrada.
  const anonCtx = await b.newContext();
  p = await anonCtx.newPage(); watch(p, 'anon');
  await p.goto('http://localhost:4174/');
  await step('sin sesión: entrada con email o QR', async () => {
    await p.getByText('Camarero o cocina').waitFor();
    await p.getByLabel('Email').fill('dueno@bar-prueba.es');
    await p.getByRole('button', { name: 'Enviarme el enlace' }).click();
    await p.getByRole('status').filter({ hasText: 'Te hemos enviado un enlace a dueno@bar-prueba.es' }).waitFor();
    await p.screenshot({ path: `${out}/prod-login.png` });
  });

  // 2) El dueño vuelve del enlace mágico (sesión de email) → alta del local.
  const ses = await (await fetch('http://127.0.0.1:54331/auth/v1/session-for', { method: 'POST', body: JSON.stringify({ id: '00000000-0000-0000-0000-0000000000a1', email: 'dueno@bar-prueba.es' }) })).json();
  const ownerCtx = await b.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  await ownerCtx.addInitScript((s) => { if (!localStorage.getItem('tf.init')) { localStorage.setItem('sb-localhost-auth-token', s); localStorage.setItem('tf.init', '1'); } }, JSON.stringify(ses));
  p = await ownerCtx.newPage(); watch(p, 'dueño');
  await p.goto('http://localhost:4174/');
  await step('el dueño sin local ve el alta', async () => {
    await p.getByText('Has entrado como').waitFor();
    await p.getByLabel(/Código de activación/).fill('TF-ALTA-0001');
    await p.getByLabel(/Nombre del local/).fill('Bar Prueba');
    await p.getByLabel(/Tu nombre/).fill('Ana');
    if (await p.getByLabel('Tu email').inputValue() !== 'dueno@bar-prueba.es') throw new Error('el email no viene puesto');
    await p.getByLabel('Tu PIN de gerente').fill('9182');
    await p.getByLabel('Repite el PIN').fill('9182');
    await p.screenshot({ path: `${out}/prod-onboarding.png` });
    await p.getByRole('button', { name: 'Activar mi local' }).click();
    await p.getByText(/Bar Prueba/).first().waitFor();
  });
  await step('bienvenida → entrar como gerente', async () => {
    await p.getByRole('button', { name: /Entrar/ }).first().click();
    await p.getByRole('button', { name: 'Entrar como gerente' }).click();
    await p.getByRole('button', { name: 'Equipo', exact: true }).click();
  });
  let link;
  await step('el gerente copia el enlace del QR de sala', async () => {
    await p.getByText('QR Sala').waitFor();
    await p.locator('section, div').filter({ hasText: /^QR Sala/ }).getByRole('button', { name: 'Copiar enlace' }).first().click();
    link = await p.evaluate(() => navigator.clipboard.readText());
    if (!/\/vincular\?token=/.test(link)) throw new Error('enlace raro: ' + link);
  });

  // 3) Móvil de sala: escanea el QR → vincula → PIN → plano.
  const phoneCtx = await b.newContext({ viewport: { width: 390, height: 844 } });
  p = await phoneCtx.newPage(); watch(p, 'móvil');
  await p.goto(link.replace(/^https?:\/\/[^/]+/, 'http://localhost:4174'));
  await step('el móvil se vincula con el QR', async () => {
    await p.getByLabel('Nombre del dispositivo').fill('Móvil de Lucía');
    await p.getByRole('button', { name: 'Vincular' }).click();
    await p.getByText('Este dispositivo: Móvil de Lucía').waitFor();
  });
  await step('entra y pide PIN', async () => {
    await p.getByRole('button', { name: 'Entrar', exact: true }).click();
    await p.getByText('Teclea tu PIN de 4 dígitos').waitFor();
    await p.screenshot({ path: `${out}/prod-pin.png` });
  });
  await step('con PIN entra a sala', async () => {
    await p.locator('input[inputmode="numeric"]').last().fill('9182');
    await p.getByRole('button', { name: /Desbloquear|Entrar|Confirmar/ }).last().click();
    await p.getByText(/Turno activo · Ana/).waitFor();
  });
  await step('al recargar sigue vinculado', async () => {
    await p.reload();
    await p.getByText('Este dispositivo: Móvil de Lucía').waitFor();
  });

  if (errs.length) { console.log('ERRORES', errs); process.exitCode = 1; }
  await b.close();
})();
