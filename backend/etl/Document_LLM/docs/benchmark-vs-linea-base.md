# Benchmark: nuestro pipeline contra `documento → LLM → todas las filas`

Medido en vivo contra Groq el 2026-09-19 (`openai/gpt-oss-20b`). Reproducible:

```bash
python generar_documentos.py    # regenera los sintéticos desde una fuente de verdad
python benchmark.py             # mide los tres sistemas
```

## Qué se compara

| sistema | qué hace |
|---|---|
| `nuestro-frio` | diccionario recién sembrado: paga por las cabeceras y etiquetas nuevas |
| `nuestro-caliente` | diccionario ya entrenado: la estructura se resuelve en Python |
| `linea-base` | `llm.extract()`: el documento entero al modelo, **cada vez** |

Para aislar exactamente lo que aporta el **diccionario**, los tres pasan después por
el mismo `schema.normalize` (catálogo, reglas, cálculos, conflictos). La única
diferencia es **quién interpreta la estructura**.

7 archivos, 4 formatos, 50 filas con ground truth exacto en
`Datasets/sinteticos/verdad.json`.

## Resultado (`demo/benchmark/resultados/benchmark_resumen.csv`)

| sistema | peticiones | tokens entrada | tokens salida | **tokens totales** | segundos | ítems | exactitud |
|---|---|---|---|---|---|---|---|
| nuestro-frio | 10 | 6 207 | 7 528 | **13 735** | 144.4 | 50 | 97.2 % |
| **nuestro-caliente** | **1** | 1 461 | 2 861 | **4 322** | 37.8 | 50 | 97.2 % |
| linea-base | 7 | 11 400 | 24 451 | **35 851** | 159.3 | 50 | 100 % |

Esa única petición del estado caliente es toda de `donante_g_acta_sin_bordes.pdf`,
un PDF cuya tabla no tiene líneas. **Quitándolo, el estado estable es:**

| sistema | peticiones | tokens | segundos |
|---|---|---|---|
| **nuestro-caliente** | **0** | **0** | **0.4** |
| linea-base | 6 | 32 018 | 126.8 |

Seis de siete archivos, en cuatro formatos, se resuelven **sin tocar la red**.

## Por formato

| archivo | formato | nuestro (caliente) | línea base | exactitud nuestra |
|---|---|---|---|---|
| donante_a | csv | 0 pet · 0 tok · 0.01 s | 1 pet · 6 217 tok · 5.2 s | — |
| donante_b | csv | 0 pet · 0 tok · 0.00 s | 1 pet · 6 622 tok · 22.3 s | — |
| donante_c | csv | 0 pet · 0 tok · 0.00 s | 1 pet · 4 855 tok · 30.3 s | — |
| donante_d | **xlsx** | 0 pet · 0 tok · 0.01 s | 1 pet · 5 035 tok · 37.8 s | **100 %** |
| donante_e | **pdf** (tabla con líneas) | 0 pet · 0 tok · 0.35 s | 1 pet · 4 974 tok · 21.6 s | **100 %** |
| donante_f | **docx** | 0 pet · 0 tok · 0.00 s | 1 pet · 4 315 tok · 9.5 s | 88.9 % |
| donante_g | **pdf** (tabla sin líneas) | 1 pet · 4 322 tok · 37.4 s | 1 pet · 3 833 tok · 32.5 s | **100 %** |

## Por qué nuestro sistema es mejor

**1. El coste no crece con los datos.** La línea base gastó **717 tokens por fila
extraída**. Proyectado a los 2 990 registros reales de `Datasets/`: **2 143 890
tokens y 299 peticiones, por cada pasada**. Nuestro pipeline procesa esos mismos
2 990 registros con **0 peticiones y 0 tokens** (medido con `python -m ie
Datasets/*.csv --rondas 0`). El diccionario se paga una vez por *formato*, no una
vez por *fila*.

**2. Es reproducible; la línea base no.** Pedimos tres veces el mismo mapeo de
etiquetas con `temperature=0` y el modelo contestó distinto:

```
1 {'Lugar de origen': None}
2 {'Lugar de origen': 'canton'}
3 {'Lugar de origen': 'canton'}
```

