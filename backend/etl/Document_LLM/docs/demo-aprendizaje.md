# Demo: cómo el diccionario aprende y deja de gastar tokens

Medido en vivo contra Groq el 2026-09-19. Reproducible:

```bash
python demo_aprendizaje.py
```

## Qué demuestra

Tres donantes ficticios con **tres convenciones de nombres distintas**, en
`Datasets/sinteticos/`:

| archivo | quién es | cómo llama a sus columnas |
|---|---|---|
| `donante_a_hacienda_pimampiro.csv` | productor agrícola | `Artículo`, `Bultos entregados`, `Kilos por bulto`, `Valor unitario USD`, `Temperatura de ingreso` |
| `donante_b_supermercado_otavalo.csv` | cadena de retail | `Descripción del producto`, `Und. entregadas`, `Peso neto por unidad (kg)`, `Temp. de ingreso (°C)` |
| `donante_c_cooperativa_cotacachi.csv` | cooperativa | **las mismas cabeceras que A** |

10 filas cada uno. C existe para demostrar lo único que importa: **un formato ya
entendido no vuelve a costar tokens, ni siquiera en un archivo que el sistema
nunca ha visto.**

## Resultado (`demo/resultados/corridas.csv`)

| fase | archivo | desconocidas | llamadas | aprendido | ítems | kg | diccionario |
|---|---|---|---|---|---|---|---|
| 1-virgen | donante_a | 7 | **1** | 7 | 10 | 3856.5 | 95 → 102 |
| 1-virgen | donante_b | 4 | **1** | 4 | 10 | 1277.5 | 102 → 106 |
| 1-virgen | donante_c | **0** | **0** | 0 | 10 | 8300.0 | 106 |
| 2-entrenado | donante_a | 0 | **0** | 0 | 10 | 3856.5 | 106 |
| 2-entrenado | donante_b | 0 | **0** | 0 | 10 | 1277.5 | 106 |
| 2-entrenado | donante_c | 0 | **0** | 0 | 10 | 8300.0 | 106 |

Tres cosas que leer en esa tabla:

1. **B entró con 4 desconocidas, no 5.** `Valor unitario USD` ya lo había aprendido
   A. El conocimiento cruza de un donante a otro.
2. **C costó 0 desde su primerísima corrida.** Nunca se había procesado, pero A ya
   había enseñado sus 7 cabeceras.
3. **El diccionario pasó de 95 a 106 entradas** y ahí se quedó: aprender es
   monótono y converge.

Total: **3 llamadas** (2 de columnas + 1 agrupada de productos) para 60 registros
en 6 corridas. El patrón que este pipeline evita (`documento → LLM → filas`) habría
costado 3 llamadas **por pasada**, o sea 18, y 299 por pasada sobre los CSV reales
de `Datasets/`.

## Lo que aprendió (`demo/resultados/diccionario_aprendido.csv`)

```
articulo                 -> producto
bultos entregados        -> unidades_recibidas
kilos por bulto          -> peso_unitario_kg
organizacion donante     -> nombre_organizacion
temperatura de ingreso   -> temperatura_recepcion_c
valor unitario usd       -> valor_referencial_usd_kg
guia de remision         -> (ninguna)
und entregadas           -> unidades_recibidas
peso neto por unidad kg  -> peso_unitario_kg
temp de ingreso c        -> temperatura_recepcion_c
codigo de barras         -> (ninguna)
```

Las claves se guardan normalizadas (sin tildes, sin puntuación), así que
`Temp. de Ingreso (°C)` y `TEMP DE INGRESO C` son el mismo dato.

## Qué viajó al modelo (`demo/resultados/llamadas_al_modelo.csv`)

```json
[{"column": "Bultos entregados", "samples": ["40", "25", "18"], "dtype": "object"}, ...]
```

Nombre de columna, tipo y **3 muestras**. Ni una fila completa, ni un nombre de
producto de más, ni el archivo. La respuesta es solo el mapping:

```json
{"Artículo": "producto", "Bultos entregados": "unidades_recibidas", "Guía de remisión": null}
```

## Salida (`demo/resultados/salida_18_variables.csv`)

30 filas × 18 variables. Ejemplo, con lo que puso cada capa:

