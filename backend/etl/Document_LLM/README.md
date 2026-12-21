# Document_LLM — extracción documental incremental

Convierte documentos heterogéneos de recepción (CSV, XLSX/XLSM, PDF, DOCX, imagen)
en el JSON de 18 variables que alimenta `lotes` y `productos` en la base.

## El principio

> El LLM no debe procesar repetidamente los datos. El LLM debe enseñar al pipeline a
> interpretar estructuras desconocidas para que futuras ejecuciones se resuelvan localmente.

En vez de mandar cada fila al modelo, el pipeline resuelve todo lo que puede en
Python, junta lo que **no** supo interpretar y solo eso viaja al modelo, que
devuelve un *mapping* reutilizable. Ese mapping se guarda en disco: la próxima vez
cuesta 0 tokens.

```
archivo
  └─► proceso local            (mappings + catálogo + reglas + cálculos)
        └─► unknowns           (columnas, etiquetas, productos, conflictos)
              └─► modelo       SOLO los desconocidos, con contexto mínimo
                    └─► memoria local
                          └─► proceso local otra vez
                                └─► JSON de 18 campos
```

Como máximo **una** ronda de aprendizaje por archivo. Lo que siga sin resolverse
queda en `NaN` o en revisión humana: nunca se entra en un bucle modelo → reproceso → modelo.

## Uso

```bash
pip install -r requirements.txt
cp .env.example .env        # y pon tu API_KEY de Groq

python -m ie Datasets/inventario_ventas_ecuador_es.csv
python -m ie ../../../data/base_banco_alimentos_imbabura.xlsm -o salida.json

python -m ie archivo.pdf --trace traza.json --unknowns pendientes.json
python -m ie archivo.csv --rondas 0     # 100% local, sin gastar un solo token
```

El JSON sale por stdout; los logs y las métricas, por stderr.

## Módulos

| archivo | responsabilidad |
|---|---|
| `load.py` | archivo heterogéneo → bloques de texto/imagen; lector de QR local (OpenCV) |
| `table.py` | CSV/Excel **y las tablas dentro de PDF/DOCX** → ítems, **siempre en código**, con los mappings ya conocidos |
| `mappings.py` | memoria de encabezados y etiquetas; extracción de pares `Etiqueta: valor` |
| `catalog.py` | catálogo de productos: exacto → alias → cache → fuzzy |
| `schema.py` | las 18 claves, limpieza de valores, reglas y cálculos, conflictos |
| `unknowns.py` | estructura explícita de lo que no se pudo resolver |
| `resolver.py` | el ciclo de aprendizaje y la reejecución |
| `llm.py` | las tres llamadas pequeñas: columnas, etiquetas, productos |
| `prompt.py` | un prompt especializado por problema |

## Memoria en disco

| archivo | qué guarda | se promueve |
|---|---|---|
| `ie/mappings_columnas.json` | encabezado → clave del esquema | automático si la clave es válida |
| `ie/mappings_labels.json` | etiqueta de documento → clave | automático si la clave es válida |
| `ie/catalogo_productos.json` | datos referenciales por producto | **a mano** |
| `ie/catalog_pending.json` | productos desconocidos + sugerencia del modelo | **a mano** |
| `ie/knowledge_pending.json` | mappings dudosos o negados por el modelo | **a mano** |

Los mappings estructurales se guardan solos porque son verificables: o la clave
está entre las 18 o no. Los datos **referenciales** (vida útil, alérgenos) nunca
se promueven solos: van a `pending_review` y los revisa una persona.

## Las tres reglas

1. **El documento manda.** El catálogo solo escribe donde hay `NaN`. Si el documento
   dice 14 días y el catálogo 10, sale 14 y se emite un warning. Nunca al revés.
2. **Nada entra solo al catálogo.** Lo que propone el modelo queda en `pending_review`.
3. **Ante la duda, no se decide.** Un fuzzy de 88, dos columnas hacia la misma clave o
   una etiqueta ambigua van a `unknowns`, no a un match inventado.

## Datos

`Datasets/` trae los 3 CSV provisionales (inventario, ventas y desperdicio) con los
que se probó el pipeline. El workbook oficial vive en `data/` en la raíz del repo.

`Datasets/sinteticos/` trae 7 donantes ficticios en 4 formatos (CSV, XLSX, DOCX,
PDF) con convenciones de nombres distintas, más `verdad.json` con lo que cada
documento debe producir. Se regeneran con `python generar_documentos.py`.

## Demo del aprendizaje

```bash
python demo_aprendizaje.py     # corre los 3 sintéticos dos veces, contra el modelo real
```

Fase 1 (diccionario virgen): 2 llamadas. Fase 2 (entrenado): **0**. El tercer
archivo cuesta 0 desde su primera corrida, porque el primero ya enseñó sus
cabeceras. Resultados en CSV y el análisis completo en
[`docs/demo-aprendizaje.md`](docs/demo-aprendizaje.md).

La demo trabaja sobre una copia del diccionario (`demo/memoria/`) para ser
reproducible; el diccionario oficial no se toca. Para quedarte con lo aprendido:
`cp demo/memoria/columnas.json ie/mappings_columnas.json`.

## Benchmark contra la línea base

```bash
python benchmark.py     # nuestro pipeline vs `documento -> LLM -> todas las filas`
```

Medido sobre 7 archivos en 4 formatos, con ground truth exacto:

| sistema | peticiones | tokens | exactitud |
|---|---|---|---|
| **nuestro (entrenado)** | **1** | **4 322** | 97.2 % |
| línea base | 7 | 35 851 | 100 % |

Quitando el único PDF cuya tabla no tiene líneas (que siempre necesita el modelo),
el estado entrenado son **0 peticiones y 0 tokens** en 6 de 7 archivos. La línea
base gasta **717 tokens por fila**, siempre; nosotros pagamos una vez por formato.
Análisis completo, concesiones incluidas, en
[`docs/benchmark-vs-linea-base.md`](docs/benchmark-vs-linea-base.md).

## Tests

```bash
python -m pytest -q     # 90 tests
```
