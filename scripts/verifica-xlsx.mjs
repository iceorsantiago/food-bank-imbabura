/* Abre los .xlsx generados y describe su estructura: hojas, tablas con nombre
   y filtros. Sirve para comprobar que Power BI los va a reconocer. */
import ExcelJS from 'exceljs';
import fs from 'node:fs';

const dir = process.argv[2];
const soloHoja = process.argv[3];

for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.xlsx'))) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(`${dir}/${f}`);
  console.log(`\n${f}`);
  wb.eachSheet((ws) => {
    const tablas = Object.keys(ws.tables ?? {});
    console.log(`   ${ws.name.padEnd(20)} ${String(ws.rowCount).padStart(5)} filas × ${String(ws.columnCount).padStart(2)} cols` +
      `${tablas.length ? `  tabla: ${tablas.join(',')}` : ''}${ws.autoFilter ? '  [filtro]' : ''}`);
  });
  if (soloHoja) {
    const ws = wb.getWorksheet(soloHoja);
    if (ws) {
      console.log(`   ── contenido de "${soloHoja}" ──`);
      ws.eachRow((r, i) => {
        if (i > 46) return;
        const vals = [];
        r.eachCell({ includeEmpty: false }, (c) => {
          let v = c.value;
          if (v && typeof v === 'object' && v.formula) v = `=${v.formula}`;
          if (v instanceof Date) v = v.toISOString().slice(0, 10);
          vals.push(String(v).slice(0, 70));
        });
        if (vals.length) console.log(`   ${String(i).padStart(3)} | ${vals.join('  ·  ')}`);
      });
    }
  }
}