| variable | valor | de dónde |
|---|---|---|
| `nombre_organizacion` | Hacienda La Pimampireña | columna aprendida |
| `producto` | Papa | columna aprendida |
| `unidades_recibidas` | 40.0 | columna aprendida |
| `peso_unitario_kg` | 25.0 | columna aprendida |
| `kg_recibidos` | **1000.0** | **calculado** (40 × 25) |
| `categoria`, `tipo_almacenamiento`, `vida_util_referencial_dias`… | Tubérculos, Ambiente, 25 | catálogo local |
| `temperatura_recepcion_c` | 18.5 | columna aprendida |

## Productos fuera del catálogo

`Chocho pelado 500 g`, `Melloco morado` y `Panela granulada` no están en
`catalogo_productos.json`. Se agruparon en **una sola llamada** y las sugerencias
quedaron en `demo/resultados/pendientes_revision_humana.json` con
`"status": "pending_review"`. **Nada entró solo al catálogo.**

## Hallazgo: el modelo por defecto estaba mal elegido

La primera corrida de esta demo salió con `kg_totales = 0` en A y C.
`qwen/qwen3.8-27b` —que iba primero en la lista por ser el más barato— **negó**
`Bultos entregados` y `Kilos por bulto` diciendo que no corresponden a ninguna clave.

Eso es peor que un error puntual: una negación **se guarda en memoria**, así que el
campo se habría perdido en todas las corridas futuras de ese donante. La red de
seguridad funcionó (las dos negaciones quedaron en `knowledge_pending.json` para
revisión humana), pero el dato no salía.

Medición con el mismo prompt y los mismos 7 encabezados, temperatura 0
(`docs/datos/comparacion_modelos.csv`):

| modelo | intento 1 | 2 | 3 | falla en |
|---|---|---|---|---|
| `openai/gpt-oss-20b` | 7/7 | 7/7 | 7/7 | — |
| `openai/gpt-oss-120b` | 7/7 | 7/7 | 7/7 | — |
| `qwen/qwen3.8-27b` | 5/7 | 5/7 | 5/7 | `Bultos entregados`, `Kilos por bulto` |

Por eso `ie/llm.py` ya **no** ordena los modelos de más barato a más capaz. El
razonamiento está en el comentario del propio código.

## Hallazgo: una tabla de recepción con columna de producto rara se perdía entera

El archivo A destapó un segundo agujero. `table.map_header` solo preguntaba por
columnas desconocidas si `producto` ya estaba mapeado. Como A llama `Artículo` a su
producto, el resultado era:

```
donante_a_hacienda_pimampiro.csv: 0 ítem(s) de 10 fila(s); 2 mapeadas, 7 desconocidas
sin resolver en local: {}
```

**10 filas → 0 ítems, sin un solo unknown reportado.** El sistema ni siquiera
preguntaba, y `knowledge_reuse_rate` decía 100%.

Ahora se pregunta cuando la tabla tiene `producto` **o** al menos
`MIN_SCHEMA_KEYS = 2` claves reconocidas. Las hojas que no son recepciones
(Entregas, Incidencias, diccionarios de datos) mapean 0 claves y siguen costando 0
tokens: verificado sobre los 3 CSV reales de `Datasets/`, que reportan exactamente
las mismas 8, 21 y 0 columnas desconocidas que antes del cambio.

## Archivos de resultados

| archivo | qué contiene |
|---|---|
| `demo/resultados/corridas.csv` | una fila por corrida: desconocidas, llamadas, aprendido, ítems, kg, tamaño del diccionario |
| `demo/resultados/diccionario_aprendido.csv` | cada mapping nuevo y en qué archivo se aprendió |
| `demo/resultados/salida_18_variables.csv` | las 30 filas de salida con las 18 variables |
| `demo/resultados/llamadas_al_modelo.csv` | qué viajó y qué volvió, por llamada, con su duración |
| `docs/datos/comparacion_modelos.csv` | la medición de los 3 modelos de Groq |
| `demo/resultados/pendientes_revision_humana.json` | productos desconocidos con sugerencia, en `pending_review` |

`demo/memoria/` es estado regenerable y está en `.gitignore`. La demo **no toca**
el diccionario oficial del repo: siembra una copia y trabaja sobre ella.
