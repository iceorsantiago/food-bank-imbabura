import { Link } from 'react-router-dom';
import { Icono } from '../components/Icono.jsx';
import { Cabecera, Tarjeta, Aviso, Defs } from '../components/ui.jsx';
import { LeyendaEvidencia } from '../components/Cadena.jsx';
import { useStore } from '../state/DatosProvider.jsx';
import { FORMULAS } from '../lib/model/buildStore.js';
import { INDICADORES } from '../lib/metrics/aggregate.js';
import { VERSION_REGLAS } from '../lib/ingest/schema.js';
import { num } from '../lib/format.js';

/**
 * Metodología.
 *
 * Todo supuesto que afecta a una cifra publicada se declara aquí. Si un número
 * del reporte depende de una decisión discutible —y varios lo hacen— el lector
 * tiene derecho a saber cuál fue y por qué.
 */

/** Lo que el brief pide demostrar, y dónde se demuestra. */
const CRITERIOS = [
  { pide: 'Los datos pueden ingresar de manera organizada', donde: '/ingesta', como: 'Lectura tolerante del libro, mapeo contra el diccionario y acta de validación con 19 comprobaciones.' },
  { pide: 'El sistema los procesa y agrupa según criterios definidos', donde: '/', como: 'Motor de agregación declarativo compartido por panel, fichas, reporte y exportaciones.' },
  { pide: 'Identifica qué corresponde presentar a cada benefactor o aliado', donde: '/alcance', como: 'Motor de alcance por rol aplicado en el origen: acota la cadena, el informe y la exportación, y guarda las rutas.' },
  { pide: 'El reporte se genera automáticamente', donde: '/reportes', como: 'Destinatario y período; el resto —secciones, redacción, tablas, folio y huella— lo decide el sistema.' },
  { pide: 'El resultado es comprensible y se adapta al destinatario', donde: '/reportes', como: 'Tres plantillas y narrativa redactada a partir de las cifras, no de plantillas de texto fijas.' },
  { pide: 'Existe correspondencia entre lo ingresado y lo presentado', donde: '/trazabilidad', como: 'Cada fila conserva su procedencia —tabla y clave en la base, u hoja y fila si se cargó un libro—; cualquier cifra abre las filas que la componen.' },
  { pide: 'El proceso reduce pasos manuales', donde: '/reportes', como: 'Emisión por lote: un informe por benefactor, cada uno en su período acordado, en una sola acción.' },
];

