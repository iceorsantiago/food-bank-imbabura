/* Criterios 1, 4, 5 y 6: captura que entra, informes automáticos y Excel. */
import puppeteer from 'puppeteer-core';
import ExcelJS from 'exceljs';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { CHROME_PATH } from './navegador.mjs';
const B='http://localhost:5173';
const DESCARGAS = process.argv[2];
fs.mkdirSync(DESCARGAS,{recursive:true});
const b = await puppeteer.launch({ executablePath:CHROME_PATH, headless:true, args:['--no-sandbox','--disable-gpu'] });
let fallos=0; const ok=(c,t,d='')=>{if(!c)fallos++;console.log(`[${c?'ok   ':'FALLA'}] ${t}${d?` — ${d}`:''}`);};
const p=await b.newPage(); await p.setViewport({width:1440,height:1200});
p.on('pageerror',e=>{console.log('   excepción:',e.message.slice(0,110));fallos++;});
/* Chrome sin interfaz no escribe en disco las descargas que nacen de un
   blob: ni con Page.setDownloadBehavior ni con Browser.setDownloadBehavior, y
   se comprobó con un blob de diez bytes, así que no es cosa del Excel.
   En vez de dar por bueno un archivo que nunca llega, se intercepta el propio
   blob en la página: eso prueba justo lo que importa —que pulsar el botón
   produce un libro de verdad— y deja el guardado, que es asunto del navegador,
   fuera de la afirmación. */
await p.evaluateOnNewDocument(()=>{
  window.__descargas=[];
  const original=URL.createObjectURL.bind(URL);
  URL.createObjectURL=(blob)=>{
    try{
      const i=window.__descargas.length;
      window.__descargas.push({tipo:blob.type,bytes:blob.size,b64:null});
      blob.arrayBuffer().then(buf=>{
        let bin='';const u8=new Uint8Array(buf);
        for(let k=0;k<u8.length;k++) bin+=String.fromCharCode(u8[k]);
        window.__descargas[i].b64=btoa(bin);
      });
    }catch{/* que un fallo aquí no rompa la descarga real */}
    return original(blob);
  };
  const ancla=HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click=function(){
    if(this.download) window.__ultimoNombre=this.download;
    return ancla.call(this);
  };
});

await p.goto(`${B}/acceso`,{waitUntil:'domcontentloaded'});
await p.waitForFunction(()=>document.querySelector('.acceso-titulo'),{timeout:20000});
await p.evaluate(()=>{const s=(el,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));};
  s(document.querySelector('input[type=email]'),'operaciones@bancoalimentos.org'); s(document.querySelector('input[type=password]'),'kernel-demo-2026');});
await p.evaluate(()=>document.querySelector('form button[type=submit]')?.click());
await p.waitForFunction(()=>document.querySelector('.selector-titulo')||document.querySelector('.shell'),{timeout:25000});
if(await p.$('.selector-titulo')){await p.evaluate(()=>document.querySelectorAll('.modulo-card button')[0]?.click());
  await p.waitForFunction(()=>document.querySelector('.shell'),{timeout:20000});}
await new Promise(r=>setTimeout(r,2500));

const ir=async(r)=>{const n=await p.evaluate(x=>{const a=[...document.querySelectorAll('a[href]')].find(e=>e.getAttribute('href')===x);if(a){a.click();return true}return false},r);
  if(!n) await p.goto(`${B}${r}`,{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>document.querySelector('.shell h1'),{timeout:20000}); await new Promise(x=>setTimeout(x,1100));};

/* CRITERIO 4 — informes automáticos, sin tocar nada */
const auto=await p.evaluate(()=>document.body.innerText.match(/(\d+)\s+(informes personalizados|por destinatario)/)?.[1]??null);
ok(auto && Number(auto)>=20,'C4 · Informes preparados solos al cargar',`${auto} informes`);

/* CRITERIO 1 — registrar un ingreso y que aparezca */
await ir('/donaciones');
const antes=await p.evaluate(()=>{const m=document.body.innerText.match(/([\d.]+)\s+registros/);return m?Number(m[1].replace(/\./g,'')):-1});
await ir('/ingesta/nuevo');
await p.evaluate(()=>{const set=(el,v)=>{const pr=el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(pr,'value').set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));};
  for(const s of document.querySelectorAll('select')){const o=[...s.options].find(x=>x.value);if(o)set(s,o.value);}
  for(const f of document.querySelectorAll('input[type=date]')) if(!f.value) set(f,'2026-09-12');
  for(const n of document.querySelectorAll('input[type=number]')) if(!n.value) set(n,'40');});
