# Kernel Nutritivo

**Trazabilidad de alimentos recuperados y generación automática de reportes**
Fundación Banco de Alimentos Imbabura · Reto de Automatización de trazabilidad y reportes
Equipo **Red Bytes** · Hackathon de Innovación Aplicada, Yachay Tech

---

## Qué es

Una prueba de concepto que toma el libro de trazabilidad de la Fundación y, sin ninguna
intervención manual posterior, produce el informe personalizado de cada benefactor o aliado
en Excel, en modelo para Power BI, en CSV y en PDF.

El criterio central del reto es literal:

> *«Una vez cargados los datos, el sistema debería ser capaz de generar el reporte final sin
> que una persona tenga que construirlo manualmente.»*

Los datos viven en Postgres y el frontend los lee con `GET /api/datos`. La autenticación es con cuentas y clave; ningún dato operativo está empaquetado en el código.

## Arrancarlo

```bash
npm install
npm run dev          # http://localhost:5173
```

La aplicación abre leyendo la base de datos (`GET /api/datos`: requiere backend con datos, sembrados por el ETL desde `data/`). **No hay datos precargados en el código**: si el panel muestra contenido es
porque la lectura, la validación y el modelado funcionaron de verdad.

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Compilación para producción |
| `npm run lint` | Oxlint sobre `src/` |
| `npm run humo` | Pipeline completo en Node; escribe los cinco libros de Excel en `salida/` |
| `npm run verificar` | Abre las 26 rutas en Chrome sin interfaz, recoge errores y guarda capturas |
| `npm run verificar:oscuro` | Lo mismo en tema oscuro |

## Acceso y módulos

La aplicación abre en `/acceso`. El backend verifica correo y contraseña y aplica
permisos por rol. `/api/datos` requiere sesión; `/api/catalogos` está reservado a la Fundación.

Tras identificarse se elige un **módulo**, que decide tanto las pantallas como el conjunto
de datos:

| Módulo | Inicio | Ve |
|---|---|---|
| **Administración** | Panel general | La operación completa, sin restricciones |
| **Benefactor o aliado** | Mi impacto | Solo lo derivado de sus propias donaciones |
| **Organización receptora** | Mi impacto | Solo lo que ella recibió |

Los módulos acotados pasan por el mismo motor de alcance (`lib/scope/policy.js`) que gobierna
los informes. Ocultar un enlace no bastaría, así que la misma función que filtra el menú
(`puedeAbrir`) guarda las rutas: escribir `/lotes` a mano desde un módulo de benefactor
redirige a su inicio. `npm run verificar:acceso` lo comprueba en un navegador real.

Cuentas de demostración, las tres con la clave `kernel-demo-2026`. Las crea la Fundación
desde «Cuentas y roles»; si la base está recién sembrada, la primera cuenta se crea sin sesión
(`POST /api/usuarios`) y a partir de ahí hace falta ser fundación.

| Correo | Módulo |
|---|---|
| `operaciones@bancoalimentos.org` | Administración |
| `don-021@example.org` | Benefactor (Mayorista La Pradera) |
| `org-006@example.org` | Organización receptora (Centro Infantil Semillas) |

La sesión vive en `sessionStorage` y muere al cerrar la pestaña.

## Flujo de uso alineado con el reto

1. **Resumen de impacto (`/`)**: cuatro indicadores principales, acceso a informes preparados y seguimiento de los alimentos. Los indicadores operativos adicionales se despliegan cuando se necesitan.
2. **Cargar datos (`/ingesta`)**: recibe un libro `.xlsx`, `.xlsm` o `.xls` con las hojas del modelo. Valida las relaciones en el navegador, lo guarda en Postgres vía `POST /api/carga` y genera automáticamente un informe por benefactor, con su período acordado, sin tener que entrar a Reportes. Al iniciar, los datos se leen de la base (`GET /api/datos`).
3. **Informes de impacto (`/reportes`)**: busca al benefactor, abre su documento o descarga su Excel. La personalización de destinatario, período y formatos queda en una sección desplegable.
4. **Trazabilidad y QR (`/trazabilidad`)**: consulta un lote, acta o comprobante, descarga su etiqueta y confirma recepción, calidad, almacenamiento, despacho o entrega. Los eventos se conservan en Postgres y aparecen en informes y Excel.

Una carga con errores bloqueantes conserva el último conjunto válido y sus informes. Una carga válida reemplaza tanto los datos como el registro de informes, evitando mezclar archivos. Los avisos se declaran en el resultado. Los informes se preparan en memoria durante la sesión: **preparado no significa enviado**. No se envían correos ni se comparten datos automáticamente. Al recargar el navegador se relee la base de datos.

La navegación prioriza las tareas del reto; registros y transparencia se encuentran en grupos desplegables. Se conserva el acceso al origen de las cifras, los filtros por destinatario y las exportaciones existentes. La interfaz funciona en escritorio y móvil, con temas claro y oscuro.

