"""Cliente LLM (Groq por defecto, compatible con cualquier API estilo OpenAI).

PRINCIPIO DE DISEÑO: OpenRouter/Groq no debe procesar repetidamente los datos.
El modelo debe enseñar al pipeline a interpretar estructuras desconocidas para
que futuras ejecuciones se resuelvan localmente.

Por eso aquí solo hay llamadas PEQUEÑAS y de aprendizaje:
  map_columns()    encabezados desconocidos -> claves del esquema
  map_labels()     etiquetas desconocidas   -> claves del esquema
  enrich_products() productos desconocidos  -> metadatos referenciales (a pending)
`extract()` (documento entero -> filas) queda como escape de último recurso.
"""
import json
import os
import sys
from functools import cache
from pathlib import Path

from openai import OpenAI

from .catalog import STATS
from .prompt import COLUMN_MAPPING_PROMPT, LABEL_MAPPING_PROMPT, PRODUCT_ENRICH_PROMPT, SYSTEM_PROMPT

BASE_URL = os.getenv("IE_BASE_URL", "https://api.groq.com/openai/v1")
# Orden de intento; si uno da 429/error se prueba el siguiente. NO es "del más barato al
# más capaz": medido sobre COLUMN_MAPPING_PROMPT con 7 encabezados reales, gpt-oss-20b
# acierta 7/7 y qwen3.8-27b 5/7 (3 de 3 intentos, temperatura 0). qwen niega
# "Bultos entregados" y "Kilos por bulto", y una negación se guarda en memoria: el campo
# se perdería en todas las corridas futuras. Por eso el barato va al final.
MODELS = os.getenv("IE_MODEL", "openai/gpt-oss-20b,openai/gpt-oss-120b,qwen/qwen3.8-27b").split(",")
VISION_MODEL = os.getenv("IE_VISION_MODEL", "")  # vacío: el proveedor no tiene visión
MAX_TOKENS = int(os.getenv("IE_MAX_TOKENS", "8192"))


def _env(key):
    if os.getenv(key):
        return os.environ[key]
    try:
        for line in Path(".env").read_text().splitlines():  # formato: CLAVE = valor
            k, _, v = line.partition("=")
            if k.strip() == key:
                return v.strip()
    except OSError:
        pass
    return None


def _api_key():
    key = _env("API_KEY")
    if not key:
        raise RuntimeError("Falta API_KEY (env o .env)")
    return key


@cache
def _client():
    return OpenAI(base_url=_env("IE_BASE_URL") or BASE_URL, api_key=_api_key(), max_retries=2, timeout=300)


def parse_json_array(s):
    start, end = s.find("["), s.rfind("]")
    if start < 0 or end < start:
        raise ValueError(f"Respuesta sin arreglo JSON: {s[:200]!r}")
    data = json.loads(s[start:end + 1])  # JSONDecodeError es ValueError
    if not isinstance(data, list):
        raise ValueError("La respuesta no es un arreglo")
    return data


def parse_json_object(s):
    start, end = s.find("{"), s.rfind("}")
    if start < 0 or end < start:
        raise ValueError(f"Respuesta sin objeto JSON: {s[:200]!r}")
    data = json.loads(s[start:end + 1])
    if not isinstance(data, dict):
        raise ValueError("La respuesta no es un objeto")
    return data


def build_messages(chunk, system=SYSTEM_PROMPT, vision=False):
    content = [{"type": "text", "text": chunk["text"]}]
    if vision:
        content += [{"type": "image_url", "image_url": {"url": u}} for u in chunk["images"]]
    return [{"role": "system", "content": system}, {"role": "user", "content": content}]


def complete(chunk, system=SYSTEM_PROMPT):
    """Prueba los modelos en orden; el primero que responde gana."""
    models = [VISION_MODEL] if (chunk["images"] and VISION_MODEL) else MODELS
    if chunk["images"] and not VISION_MODEL:
        print("WARNING: el proveedor no tiene modelo con visión; se ignoran las imágenes "
              "(define IE_VISION_MODEL)", file=sys.stderr)
    messages = build_messages(chunk, system, vision=bool(VISION_MODEL))
    error = None
    for model in models:
        try:
            r = _client().chat.completions.create(
                model=model.strip(), max_tokens=MAX_TOKENS, temperature=0, messages=messages)
            uso = getattr(r, "usage", None)
            if uso:  # lo que de verdad se gastó, no una estimación
                STATS["prompt_tokens"] += uso.prompt_tokens or 0
                STATS["completion_tokens"] += uso.completion_tokens or 0
            text = r.choices[0].message.content or ""
            if text.strip():
                return text
            error = ValueError(f"{model}: respuesta vacía")
        except Exception as e:  # 429, 5xx, modelo retirado: el siguiente de la lista
            error = e
            print(f"WARNING: {model} falló ({e.__class__.__name__}); probando el siguiente",
                  file=sys.stderr)
    raise error or ValueError("Sin modelos configurados")


def _object(text, system, complete=complete):
    chunk = {"text": text, "images": []}
    try:
        return parse_json_object(complete(chunk, system=system))
    except ValueError:  # un reintento: a veces devuelven prosa en lugar de JSON
        return parse_json_object(complete(chunk, system=system))


# ---------------------------------------------------------------- aprendizaje
def map_columns(unknown_columns, known=None, complete=complete):
    """Columnas desconocidas (+ muestras) -> {columna: clave o null}. UNA llamada.

    Contexto mínimo: solo encabezado, dtype y 3 valores de ejemplo. Nunca las filas.
    """
    lines = [f'- "{c["column"]}" (dtype {c.get("dtype", "?")}) ejemplos: {c.get("samples", [])}'
             for c in unknown_columns]
    text = "Columnas desconocidas:\n" + "\n".join(lines)
    if known:
        text += f"\n\nColumnas de la misma tabla que YA sabemos interpretar: {json.dumps(known, ensure_ascii=False)}"
    return _object(text, COLUMN_MAPPING_PROMPT, complete)


def map_labels(unknown_labels, complete=complete):
    """Etiquetas desconocidas (+ valor y línea) -> {etiqueta: clave o null}. UNA llamada."""
    lines = [f'- "{l["label"]}" = {l.get("value", "")!r}   [{l.get("context", "")}]'
             for l in unknown_labels]
    return _object("Etiquetas desconocidas:\n" + "\n".join(lines), LABEL_MAPPING_PROMPT, complete)


def enrich_products(names, complete=complete):
    """Nombres de producto desconocidos -> {nombre: {campos referenciales}} en UNA llamada."""
    return _object("Productos:\n" + "\n".join(f"- {n}" for n in names), PRODUCT_ENRICH_PROMPT, complete)


# ---------------------------------------------------------------- escape
def extract(chunks, complete=complete):
    """ÚLTIMO RECURSO: manda el documento al modelo fila por fila.

    Solo se usa cuando la extracción local no consiguió ni un producto (ver
    resolver.process_locally). Es exactamente el patrón que este refactor evita.
    """
    items = []
    for chunk in chunks:
        try:
            items += parse_json_array(complete(chunk))
        except ValueError:
            items += parse_json_array(complete(chunk))  # un reintento; si falla de nuevo, se propaga
    return items
