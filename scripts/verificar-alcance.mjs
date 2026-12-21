/* Recorrido real contra la base: login, datos, alcance y reporte. */
import puppeteer from 'puppeteer-core';
import { CHROME_PATH } from './navegador.mjs';
const B='http://localhost:5173';
const API=process.env.VITE_API_URL??'http://localhost:8000';
/* /api/datos exige sesión: el guion tiene que entrar como la fundación para
   conocer los totales contra los que compara lo que ve cada rol. */
const admin=await (await fetch(`${API}/api/login`,{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({correo:'operaciones@bancoalimentos.org',clave:'kernel-demo-2026'})})).json();
if(!admin?.token){console.log('No se pudo entrar como fundación en',API,'— ¿backend y cuentas demo listos?');process.exit(1);}
const datos=await (await fetch(`${API}/api/datos`,{headers:{Authorization:`Bearer ${admin.token}`}})).json();
const N_LOTES=(datos.lotes??[]).length;
const KG=(datos.lotes??[]).reduce((a,l)=>a+Number(l.kg_recibidos||0),0);
const b = await puppeteer.launch({ executablePath:CHROME_PATH, headless:true, args:['--no-sandbox','--disable-gpu'] });
let fallos=0; const ok=(c,t,d='')=>{if(!c)fallos++;console.log(`[${c?'ok   ':'FALLA'}] ${t}${d?` — ${d}`:''}`);};

async function entrar(correo){
  const p=await b.newPage(); await p.setViewport({width:1440,height:1100});
  p.on('pageerror',e=>{console.log('   excepción:',e.message.slice(0,110));fallos++;});
  await p.goto(`${B}/acceso`,{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>document.querySelector('.acceso-titulo'),{timeout:20000});
  await p.evaluate((c)=>{const s=(el,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));};
    s(document.querySelector('input[type=email]'),c); s(document.querySelector('input[type=password]'),'kernel-demo-2026');},correo);
  await p.evaluate(()=>document.querySelector('form button[type=submit]')?.click());
  await p.waitForFunction(()=>document.querySelector('.shell')||document.querySelector('.selector-titulo'),{timeout:25000});
  await new Promise(r=>setTimeout(r,900));
  if(await p.$('.selector-titulo')){ await p.evaluate(()=>document.querySelectorAll('.modulo-card button')[0]?.click());
    await p.waitForFunction(()=>document.querySelector('.shell'),{timeout:20000}); await new Promise(r=>setTimeout(r,1500)); }
  return p;
}
const ir=async(p,r)=>{const n=await p.evaluate(x=>{const a=[...document.querySelectorAll('a[href]')].find(e=>e.getAttribute('href')===x);if(a){a.click();return true}return false},r);
  if(!n){await p.goto(`${B}${r}`,{waitUntil:'domcontentloaded'});}
  await p.waitForFunction(()=>document.querySelector('.shell h1'),{timeout:20000}); await new Promise(r=>setTimeout(r,900));};

console.log('══ FUNDACIÓN ══');
let p=await entrar('operaciones@bancoalimentos.org');
ok(new URL(p.url()).pathname==='/','Entra al panel',new URL(p.url()).pathname);
const kpis=await p.evaluate(()=>document.body.innerText);
const kgPanel=Math.round(KG).toLocaleString('es-EC').slice(0,6);
ok(kpis.includes(kgPanel),'El panel muestra los kg de la base',`busca ${kgPanel}`);
await ir(p,'/lotes');
const lotes=await p.evaluate(()=>{const m=document.body.innerText.match(/([\d.]+)\s+registros/);return m?m[1]:'?'});
ok(Number(lotes.replace(/\./g,''))===N_LOTES,'Lotes desde Postgres',`${lotes} en pantalla, ${N_LOTES} en la base`);
await ir(p,'/reportes');
const info=await p.evaluate(()=>document.body.innerText);
ok(/informes|destinatario/i.test(info),'Reportes disponibles para la Fundación');
await p.close();

for(const [correo,nombre,propio] of [['don-021@example.org','Mayorista La Pradera',/Pradera/i],['org-006@example.org','Centro Infantil Semillas',/Semillas/i]]){
  console.log(`\n══ ${nombre} ══`);
  p=await entrar(correo);
  const h1=await p.$eval('h1',e=>e.textContent).catch(()=>'');
  ok(propio.test(h1),'Su inicio es el suyo',h1.slice(0,44));
  await ir(p,'/reportes');
  const ops=await p.$$eval('select option',n=>n.map(o=>o.textContent)).catch(()=>[]);
  const dest=ops.filter(o=>o&&!/^(Ene|Feb|Mar|Abr|May|Jun|Jul|Ago|Sep|Oct|Nov|Dic)/.test(o));
  ok(dest.filter(o=>!propio.test(o)).length===0,'Sin destinatarios ajenos',`${dest.length} opciones`);
  ok(!/Consolidado interno/i.test(await p.evaluate(()=>document.body.innerText)),'Sin consolidado interno');
  await p.goto(`${B}/trazabilidad/LOT-00003`,{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>document.querySelector('.shell h1'),{timeout:20000}); await new Promise(r=>setTimeout(r,900));
  ok(/fuera de tu alcance/i.test(await p.evaluate(()=>document.querySelector('.vacio-titulo')?.textContent??'')),'Lote ajeno rechazado');
  await p.goto(`${B}/lotes`,{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>document.querySelector('.shell h1'),{timeout:20000}); await new Promise(r=>setTimeout(r,700));
  ok(new URL(p.url()).pathname==='/','Ruta /lotes bloqueada',`acabó en ${new URL(p.url()).pathname}`);
  await p.close();
}
await b.close();
console.log(`\n${fallos?`${fallos} fallaron.`:'Todo verificado contra la base de datos.'}`);
process.exit(fallos?1:0);
