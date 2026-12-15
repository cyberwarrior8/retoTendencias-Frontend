// Uso: node verify.cjs <directorio node_modules con playwright y axe>
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(path.resolve(process.argv[2], '@playwright/test'));
const AxeBuilder = require(path.resolve(process.argv[2], '@axe-core/playwright')).default;
const fs = require('node:fs');
const http = require('node:http');
(async () => {
 const server = http.createServer((req,res) => {
  const file = {'/':'index.html','/styles.css':'styles.css','/prototype.js':'prototype.js','/components.js':'components.js','/components.html':'components.html','/gallery.js':'gallery.js'}[req.url];
  if(!file) { res.writeHead(404); res.end(); return; }
  res.setHeader('Content-Type', file.endsWith('.css') ? 'text/css' : file.endsWith('.js') ? 'text/javascript' : 'text/html');
  res.end(fs.readFileSync(path.join(__dirname,file)));
 });
 await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
 const url = `http://127.0.0.1:${server.address().port}`;
 let browser;
 try {
  browser = await chromium.launch();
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
   await page.locator('[data-demo]').click();
   assert.equal(await page.locator('#comentario').count(),1,'Reabrir no duplica el formulario');
   assert.deepEqual((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations.map(v=>v.id),[], `Formulario abierto: ${profile}`);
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
    const result = await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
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
  await page.getByRole('dialog').waitFor();
  assert.match(await page.locator('#contexto').innerText(),/Institución A/);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#comentario').inputValue(),'No transferir a institución B');
  await page.selectOption('#institucion',{label:'Institución B (demo)'});
  await page.getByRole('button',{name:'Descartar y continuar'}).click();
  await page.locator('#comentario').waitFor({state:'detached'});
  assert.equal(await page.locator('#comentario').count(),0);
  await page.getByRole('button',{name:'Revisar (demo)',exact:true}).click();
  assert.equal(await page.locator('#comentario').inputValue(),'');
  console.log('PASS ruta ajena denegada y borrador descartado al cambiar contexto');
  await page.getByRole('button',{name:'Volver al detalle'}).click();
  for(const width of [320,375,1280]) {
   await page.setViewportSize({width,height:900});
   assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
   const result = await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
   assert.deepEqual(result.violations.map(v=>v.id),[]);
   await page.screenshot({path:`preview-${width}.png`,fullPage:true});
  }

  // El conflicto conserva el borrador y la recuperación no cambia de pantalla.
  await page.selectOption('#perfil','planificador');
  await page.getByRole('link',{name:'Correcciones',exact:true}).click();
  await page.getByRole('button',{name:'Editar (demo)',exact:true}).click();
  await page.locator('#comentario').fill('Corrección pendiente');
  await page.selectOption('#estado','conflicto');
  assert.equal(await page.locator('#pantalla textarea').inputValue(),'Corrección pendiente');
  await page.getByRole('button',{name:'Recuperar vista (demo)'}).click();
  assert.equal(new URL(page.url()).hash,'#correcciones');
  await page.getByRole('button',{name:'Editar (demo)',exact:true}).click();
  assert.equal(await page.locator('#comentario').inputValue(),'Corrección pendiente');
  await page.getByRole('link',{name:'Mis requerimientos',exact:true}).click();
  await page.getByRole('button',{name:'Editar (demo)',exact:true}).click();
  assert.equal(await page.locator('#comentario').inputValue(),'');
  console.log('PASS formulario único, borradores por pantalla, recuperación en ruta y cancelación de contexto');
  await page.goto(url + '/components.html');
  await page.getByRole('button',{name:'Validar campos',exact:true}).click();
  assert.equal(await page.locator('#summary a').count(),2);
  assert.equal(await page.locator('#summary section').evaluate(e=>e===document.activeElement),true);
  await page.locator('#summary a').first().click();
  assert.equal(await page.getByLabel('Nombre del proyecto').evaluate(e=>e===document.activeElement),true);
  await page.getByLabel('Nombre del proyecto').fill('Proyecto de prueba');
  await page.getByLabel('Motivo',{exact:true}).fill('Justificación de prueba');
  await page.getByRole('button',{name:'Validar campos',exact:true}).click();
  assert.equal(await page.locator('#summary a').count(),0);
  await page.getByRole('button',{name:'Probar confirmación'}).click();
  assert.deepEqual((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations.map(v=>v.id),[]);
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('button',{name:'Probar confirmación'}).evaluate(e=>e===document.activeElement),true);
  await page.getByRole('button',{name:'Probar confirmación'}).click();
  await page.getByRole('button',{name:'Descartar y continuar'}).click();
  await page.waitForFunction(()=>document.getElementById('dialog-result').textContent.includes('confirmado'));
  assert.match(await page.locator('#dialog-result').innerText(),/confirmado/);
  await page.getByRole('button',{name:'Siguiente',exact:true}).click();
  assert.match(await page.locator('#results').innerText(),/Página 2 de 3/);
  await page.getByRole('button',{name:'Siguiente',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'Siguiente',exact:true}).isDisabled(),true);
  await page.getByLabel('Buscar referencia').fill('Papel');
  await page.getByRole('button',{name:'Aplicar filtros'}).click();
  assert.equal(await page.locator('#rows li').count(),1);
  assert.match(await page.locator('#results').innerText(),/Página 1 de 1/);
  await page.getByLabel('Buscar referencia').fill('inexistente');
  await page.getByRole('button',{name:'Aplicar filtros'}).click();
  assert.match(await page.locator('#results').innerText(),/Sin coincidencias/);
  await page.getByRole('button',{name:'Limpiar filtros'}).click();
  assert.equal(await page.locator('#rows li').count(),2);
  assert.match(await page.locator('#budgets').innerText(),/0,00 DOP/);
  assert.match(await page.locator('#budgets').innerText(),/Sin configuración/);
  // Texto externo se renderiza como dato, no HTML.
  assert.equal(await page.evaluate(()=>{const n=PaccUI.statusBadge('<img src=x onerror=alert(1)>');return n.querySelector('img')===null;}),true);
  for(const width of [320,375,1280]) {
    await page.setViewportSize({width,height:900});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.deepEqual((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations.map(v=>v.id),[]);
    await page.screenshot({path:`components-${width}.png`,fullPage:true});
  }
  console.log('PASS componentes: resumen, diálogo/Escape/foco, filtros/paginación, cero/ausencia, texto seguro y axe/reflujo');

  // Regresión: referencias sin espacios no ensanchan el historial.
  await page.evaluate(() => {
    const reference = 'REF-' + 'A'.repeat(160);
    document.getElementById('timeline').replaceChildren(PaccUI.timeline([
      {date:'14 de diciembre de 2026',datetime:'2026-12-14',title:reference,detail:reference},
    ]));
  });
  for (const width of [320,375,1280]) {
    await page.setViewportSize({width,height:900});
    const dimensions = await page.evaluate(() => ({viewport:innerWidth,page:document.documentElement.scrollWidth}));
    assert.ok(dimensions.page <= dimensions.viewport, `Historial largo: ${JSON.stringify(dimensions)}`);
    assert.deepEqual((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations.map(v=>v.id),[]);
  }
  console.log('PASS historial largo a 320/375/1280 px y etiquetas WCAG 2.0/2.1 A/AA');
  assert.deepEqual(errors,[]);
  console.log('PASS reflujo 320/375/1280 px, axe y ausencia de errores JS');
 } finally { if(browser) await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(e => { console.error(e); process.exitCode=1; });
