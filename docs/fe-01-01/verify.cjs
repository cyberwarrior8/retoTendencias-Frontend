// Uso: node verify.cjs <directorio node_modules con playwright y axe>
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(path.resolve(process.argv[2], '@playwright/test'));
const AxeBuilder = require(path.resolve(process.argv[2], '@axe-core/playwright')).default;
const fs = require('node:fs');
const http = require('node:http');
(async () => {
 const server = http.createServer((req,res) => {
  const file = {'/':'index.html','/styles.css':'styles.css','/prototype.js':'prototype.js'}[req.url];
  if(!file) { res.writeHead(404); res.end(); return; }
  res.setHeader('Content-Type', file.endsWith('.css') ? 'text/css' : file.endsWith('.js') ? 'text/javascript' : 'text/html');
  res.end(fs.readFileSync(path.join(__dirname,file)));
 });
 await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
 const url = `http://127.0.0.1:${server.address().port}`;
 const browser = await chromium.launch();
 try {
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(url);
  await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
  assert.equal(await page.locator('main').evaluate(e => e === document.activeElement), true);
  console.log('PASS salto al contenido con teclado');
  for (const profile of ['planificador','aprobador']) {
   await page.selectOption('#perfil', profile);
   assert.equal(await page.getByRole('button', {name: 'Revisar (demo)', exact:true}).count(), profile === 'aprobador' ? 1 : 0);
   await page.locator('#titulo').focus();
   await page.keyboard.press('Shift+Tab');
   assert.equal(await page.locator('nav').evaluate(e => e.contains(document.activeElement)), true);
   await page.locator('nav a[aria-current=page]').focus();
   await page.keyboard.press('Enter');
   await page.getByRole('button', {name: profile === 'aprobador' ? 'Revisar (demo)' : 'Editar (demo)', exact:true}).focus();
   await page.keyboard.press('Enter');
   await page.getByRole('button', {name:'Validar ejemplo'}).focus(); await page.keyboard.press('Enter');
   assert.equal(await page.locator('#comentario').getAttribute('aria-invalid'), 'true');
   assert.equal(await page.locator('#comentario').evaluate(e => e === document.activeElement), true);
   await page.locator('#comentario').fill('Observación sintética');
   await page.getByRole('button', {name:'Validar ejemplo'}).click();
   assert.match(await page.locator('#aviso').innerText(), /Ningún dato/);
   await page.getByRole('button', {name:'Volver al detalle'}).click();
   assert.equal(await page.locator('[data-demo]').evaluate(e => e === document.activeElement), true);
   console.log('PASS teclado, validación y retorno de foco: ' + profile);
   for (const state of ['listo','carga','vacio','filtro','error','denegado','conflicto','sesion']) {
    await page.selectOption('#estado', state);
    if(state !== 'listo') assert.equal(await page.locator('[data-demo]').count(),0);
    const result = await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
    assert.deepEqual(result.violations.map(v => v.id), [], `${profile}/${state}`);
   }
  }
  console.log('PASS axe WCAG 2.1 A/AA: 16 combinaciones de perfil/estado');
  await page.goto(url + '/#requerimientos');
  await page.selectOption('#perfil','aprobador');
  await page.evaluate(() => location.hash = 'requerimientos');
  await page.getByRole('heading',{name:'Acceso denegado',level:1}).waitFor();
  assert.equal(await page.locator('table').count(),0);
  await page.getByRole('button',{name:'Volver a mi inicio'}).click();
  await page.getByRole('button',{name:'Revisar (demo)',exact:true}).click();
  await page.locator('#comentario').fill('No transferir a institución B');
  await page.selectOption('#institucion',{label:'Institución B (demo)'});
  assert.equal(await page.locator('#comentario').count(),0);
  await page.getByRole('button',{name:'Revisar (demo)',exact:true}).click();
  assert.equal(await page.locator('#comentario').inputValue(),'');
  console.log('PASS ruta ajena denegada y borrador descartado al cambiar contexto');
  await page.getByRole('button',{name:'Volver al detalle'}).click();
  for(const width of [320,375,1280]) {
   await page.setViewportSize({width,height:900});
   assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
   const result = await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
   assert.deepEqual(result.violations.map(v=>v.id),[]);
   await page.screenshot({path:`preview-${width}.png`,fullPage:true});
  }
  assert.deepEqual(errors,[]);
  console.log('PASS reflujo 320/375/1280 px, axe y ausencia de errores JS');
 } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exitCode=1; });