### Verificación de la experiencia

Con `npm run dev` activo en el puerto 5173:

- `npm run verificar`: revisión de las 26 rutas en escritorio.
- `npm run verificar:oscuro`: revisión en tema oscuro.
- `npm run verificar:movil`: revisión a 390 px, incluyendo desbordamientos.
- `npm run verificar:acceso`: login, selección de módulo y bloqueo de rutas ajenas.
- `npm run verificar:flujo`: carga válida e inválida, conservación de datos, informes automáticos, búsqueda sin tildes, descarga y lectura del Excel, documento, fechas inválidas, trazabilidad y menú móvil.
- `npm run humo`: pipeline y exportaciones fuera del navegador.

Las capturas quedan en `capturas/` y los archivos de prueba en `salida/`, ambos ignorados por Git.

La [auditoría actual](auditoria-ui-trazabilidad.md) detalla pruebas y pendientes: ocultación de campos en la API, coordenadas originales de Excel, medición del ahorro manual y cámara de teléfono.

`npm run verificar:checkpoints` prueba QR, persistencia, saldo e informe contra el backend local y elimina sus propios registros de prueba. El QR identifica el lote; la confirmación registra la declaración del operador, no modifica cantidades.

## El recorrido de 5 minutos

1. **`/ingesta`** — Suelta el `.xlsm`. Se ve el acta con las 19 comprobaciones.
2. **`/trazabilidad`** — Pega `ACT-00001` (el número del acta física, no un id interno).
3. **`/trazabilidad/LOT-00001`** — Los 10 puntos de control, con su nivel de evidencia.
4. **`/reportes`** — Elige un benefactor. Revisa su informe preparado automáticamente y descarga el Excel.
5. **`/portal/DON-021`** — Lo que abre el benefactor.
6. **`/alcance`** — La matriz de visibilidad, comprobable en vivo.

---

## Cómo está modelada la trazabilidad

Tres capas que no compiten entre sí:

```
  LO QUE SE VE          10 puntos de control (el proceso que la Fundación reconoce)
        ↓
  LO QUE LO RESUELVE     6 uniones relacionales sobre las tablas que existen hoy
        ↓
  CONFIRMACIONES        eventos de confirmación QR persistidos en Postgres
```

**Los 10 puntos de control:**

```
① Organización donante  ② Donación/recuperación  ③ Recepción  ④ Control de calidad
⑤ Lote/inventario  ⑥ Almacenamiento  ⑦ Asignación  ⑧ Despacho  ⑨ Entrega
⑩ Organización beneficiaria
```

Cada uno declara **con qué puede probarse**:

| | Nivel | Significa |
|---|---|---|
| ✓ | Evidenciado | Consta en documentos o confirmaciones; depende del recorrido |
| ◐ | Derivado | Se deduce de columnas existentes, sin confirmación propia |
| ○ | Sin evidencia | Falta el documento o la confirmación correspondiente |

Declarar los huecos es deliberado: una cadena con diez flechas idénticas sugiere diez hechos
probados. Esta distingue lo que consta de lo que se infiere, que es lo que resiste una auditoría.

**`Detalle_entregas` es la pieza que lo hace posible.** Es la tabla puente que en la misma fila
lleva `id_lote` + `id_donante` + `id_organizacion` + `kg_entregados`. Sin ella solo hay totales;
con ella hay atribución kilo a kilo.

---

## Qué hace que sea verificable

**1. Procedencia hasta el registro.** Al leer Postgres, cada fila conserva tabla y clave primaria.
Las coordenadas del Excel se conocen durante la lectura, pero no se persisten después de importar.
No representan la celda original al releer la base.

**2. Fórmulas publicadas.** Ningún indicador es opaco. La fórmula viaja junto al número en
pantalla, en el Excel y en el PDF.

**3. Validación antes de reportar.** 19 comprobaciones en cuatro familias —estructura,
integridad referencial, consistencia de kilos, coherencia temporal—. La decisiva: *lo que cada
lote declara haber distribuido debe coincidir con la suma de sus líneas de entrega*. Un error
bloquea; un aviso se carga pero **queda declarado en el sello del informe**.

**4. Folio, huella y bitácora encadenada.** Cada informe lleva folio y SHA-256 reproducible:
los mismos datos producen la misma huella, y si cambia un kilo la huella cambia. La bitácora
guarda en cada entrada el hash de la anterior.

**5. Alcance aplicado en el origen.** El error habitual es filtrar la vista pero exportar el
conjunto completo. Aquí la vista acotada es la única fuente del Excel, el Power BI, los CSV,
el PDF y el portal.