En nuestro sistema esa tirada ocurre **una vez**; el resultado queda congelado en
disco y todas las corridas siguientes son idénticas byte a byte. La línea base
vuelve a tirar los dados en cada ejecución. Para un ETL que alimenta una base de
datos, eso es la diferencia entre una carga auditable y una que cambia sola.

**3. Funciona sin red.** El estado caliente de 6 de 7 archivos no hace una sola
petición: se puede procesar sin internet, sin cuota y sin que una caída del
proveedor detenga la recepción de donaciones.

**4. La latencia del proveedor deja de importar.** Los tiempos de arriba van de
0.00 s a 37 s para el mismo trabajo, porque Groq varía muchísimo. La línea base
está expuesta a esa varianza **siempre**. Un CSV de 1 000 filas son 100 peticiones
secuenciales: entre 8 y 60 minutos, cada vez. Nuestro estado caliente son
centésimas de segundo, deterministas.

**5. Es auditable.** Cada campo lleva de dónde salió (`--trace`), y lo que el
modelo no supo resolver queda explícito en `--unknowns` y en `pending_review`. De
la línea base solo se sabe que "el modelo lo dijo".

## Lo que la línea base hace mejor, y hay que decirlo

**Exactitud 100 % contra nuestro 97.2 %.** El único fallo nuestro fue la etiqueta
`Lugar de origen` del DOCX, que es genuinamente ambigua (¿provincia o cantón?). El
mapeador de etiquetas solo ve `Lugar de origen: Antonio Ante` y su línea; la línea
base ve el documento entero y deduce del contexto que `Provincia: Imbabura` ya está
ocupada. **El contexto mínimo es una concesión real, no solo una virtud.**

La mitigación ya existe y funcionó: una negación del modelo se guarda en
`knowledge_pending.json` con `status: pending_review` en vez de darse por buena.

**Un PDF sin líneas de tabla nunca será gratis.** pdfplumber no reconoce como tabla
un bloque de texto alineado sin bordes, y la estrategia por posición de texto
devuelve basura (parte el membrete en columnas falsas), así que no se usa. Esos
documentos caen al escape y cuestan lo mismo que la línea base, en cada corrida.
Si llegan seguido, lo que hay que atacar es el formato de origen o un extractor de
tablas dedicado, no el diccionario.

## Bugs que este benchmark destapó

Los cuatro estaban en el código antes de medir. Ninguno lo detectaban los tests ni
los CSV reales de `Datasets/`.

| # | bug | síntoma | arreglo |
|---|---|---|---|
| 1 | una tabla de recepción con columna de producto rara no preguntaba | `donante_a`: 10 filas → **0 ítems**, sin un solo unknown reportado | `MIN_SCHEMA_KEYS = 2` en `table.map_header` |
| 2 | una tabla dentro de un acta nunca podía preguntar | `donante_e/f/g`: provincia y cantón están en el membrete, la tabla mapea 0 claves → acta entera perdida | `preguntar=True` en `table.text_table_items` |
| 3 | `load._docx` ignoraba `<w:br/>` | el membrete de Word colapsaba en una línea (`…Antonio AnteProvincia: Imbabura`) y solo se leía la primera etiqueta | `re.sub(r"<w:(?:br\|cr)\b[^>]*/?>", "\n", xml)` |
| 4 | el escape miraba si la lista de ítems estaba vacía, no si había productos | un membrete leído sin ninguna fila se daba por documento resuelto, aunque el propio warning dice *"no encontró productos"* | `any(i["producto"] != NAN …)` en `resolver.escape_to_llm` |

Efecto medido de arreglarlos: la exactitud de nuestro sistema pasó de **25 %** a
**97.2 %**, y de 38 a 50 ítems extraídos.

## Archivos de resultados

| archivo | contenido |
|---|---|
| `demo/benchmark/resultados/benchmark.csv` | una fila por (archivo × sistema): segundos, peticiones, tokens, ítems, exactitud |
| `demo/benchmark/resultados/benchmark_resumen.csv` | los tres sistemas agregados |
| `Datasets/sinteticos/verdad.json` | ground truth: qué debía salir de cada documento |

## Nota sobre los tiempos

Los segundos incluyen la latencia de Groq, que varió entre 0.9 s y 38 s para la
misma clase de petición. **Las métricas fiables son peticiones y tokens**, que son
deterministas. El tiempo del estado caliente (0.00–0.35 s) sí es fiable: no hay red.