await new Promise(r=>setTimeout(r,500));
await p.evaluate(()=>[...document.querySelectorAll('button.btn-primario.btn-lg')].find(x=>!x.disabled)?.click());
await new Promise(r=>setTimeout(r,3500));
const msg=await p.evaluate(()=>document.body.innerText.match(/Ingreso REC-\d+[^\n]*/)?.[0]??'(sin aviso)');
console.log('   respuesta:',msg.slice(0,90));
const creada=msg.match(/REC-\d+/)?.[0]??null;
await ir('/donaciones');
const despues=await p.evaluate(()=>{const m=document.body.innerText.match(/([\d.]+)\s+registros/);return m?Number(m[1].replace(/\./g,'')):-1});
ok(despues===antes+1,'C1 · El ingreso registrado persiste y aparece',`${antes} → ${despues}`);

/* CRITERIOS 5 y 6 — informe personalizado descargable */
await ir('/reportes');
await p.evaluate(()=>{window.__descargas=[];const b=[...document.querySelectorAll('button')].find(x=>/excel/i.test(x.textContent)&&!x.disabled);b?.click();});
let libro=null;
for(let i=0;i<50;i++){
  await new Promise(r=>setTimeout(r,700));
  libro=await p.evaluate(()=>{const d=(window.__descargas??[]).find(x=>x.b64);
    return d?{...d,nombre:window.__ultimoNombre??null}:null;});
  if(libro) break;
}
if(libro){
  const buf=Buffer.from(libro.b64,'base64');
  const ruta=`${DESCARGAS}/${libro.nombre??'informe.xlsx'}`;
  fs.writeFileSync(ruta,buf);
  /* 'PK' es la firma de un zip, que es lo que es un .xlsx. Si el botón
     devolviera un archivo vacío o un HTML de error, esto lo cazaría. */
  const esZip=buf[0]===0x50&&buf[1]===0x4b;
  const esXlsx=/spreadsheetml\.sheet/.test(libro.tipo);
  ok(esZip&&esXlsx&&buf.length>20000,'C5 · Informe en Excel generado desde la pantalla',
    `${libro.nombre??'sin nombre'} · ${(buf.length/1024).toFixed(0)} KB`);
  const wb=new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const hojas=wb.worksheets.map(w=>w.name);
  ok(hojas.includes('Portada')&&hojas.includes('Trazabilidad'),
    'C6 · El libro descargado abre y trae sus hojas',`${hojas.length}: ${hojas.join(', ')}`);
}else{
  ok(false,'C5 · Informe en Excel generado desde la pantalla','el botón no produjo ningún blob');
}
await b.close();

/* La comprobación escribe en la base de verdad; si no borrara lo suyo, cada
   pasada dejaría una donación de más y los totales se irían desplazando. */
if(creada){
  const sql=[
    `DELETE FROM detalle_entregas WHERE id_lote IN (SELECT id_lote FROM lotes WHERE id_donacion='${creada}');`,
    `DELETE FROM incidencias WHERE id_lote IN (SELECT id_lote FROM lotes WHERE id_donacion='${creada}');`,
    `DELETE FROM lotes WHERE id_donacion='${creada}';`,
    `DELETE FROM donaciones WHERE id_donacion='${creada}';`,
  ].join(' ');
  try{
    execFileSync('docker',['exec','kernel_nutritivo_db','psql','-U','kernel','-d','kernel_nutritivo','-q','-c',sql],{stdio:'pipe'});
    console.log(`   limpieza: ${creada} y sus lotes eliminados de la base.`);
  }catch(e){
    console.log(`   AVISO: no se pudo borrar ${creada} (${String(e.message).slice(0,70)}).`);
    console.log('   Bórrala a mano o la próxima pasada contará una donación de más.');
  }
}

console.log(`\n${fallos?`${fallos} fallaron.`:'Criterios verificados.'}`);
process.exit(fallos?1:0);
