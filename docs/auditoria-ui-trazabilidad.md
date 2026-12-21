# Auditoría de experiencia y trazabilidad

Fecha: 20 de septiembre de 2026. Evaluación del código y pruebas contra Postgres local. Los criterios funcionales proceden del brief; la confirmación mediante QR incorpora el acuerdo indicado por el usuario.

## Resultado frente al brief

| Criterio | Estado | Evidencia y límite |
|---|---|---|
| 1. Ingreso organizado | Cumple en los flujos probados | Importación validada y formularios autenticados. El frontend publica la nueva información después de guardarla y releerla de Postgres. |
| 2. Procesamiento y agrupación | Cumple en el conjunto probado | 3.049 filas, 68.247,27 kg entregados y 129.859 raciones estimadas; 19 controles sin errores ni advertencias. |
| 3. Correspondencia por benefactor | Parcial | API autenticada y registros acotados por identidad: 46 líneas del benefactor y 39 de la receptora probados, sin líneas ajenas. Falta aplicar en la respuesta API toda la política de ocultación de campos: los lotes de la receptora todavía incluyen valores, merma e identidad de origen que la política visual restringe. El filtrado de filas no equivale a esa ocultación. |
| 4. Reporte automático | Cumple en los flujos probados | La lectura de la base prepara informes; guardar un checkpoint recarga los datos y actualiza su sección en el informe y el Excel. No se envían correos automáticamente. |
| 5. Comprensible y adaptable | Verificado técnicamente; pendiente validar con operadores | 26 rutas revisadas en escritorio claro, escritorio oscuro y móvil de 390 px. Excel reabierto con 11 hojas y modelo Power BI con 9 tablas. Hace falta una sesión de tareas con personal de bodega. |
| 6. Correspondencia dato–presentación | Parcial | 3.049/3.049 filas identificadas por tabla y clave de Postgres. Se puede volver al registro; no se conserva la coordenada original del Excel después de importar. No presentar esa procedencia como evidencia de celda original. |
| 7. Reducción de pasos manuales | Automatización demostrada; ahorro pendiente de medir | QR identifica el lote, el servidor asigna responsable y hora, y los informes se actualizan al guardar. No existe una línea base manual comparable ni un porcentaje de ahorro defendible. |

La vulnerabilidad histórica de acceso anónimo a `/api/datos` ya no se reproduce: devuelve 401. En esta revisión se cerró además `/api/catalogos` a sesiones que no pertenecen a la Fundación. Estos resultados no equivalen a una auditoría de seguridad completa.

## Cambios realizados

- Navegación centrada en **Trazabilidad y QR**, **Informes de impacto** y resumen operativo; registros secundarios agrupados.
- Recorrido resumido en ingresar información, seguir y confirmar, e informes preparados. Texto introductorio reducido y detalles técnicos desplegables.
- Diez etapas de trazabilidad compactas, con distinción entre documento, deducción y ausencia de evidencia. Una entrega inexistente ya no aparece como evidenciada.
- Etiqueta QR descargable por lote y lector con cámara, lector USB o entrada manual. Cerrar el lector detiene la cámara.
- Confirmaciones persistentes de recepción, calidad, almacenamiento, despacho y entrega. El servidor exige sesión de Fundación, valida el código y la relación lote–entrega y asigna responsable y fecha. Los reintentos idénticos durante 30 segundos reutilizan el evento.
- Historial y checkpoints incluidos en los informes, Excel y huella del documento, con alcance por destinatario.
- Formularios de ingreso y entrega muestran el resultado guardado y enlaces a los lotes/QR y reportes. Si falla la actualización posterior, distinguen ese fallo de un fallo al guardar.
- Entregas actualizan el saldo del lote dentro de la transacción y descuentan las líneas repetidas del mismo lote al validar disponibilidad.
- Una importación fallida ya no publica datos locales como si hubieran quedado persistidos.

## Demostración sugerida

1. Entrar como Fundación y abrir **Trazabilidad y QR**.
2. Buscar un lote real; descargar e imprimir su etiqueta.
3. Escanearla desde la búsqueda o desde el formulario del lote.
4. Elegir punto de control y ubicación; para entrega, seleccionar un comprobante asociado.
5. Guardar y comprobar el evento en el historial; recargar para verificar persistencia.
6. Abrir el informe del benefactor y descargar el Excel: incluye la confirmación.

El QR identifica el lote. El registro acredita la confirmación del operador autenticado; por sí solo no prueba que el alimento se movió físicamente, no firma un comprobante y no cambia cantidades. La fecha es la del registro, no una fecha histórica reconstruida. El acceso a cámara en un teléfono requiere HTTPS y permiso del navegador; la excepción de `localhost` solo sirve en el propio equipo.

## Pruebas realizadas

- 28 pruebas unitarias frontend y 72 pruebas backend.
- Compilación de producción y análisis estático; existen advertencias React que se deben revisar, sin errores de lint.
- 26 rutas en tres configuraciones de pantalla/tema: sin excepciones de página ni desbordamiento horizontal detectado. Esto no sustituye una evaluación de accesibilidad completa.
- `verificar:datos`: API, procedencia, agregados, validación, informe reproducible y exportaciones contra Postgres.
- `verificar:checkpoints`: vídeo sintético con QR decodificado por el lector real, navegación, escritura en Postgres, recarga, evidencia, informe y reapertura del Excel. También inserta una entrega de prueba y verifica saldo y validación. Crea y elimina exclusivamente su fixture identificado con `AUDQR-…`.
- Sin acceso anónimo a datos, catálogos o escritura de checkpoints.

Evidencia local de QR: `salida/auditoria/checkpoint-confirmado.png`, `salida/auditoria/informe-checkpoint.xlsx` y `salida/auditoria/checkpoints.json` (artefactos ignorados por Git). La prueba de vídeo simulado no sustituye probar iluminación, enfoque y permisos en un teléfono físico.

## Pendientes para cerrar la evaluación

1. Aplicar una política de columnas en la API para cada rol, y probar que campos restringidos no llegan al navegador. La opción de revelar origen debe autorizarse en el servidor.
2. Persistir archivo/importación, hoja y fila originales si se necesita auditoría hasta la celda; mantener tabla y clave para registros manuales.
3. Medir la misma tarea manual y automatizada con el mismo conjunto de datos: tiempo de ingreso, búsqueda del lote, comprobación y preparación del informe. Registrar tiempos reales de varios operadores/repeticiones y errores; no usar el tiempo de cálculo del motor como ahorro total del proceso.
4. Validar la cámara en teléfono y realizar una prueba de comprensión con personal de recepción, bodega y despacho.

No se declara cumplimiento total mientras estos límites sigan abiertos.