| | Fundación | Benefactor | Organización receptora |
|---|---|---|---|
| Sus kg, valor y raciones | ✓ | ✓ | ✓ |
| A qué organizaciones llegó lo suyo | ✓ | ✓ | — |
| Quién donó lo que recibió | ✓ | ✗ | configurable |
| Otros benefactores · mermas ajenas · costos | ✓ | ✗ | ✗ |

---

## Las tres salidas

**Informe `.xlsx`** — Lo abre el destinatario. 10–12 hojas: portada con sello y huella, resumen
con fórmulas, evolución, recuperaciones, productos, destino, territorio, trazabilidad línea a
línea, calidad y metodología. Totales con `SUM()` vivo, autofiltro y panel congelado.

**Modelo Power BI `.xlsx`** — Lo abre el analista. Nueve tablas de Excel con nombre que Power BI
detecta solas: `Hecho_Entregas` (934), `Hecho_Lotes` (721), `Dim_Benefactor`, `Dim_Organizacion`,
`Dim_Producto`, `Dim_Donacion`, `Dim_Entrega`, `Dim_Tiempo` (fechas continuas) y
`Hecho_Incidencias`. Más `_Lea_me` con las relaciones y `Medidas_DAX` con 18 medidas listas.
Se puede exportar acotado a un solo benefactor.

**CSV y PDF** — Un archivo por tabla en UTF-8 con BOM, y la vista de documento imprimible. El
sistema respeta el campo `formato_preferido` de cada benefactor.

> **Límite conocido:** ninguna librería JavaScript puede crear gráficos nativos de `.xlsx`. El
> informe usa barras de datos de formato condicional —que sí son nativas y se recalculan al
> filtrar— y deja el rango preparado para insertar un gráfico con `Alt+F1`.

---

## Estructura

```
src/
├─ lib/                     motor, sin una sola línea de React
│  ├─ ingest/    schema.js           esquema derivado del Diccionario del libro
│  │             parseWorkbook.js    lectura tolerante + procedencia por celda
│  ├─ validate/  validate.js         las 19 comprobaciones
│  ├─ model/     buildStore.js       índices O(1) y campos derivados
│  ├─ trace/     chain.js            los 10 puntos de control
│  ├─ metrics/   aggregate.js        group-by declarativo e indicadores
│  ├─ scope/     policy.js           qué ve cada rol
│  ├─ report/    generate.js         el reporte, narrativa incluida
│  │             folio.js            folio y huella reproducible
│  ├─ export/    toXlsx.js  toCsv.js  estiloXlsx.js
│  ├─ bitacora.js                    cadena de hashes
│  └─ format.js                      es-EC en un solo sitio
├─ components/              piezas compartidas (tabla, gráficos, cadena, KPI…)
├─ pages/                   18 pantallas
├─ state/                   pipeline de arranque y registro de reportes
└─ styles/                  tokens · base · componentes · impresión
scripts/                    humo y verificación en navegador
```

La capa `lib/` no importa React. Cambiar el origen de datos —del `.xlsm` en navegador a la API
de `backend/`— toca `state/DatosProvider.jsx` y poco más.

## Decisiones de diseño

**Color calculado, no elegido.** La paleta categórica y la rampa secuencial se derivaron con
un validador de paletas contra las superficies reales de la aplicación (los scripts de
búsqueda dependían de una herramienta externa y no se incluyen en esta copia). Los seis controles pasan en ambos temas: banda de luminosidad, piso de croma,
ΔE bajo daltonismo 8,4, visión normal 19,3 y contraste ≥ 3:1 en los ocho slots.

**Un solo eje, siempre.** Dos magnitudes de escala distinta son dos gráficos, nunca dos escalas.

**Color + texto en todo estado.** Ninguna insignia comunica solo con color: el informe se imprime
en blanco y negro con frecuencia.

## Supuestos declarados

| | Valor | Origen |
|---|---|---|
| Ración | 0,45 kg | Lo declara la Fundación en la hoja `Catalogos` |
| Valor USD | catálogo de productos | Precio de mercado de referencia, **no** un importe pagado |
| CO₂e evitado | 2,5 kg por kg | Promedio de literatura. **Estimación divulgativa, no medición** |
| Personas alcanzadas | cobertura de las organizaciones | No se suman entregas: contaría dos veces a la misma persona |

Todo esto está publicado en `/acerca`, junto a los límites de la prueba de concepto.

## Datos

Conjunto simulado y anonimizado, conforme al esquema de exploración controlada de la Fundación.
24 benefactores, 240 donaciones, 721 lotes, 934 líneas de entrega, 910 entregas,
20 organizaciones receptoras, 48 incidencias. **Nada corresponde a personas u organizaciones reales.**

## Pila

React 19 · Vite 8 · React Router 7 · SheetJS 0.20.3 (lectura) · ExcelJS (escritura) · SVG propio
para los gráficos. Sin dependencias de UI ni de gráficos.