export function AcercaPage() {
  const store = useStore();
  const acta = store.meta.acta;

  return (
    <>
      <Cabecera
        titulo="Metodología"
        sub="Fórmulas, supuestos, límites y decisiones discutibles. Todo lo que hay que saber para poder contradecir una cifra de este sistema."
      />

      <div className="pila-16">
        <Tarjeta titulo="Qué es Kernel Nutritivo">
          <div className="pila-12">
            <p className="txt-sm txt-dim" style={{ maxWidth: '78ch' }}>
              Una prueba de concepto para el reto <strong>«Automatización de trazabilidad y reportes de
              alimentos recuperados»</strong> de la Fundación Banco de Alimentos Imbabura, presentado en el
              Hackathon de Innovación Aplicada de Yachay Tech. Desarrollada por <strong>Red Bytes</strong>.
            </p>
            <p className="txt-sm txt-dim" style={{ maxWidth: '78ch' }}>
              La fuente es la base de datos de la Fundación: la API entrega solo las filas que el rol de
              quien pregunta puede ver, y el resto —validar, modelar, redactar el informe y escribir el
              Excel— ocurre en el navegador, sin que el archivo generado pase por ningún servidor.
            </p>
            <Defs
              items={[
                { label: 'Versión de reglas', valor: VERSION_REGLAS },
                { label: 'Archivo de origen', valor: store.meta.archivo.nombre },
                { label: 'Filas procesadas', valor: Object.values(store.tablas).reduce((s, t) => s + t.length, 0), tipo: 'entero' },
                { label: 'Comprobaciones', valor: acta.comprobaciones.length, tipo: 'entero' },
                { label: 'Tiempo de proceso', valor: `${acta.duracionMs + store.meta.duracionMs} ms` },
                { label: 'Período cubierto', valor: `${store.meses.length} meses` },
              ]}
            />
          </div>
        </Tarjeta>

        <Tarjeta
          titulo="Cómo se calcula cada indicador"
          sub="Ninguna cifra es una caja negra. La fórmula acompaña al número también en pantalla y en el Excel."
          sinPadding
        >
          <div className="tabla-wrap">
            <table className="tabla">
              <thead>
                <tr>
                  <th>Indicador</th>
                  <th>Unidad</th>
                  <th>Fórmula</th>
                  <th>Cómo se lee</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(INDICADORES).map(([clave, i]) => (
                  <tr key={clave}>
                    <td style={{ fontWeight: 600 }}>{i.label}</td>
                    <td className="txt-xs txt-faint">{i.unidad}</td>
                    <td><code className="txt-xs">{i.formula}</code></td>
                    <td className="txt-sm txt-dim">{i.ayuda}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Tarjeta>

        <div className="grid-2">
          <Tarjeta titulo="Supuestos declarados" sub="Valores que no se midieron: se asumieron, y conviene saberlo.">
            <div className="pila-12">
              <div>
                <p className="txt-sm" style={{ fontWeight: 700 }}>
                  Una ración = {String(store.kgPorRacion).replace('.', ',')} kg
                </p>
                <p className="txt-xs txt-dim">
                  No lo inventamos: lo declara la propia Fundación en la hoja <code>Catalogos</code> del libro,
                  bajo <code>unidad_racion</code>. Si el libro cargado trae otro valor, el sistema usa ese.
                </p>
              </div>
              <div>
                <p className="txt-sm" style={{ fontWeight: 700 }}>
                  CO₂e evitado = {String(store.kgCo2ePorKg).replace('.', ',')} kg por kg rescatado
                </p>
                <p className="txt-xs txt-dim">
                  Factor promedio de literatura sobre desperdicio alimentario mixto. Es una estimación
                  divulgativa y así se declara en el informe; <strong>no es una medición</strong> y no debería
                  usarse para reportar huella con rigor.
                </p>
              </div>
              <div>
                <p className="txt-sm" style={{ fontWeight: 700 }}>Valor referencial en dólares</p>
                <p className="txt-xs txt-dim">
                  Precio de mercado de referencia por kilogramo, del catálogo de productos. No corresponde a
                  un precio pagado ni a una donación monetaria: es el valor del alimento rescatado.
                </p>
              </div>
            </div>
          </Tarjeta>

          <Tarjeta titulo="Decisiones discutibles" sub="Tomamos partido en tres puntos donde había más de una opción razonable.">
            <div className="pila-12">
              <div>
                <p className="txt-sm" style={{ fontWeight: 700 }}>Población de referencia, no personas servidas</p>
                <p className="txt-xs txt-dim">
                  No sumamos <code>personas_alcanzadas_estimadas</code> por entrega, porque contaría varias
                  veces a la misma persona. Usamos la población que declara atender cada organización
                  alcanzada. <strong>Sigue sin ser un recuento de personas que comieron</strong>: es el tamaño
                  de la población a la que llegó el alimento, y un benefactor no cubre por sí solo toda esa
                  población. Por eso la cifra se rotula «población de referencia alcanzada».
                </p>
              </div>
              <div>
                <p className="txt-sm" style={{ fontWeight: 700 }}>Días en bodega</p>
                <p className="txt-xs txt-dim">
                  Se miden de la recepción a la <strong>primera</strong> salida, no a la última. Mide velocidad
                  de reacción, no vaciado total del lote.
                </p>
              </div>
              <div>
                <p className="txt-sm" style={{ fontWeight: 700 }}>Dos períodos, no uno</p>
                <p className="txt-xs txt-dim">
                  La contribución se imputa por fecha de recepción y el impacto por fecha de entrega. Un lote
                  que entra en julio y sale en agosto aparece en meses distintos en cada serie, y el informe lo
                  declara en vez de forzar una sola fecha.
                </p>
              </div>
            </div>
          </Tarjeta>
        </div>

        <Tarjeta
          titulo="Niveles de evidencia de la cadena"
          sub="Los diez puntos de control no tienen todos el mismo respaldo, y el sistema lo dice."
        >
          <div className="pila-12">
            <LeyendaEvidencia />
            <p className="txt-sm txt-dim" style={{ maxWidth: '78ch' }}>
              El QR identifica el lote. Al confirmar recepción, calidad, almacenamiento, despacho o entrega,
              se guarda un evento con fecha del servidor y responsable de la sesión. Los registros históricos
              no reciben confirmaciones inventadas; conservan la evidencia disponible. La entrada manual del
              código sirve como alternativa de captura, no como prueba física del paso por sí sola.
            </p>
          </div>
        </Tarjeta>

        <Tarjeta
          titulo="Qué pide el reto y dónde se demuestra"
          sub="Los siete criterios del brief, con la pantalla que los responde."
          sinPadding
        >
          <div className="tabla-wrap">
            <table className="tabla">
              <thead>
                <tr>
                  <th style={{ width: '32%' }}>El reto pide</th>
                  <th>Cómo se resuelve</th>
                  <th>Dónde verlo</th>
                </tr>
              </thead>
              <tbody>
                {CRITERIOS.map((c) => (
                  <tr key={c.pide}>
                    <td style={{ fontWeight: 600 }}>{c.pide}</td>
                    <td className="txt-sm txt-dim">{c.como}</td>
                    <td>
                      <Link to={c.donde} className="fila" style={{ gap: 5 }}>
                        {c.donde}
                        <Icono nombre="derecha" tam={12} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Tarjeta>

        <Tarjeta titulo="Límites de esta prueba de concepto" sub="Lo que no hace, dicho antes de que lo pregunten.">
          <ul className="pila-8" style={{ paddingLeft: 18 }}>
            <li className="txt-sm txt-dim">
              No persiste nada: cerrar la pestaña borra la sesión, la bitácora y los reportes emitidos.
              Una implantación real guardaría todo eso en la base de la Fundación.
            </li>
            <li className="txt-sm txt-dim">
              No envía correos. El informe se descarga; la entrega al destinatario sigue siendo manual.
            </li>
            <li className="txt-sm txt-dim">
              La autenticación es con cuentas y clave en la base, creadas por fundación en
              «Cuentas y roles». Sin backend encendido no se puede entrar.
            </li>
            <li className="txt-sm txt-dim">
              El portal del benefactor exige sesión y solo abre el del propio donante, pero el token que
              emite <code>/api/login</code> no caduca ni se renueva. En producción tendría que ser un
              testigo firmado y con vencimiento.
            </li>
            <li className="txt-sm txt-dim">
              Los gráficos nativos de Excel no se pueden generar desde JavaScript. El informe usa barras de
              datos de formato condicional —que sí son nativas— y deja el rango listo para insertar un
              gráfico con Alt+F1. En Power BI los gráficos los construye Power BI.
            </li>
          </ul>
        </Tarjeta>

        <Aviso tono="warn" titulo="Datos simulados">
          Todo el conjunto es ficticio y anonimizado, tal como estableció la Fundación en su esquema de
          exploración controlada. Nombres, correos, comprobantes, pesos, fechas y valores no corresponden a
          personas u organizaciones reales. {num(store.tablas.Donantes.length)} benefactores
          y {num(store.tablas.Organizaciones.length)} organizaciones, todos sintéticos.
        </Aviso>

        <Tarjeta titulo="Derivados del modelo" sub="Campos que la hoja de cálculo no trae y el sistema calcula.">
          <Defs
            columnas={2}
            items={Object.entries(FORMULAS).map(([clave, f]) => ({ label: clave, valor: f }))}
          />
        </Tarjeta>
      </div>
    </>
  );
}
