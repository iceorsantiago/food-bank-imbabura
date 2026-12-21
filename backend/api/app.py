"""Kernel Nutritivo - API mínima de ingesta y distribución (DEV).

  GET  /api/salud                -> {"ok": true}
  GET  /api/catalogos            -> donantes, productos, organizaciones, lotes con saldo
  POST /api/ingresos             -> {donacion, lotes[], incidencia|null} en una transacción
  POST /api/entregas             -> {entrega, lineas[]} en una transacción
  GET  /api/impacto/:idDonante   -> {mensual, categorias} desde las vistas SQL
  POST /api/login                -> {correo, clave} valida hash y abre una sesion
  POST /api/logout               -> invalida el token Bearer actual
  GET  /api/sesion               -> usuario del token Bearer actual
  GET  /api/usuarios             -> lista de cuentas (solo fundacion)
  POST /api/usuarios             -> crea cuenta con rol (solo fundacion; bootstrap si tabla vacía)
  GET  /api/datos                -> las 10 tablas + parametros (fuente del frontend)
  POST /api/carga                -> sube un .xlsm y lo importa vía ETL (solo fundacion)

Sin ORM ni validación declarativa: los pre-chequeos son mensajes amigables,
la verdad la imponen los CHECK/FK/UNIQUE de db/schema.sql.

Arranque:
    pip install -r requirements.txt
    flask --app api.app run -p 8000
    (lee DATABASE_URL y API_PORT de entorno o backend/.env)
"""

import os
import re
import secrets

import psycopg2
import psycopg2.errors
import psycopg2.extras
from dotenv import load_dotenv
from flask import Flask, jsonify, request
from werkzeug.security import check_password_hash, generate_password_hash

load_dotenv()

DSN = os.environ.get("DATABASE_URL", "")
KG_POR_RACION = 0.45
DESTINOS_USO = ('Canasta alimentaria', 'Consumo directo', 'Preparación comunitaria')
ROLES_USUARIO = ('fundacion', 'benefactor', 'organizacion')
CORREO_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

DONANTES_COLS = "id_donante, nombre_organizacion, tipo_actor, sector, provincia, canton"
PRODUCTOS_COLS = (
    "id_producto, producto, categoria, tipo_almacenamiento,"
    " valor_referencial_usd_kg, unidad_base"
)
ORGANIZACIONES_COLS = "id_organizacion, nombre_organizacion, canton"
LOTES_SALDO_SQL = """
    SELECT l.id_lote, l.id_donante, l.id_producto,
           l.categoria, l.producto, l.valor_referencial_usd_kg,
           v.kg_saldo_calculado AS kg_saldo, l.fecha_recepcion
    FROM lotes l JOIN v_lotes_saldo_calculado v USING (id_lote)
    WHERE v.kg_saldo_calculado > 0.05 AND l.estado_lote IS DISTINCT FROM 'Distribuido'
    ORDER BY l.id_lote
"""

DONACION_COLS = [
    "id_donacion", "id_donante", "fecha_registro", "fecha_retiro",
    "fecha_recepcion", "canal", "motivo_recuperacion", "centro_recepcion",
    "numero_acta", "kg_declarados", "estado_donacion",
    "responsable_recepcion", "observaciones",
]
LOTE_COLS = [
    "id_lote", "id_donacion", "id_donante", "fecha_recepcion", "id_producto",
    "categoria", "producto", "lote_origen", "fecha_caducidad_preferente",
    "kg_recibidos", "kg_aceptados", "kg_descartados", "motivo_descarte",
    "unidades_recibidas", "peso_unitario_kg", "temperatura_recepcion_c",
    "resultado_control_calidad", "ubicacion_almacenamiento",
    "valor_referencial_usd_kg", "valor_recuperado_usd", "estado_lote",
    # kg_distribuidos / kg_saldo son rollups que nadie mantiene por trigger
    # (ver el comentario en schema.sql). Si el INSERT los deja en su DEFAULT 0,
    # un lote recien recibido nace ya desviado respecto de
    # v_lotes_saldo_calculado: aceptado 40, saldo 0. Se escriben explicitamente.
    "kg_distribuidos", "kg_saldo",
]
INCIDENCIA_COLS = [
    "id_incidencia", "id_lote", "id_donacion", "id_entrega",
    "fecha_incidencia", "tipo_incidencia", "severidad", "accion_aplicada",
    "estado_incidencia", "fecha_cierre", "observaciones",
]
ENTREGA_COLS = [
    "id_entrega", "fecha_entrega", "id_organizacion", "canton", "ruta",
    "responsable_entrega", "cargo_receptor", "numero_comprobante",
    "estado_entrega", "kg_entregados", "raciones_estimadas",
    "personas_alcanzadas_estimadas", "valor_entregado_usd", "observaciones",
]
DETALLE_COLS = [
    "id_detalle", "id_entrega", "fecha_entrega", "id_lote", "id_donante",
    "id_producto", "categoria", "id_organizacion", "kg_entregados",
    "unidades_equivalentes", "raciones_estimadas", "valor_entregado_usd",
    "destino_uso",
]


USUARIOS_COLS = [
    "correo", "nombre", "rol", "sujeto_id", "hash_clave",
]

#: Cuanto dura una sesion. Doce horas cubre una jornada entera de hackathon sin
#: obligar a reentrar, y sigue siendo una caducidad de verdad.
HORAS_DE_SESION = 12


def normalizar_correo(correo):
    return str(correo or "").strip().lower()


def validar_usuario(datos):
    """Pre-chequeo amigable para POST /api/usuarios (la DB impone el resto)."""
    if not str(datos.get("nombre") or "").strip():
        return "Falta el nombre."
    correo = normalizar_correo(datos.get("correo"))
    if not CORREO_RE.match(correo):
        return "Correo inválido."
    if len(str(datos.get("clave") or "")) < 8:
        return "La clave debe tener al menos 8 caracteres."
    rol = datos.get("rol")
    if rol not in ROLES_USUARIO:
        return f"Rol debe ser uno de: {', '.join(ROLES_USUARIO)}."
    sujeto = datos.get("sujeto_id") or None
    if rol == "fundacion" and sujeto:
        return "Fundación no lleva sujeto."
    if rol in ("benefactor", "organizacion") and not sujeto:
        return "Falta el sujeto (DON-### u ORG-###)."
    return None


def usuario_publico(fila):
    return {"correo": fila["correo"], "nombre": fila.get("nombre"),
            "rol": fila["rol"], "sujeto_id": fila.get("sujeto_id")}


def token_de_peticion():
    auth = request.headers.get("Authorization") or ""
    if auth.lower().startswith("bearer "):
        return auth[7:].strip() or None
    return None


def sesion_por_token(cur, token):
    if not token:
        return None
    # Una sesion caducada no es una sesion: el WHERE la descarta sin borrarla,
    # y la limpieza ocurre en el proximo login.
    cur.execute("SELECT u.correo, u.nombre, u.rol, u.sujeto_id"
                " FROM sesiones s JOIN usuarios u ON u.correo = s.correo"
                " WHERE s.token = %s AND s.expira_en > now();",
                (token,))
    fila = cur.fetchone()
    if not fila:
        return None
    return {"correo": fila["correo"], "nombre": fila.get("nombre"),
            "rol": fila["rol"], "sujeto_id": fila.get("sujeto_id")}


def exigir_fundacion(cur):
    """(sesion, None) si quien llama es fundacion; si no, (None, respuesta de error).

    Escribir en la base es privilegio de la Fundacion. El cliente ya esconde las
    pantallas de registro a los roles acotados, pero esconder un formulario no
    protege un endpoint: sin esto, cualquiera con curl inserta donaciones y
    entregas. La comprobacion tiene que estar donde se escribe el dato.
    """
    actual = sesion_por_token(cur, token_de_peticion())
    if not actual:
        return None, (jsonify({"error": "Sesion requerida."}), 401)
    if actual["rol"] != "fundacion":
        return None, (jsonify({"error": "Solo la Fundacion puede registrar movimientos."}), 403)
    return actual, None


def negar_si_no_es_fundacion():
    """Guarda de entrada para los endpoints de escritura. None si puede pasar.

    Abre su propia conexion para poder ejecutarse *antes* de validar el cuerpo:
    a quien no tiene permiso se le responde 401/403, no 400 por un campo mal
    puesto. Filtrar primero por identidad y despues por forma tambien evita
    describirle el esquema a un desconocido a base de mensajes de validacion.
    """
    try:
        conn = get_conn()
    except RuntimeError as e:
        return jsonify({"error": str(e)}), 500
    try:
        with conn, conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            _, negado = exigir_fundacion(cur)
            return negado
    finally:
        conn.close()


def get_conn():
    if not DSN:
        raise RuntimeError("Falta DATABASE_URL (ver backend/.env.example).")
    return psycopg2.connect(DSN)


def entidad_existe(cur, tabla, columna, valor):
    cur.execute(f"SELECT 1 FROM {tabla} WHERE {columna} = %s;", (valor,))
    return cur.fetchone() is not None


def create_app():
    app = Flask(__name__)

    @app.after_request
    def cors(resp):
        # ponytail: dev local sin flask-cors; restringir origen al endurecer.
        resp.headers["Access-Control-Allow-Origin"] = "*"
        resp.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization"
        resp.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
        return resp

    @app.get("/")
    def ayuda():
        return jsonify({
            "api": "kernel-nutritivo",
            "rutas": ["GET /api/salud", "GET /api/catalogos",
                      "POST /api/ingresos", "POST /api/entregas",
                      "GET /api/impacto/<idDonante>",
                      "POST /api/login", "POST /api/logout", "GET /api/sesion",
                      "GET /api/usuarios", "POST /api/usuarios",
                      "GET /api/datos", "POST /api/carga", "POST /api/checkpoints"],
        })

    @app.get("/api/salud")
    def salud():
        return jsonify({"ok": True})

    @app.get("/api/catalogos")
    def catalogos():
        negado = negar_si_no_es_fundacion()
        if negado:
            return negado
        tipo = (request.args.get("tipo") or "donantes,productos").lower()
        out = {}
        try:
            conn = get_conn()
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500
        try:
            with conn, conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
                if "donantes" in tipo:
                    cur.execute(f"SELECT {DONANTES_COLS} FROM donantes ORDER BY nombre_organizacion;")
                    out["donantes"] = cur.fetchall()
                if "productos" in tipo:
                    cur.execute(f"SELECT {PRODUCTOS_COLS} FROM productos ORDER BY producto;")
                    out["productos"] = [
                        {**r, "valor_referencial_usd_kg": num(r["valor_referencial_usd_kg"])}
                        for r in cur.fetchall()
                    ]
                if "organizaciones" in tipo:
                    cur.execute(f"SELECT {ORGANIZACIONES_COLS} FROM organizaciones ORDER BY nombre_organizacion;")
                    out["organizaciones"] = cur.fetchall()
                if "lotes" in tipo:
                    cur.execute(LOTES_SALDO_SQL)
                    out["lotes"] = [
                        {**r, "valor_referencial_usd_kg": num(r["valor_referencial_usd_kg"]),
                         "kg_saldo": float(r["kg_saldo"]),
                         "fecha_recepcion": str(r["fecha_recepcion"])}
                        for r in cur.fetchall()
                    ]
        finally:
            conn.close()
        return jsonify(out)

    @app.post("/api/ingresos")
    def crear_ingreso():
        negado = negar_si_no_es_fundacion()
        if negado:
            return negado
        body = request.get_json(force=True, silent=True) or {}
        donacion = body.get("donacion") or {}
        lotes = body.get("lotes") or []
        incidencia = body.get("incidencia")

        error = validar_ingreso(donacion, lotes, incidencia)
        if error:
            return jsonify({"error": error}), 400
        if not isinstance(lotes, list) or not lotes:
            return jsonify({"error": "Incluye al menos un lote."}), 400

        conn = None
        try:
            conn = get_conn()
            with conn, conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
                # Pre-chequeos amigables; los CHECK/FK finales los pone Postgres.
                if not entidad_existe(cur, "donantes", "id_donante", donacion.get("id_donante")):
                    return jsonify({"error": f"Donante {donacion.get('id_donante')} no existe."}), 400
                if donacion.get("numero_acta") and entidad_existe(
                        cur, "donaciones", "numero_acta", donacion["numero_acta"]):
                    return jsonify({"error": f"El acta {donacion['numero_acta']} ya existe."}), 409
                for lote in lotes:
                    if not entidad_existe(cur, "productos", "id_producto", lote.get("id_producto")):
                        return jsonify({"error": f"Producto {lote.get('id_producto')} no existe."}), 400

                insertar(cur, "donaciones", DONACION_COLS, donacion)
                for lote in lotes:
                    # Un lote que acaba de entrar no ha distribuido nada:
                    # su saldo es todo lo que se acepto.
                    lote["kg_distribuidos"] = 0
                    lote["kg_saldo"] = float(lote.get("kg_aceptados") or 0)
                    insertar(cur, "lotes", LOTE_COLS, lote)
                if incidencia:
                    insertar(cur, "incidencias", INCIDENCIA_COLS, incidencia)
        except psycopg2.errors.UniqueViolation as e:
            return jsonify({"error": "ID o acta duplicados.", "detalle": recortar(e)}), 409
        except (psycopg2.errors.CheckViolation, psycopg2.errors.ForeignKeyViolation,
                psycopg2.errors.NotNullViolation) as e:
            return jsonify({"error": "La base rechazó el ingreso.", "detalle": recortar(e)}), 400
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500
        finally:
            if conn is not None:
                conn.close()
        return jsonify({
            "ok": True,
            "id_donacion": donacion.get("id_donacion"),
            "nLotes": len(lotes),
            "conIncidencia": incidencia is not None,
        }), 201

    @app.post("/api/entregas")
    def crear_entrega():
        """Una entrega + sus líneas de la fact table, en una sola transacción.

        El cliente manda cabecera y kg por línea; el servidor deriva
        id_donante/id_producto/id_organizacion/fecha_entrega, raciones y valor,
        y valida saldo y cronología contra los lotes reales.
        """
        negado = negar_si_no_es_fundacion()
        if negado:
            return negado
        body = request.get_json(force=True, silent=True) or {}
        entrega = body.get("entrega") or {}
        lineas = body.get("lineas") or []

        error = validar_entrega(entrega, lineas)
        if error:
            return jsonify({"error": error}), 400

        conn = None
        try:
            conn = get_conn()
            with conn, conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
                if not entidad_existe(cur, "organizaciones", "id_organizacion",
                                      entrega.get("id_organizacion")):
                    return jsonify({"error": f"Organización {entrega.get('id_organizacion')} no existe."}), 400
                if entrega.get("numero_comprobante") and entidad_existe(
                        cur, "entregas", "numero_comprobante", entrega["numero_comprobante"]):
                    return jsonify({"error": f"El comprobante {entrega['numero_comprobante']} ya existe."}), 409

                filas = []
                reservado = {}
                for i, lin in enumerate(lineas, 1):
                    cur.execute(
                        "SELECT l.id_donante, l.id_producto, l.categoria, l.producto,"
                        " l.fecha_recepcion, l.valor_referencial_usd_kg,"
                        " COALESCE((SELECT SUM(de.kg_entregados) FROM detalle_entregas de"
                        " WHERE de.id_lote = l.id_lote), 0) AS ya_distribuido,"
                        " l.kg_aceptados"
                        " FROM lotes l WHERE l.id_lote = %s FOR UPDATE OF l;", (lin.get("id_lote"),))
                    lote = cur.fetchone()
                    if not lote:
                        return jsonify({"error": f"Línea #{i}: lote {lin.get('id_lote')} no existe."}), 400
                    try:
                        kg_lin = float(lin["kg_entregados"])
                    except (TypeError, ValueError):
                        return jsonify({"error": f"Línea #{i}: kg inválidos."}), 400
                    if kg_lin <= 0:
                        return jsonify({"error": f"Línea #{i}: kg debe ser mayor a 0."}), 400
                    saldo = float(lote["kg_aceptados"] or 0) - float(lote["ya_distribuido"] or 0) - reservado.get(lin['id_lote'], 0)
                    if kg_lin - saldo > 0.01:
                        return jsonify({"error": f"Línea #{i}: {lin.get('id_lote')} sin saldo "
                                                 f"(pide {kg_lin}, quedan {saldo:.2f})."}), 400
                    reservado[lin['id_lote']] = reservado.get(lin['id_lote'], 0) + kg_lin
                    if str(lote["fecha_recepcion"]) > entrega["fecha_entrega"]:
                        return jsonify({"error": f"Línea #{i}: entrega anterior a la recepción del lote."}), 400
                    ref = lote["valor_referencial_usd_kg"]
                    filas.append({
                        "id_detalle": lin.get("id_detalle"),
                        "id_entrega": entrega["id_entrega"],
                        "fecha_entrega": entrega["fecha_entrega"],
                        "id_lote": lin.get("id_lote"),
                        "id_donante": lote["id_donante"],
                        "id_producto": lote["id_producto"],
                        "categoria": lin.get("categoria") or lote["categoria"],
                        "id_organizacion": entrega["id_organizacion"],
                        "kg_entregados": kg_lin,
                        "unidades_equivalentes": lin.get("unidades_equivalentes"),
                        "raciones_estimadas": lin.get("raciones_estimadas")
                        if lin.get("raciones_estimadas") is not None
                        else round(kg_lin / KG_POR_RACION),
                        "valor_entregado_usd": lin.get("valor_entregado_usd")
                        if lin.get("valor_entregado_usd") is not None
                        else (round(kg_lin * float(ref), 3) if ref is not None else None),
                        "destino_uso": lin.get("destino_uso"),
                    })

                kg_total = round(sum(f["kg_entregados"] for f in filas), 3)
                insertar(cur, "entregas", ENTREGA_COLS, {
                    **entrega,
                    "kg_entregados": kg_total,
                    "raciones_estimadas": round(kg_total / KG_POR_RACION),
                    "personas_alcanzadas_estimadas": entrega.get("personas_alcanzadas_estimadas"),
                    "valor_entregado_usd": round(sum(f["valor_entregado_usd"] or 0 for f in filas), 3),
                })
                for f in filas:
                    insertar(cur, "detalle_entregas", DETALLE_COLS, f)
                for lote_id in reservado:
                    cur.execute('''UPDATE lotes l SET
                        kg_distribuidos = v.kg_distribuidos_calculado,
                        kg_saldo = v.kg_saldo_calculado,
                        estado_lote = CASE WHEN v.kg_saldo_calculado <= 0.01 THEN 'Distribuido'
                            WHEN v.kg_distribuidos_calculado > 0 THEN 'Distribución parcial' ELSE 'Disponible' END
                        FROM v_lotes_saldo_calculado v WHERE l.id_lote = v.id_lote AND l.id_lote = %s''', (lote_id,))
        except psycopg2.errors.UniqueViolation as e:
            return jsonify({"error": "ID o comprobante duplicados.", "detalle": recortar(e)}), 409
        except (psycopg2.errors.CheckViolation, psycopg2.errors.ForeignKeyViolation,
                psycopg2.errors.NotNullViolation) as e:
            return jsonify({"error": "La base rechazó la entrega.", "detalle": recortar(e)}), 400
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500
        finally:
            if conn is not None:
                conn.close()
        return jsonify({"ok": True, "id_entrega": entrega.get("id_entrega"),
                        "nLineas": len(filas)}), 201

    @app.get("/api/impacto/<id_donante>")
    def impacto(id_donante):
        """Lo que el reporte del benefactor afirma, leído de las vistas SQL.

        Exige sesion: la Fundacion consulta a cualquiera, un benefactor solo a
        si mismo. Sin esta comprobacion bastaba recorrer DON-001..DON-024 para
        reconstruir el impacto de toda la red.
        """
        try:
            conn = get_conn()
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500
        try:
            with conn, conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
                actual = sesion_por_token(cur, token_de_peticion())
                if not actual:
                    return jsonify({"error": "Sesion requerida."}), 401
                if actual["rol"] != "fundacion" and actual.get("sujeto_id") != id_donante:
                    return jsonify({"error": "Fuera de tu alcance."}), 403
                cur.execute("SELECT * FROM v_impacto_donante_mensual WHERE id_donante = %s"
                            " ORDER BY periodo;", (id_donante,))
                mensual = [serializar(f) for f in cur.fetchall()]
                cur.execute("SELECT * FROM v_impacto_donante_categoria WHERE id_donante = %s"
                            " ORDER BY kg_entregados_total DESC;", (id_donante,))
                categorias = [serializar(f) for f in cur.fetchall()]
        finally:
            conn.close()
        return jsonify({"id_donante": id_donante, "mensual": mensual, "categorias": categorias})

    @app.post("/api/login")
    def login():
        body = request.get_json(force=True, silent=True) or {}
        correo = normalizar_correo(body.get("correo"))
        clave = body.get("clave") or ""
        if not correo or not clave:
            return jsonify({"error": "Faltan correo o clave."}), 400
        try:
            conn = get_conn()
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500
        try:
            with conn, conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
                cur.execute("SELECT correo, nombre, rol, sujeto_id, hash_clave"
                            " FROM usuarios WHERE correo = %s;", (correo,))
                fila = cur.fetchone()
                if not fila or not check_password_hash(fila["hash_clave"], clave):
                    return jsonify({"error": "Credenciales inválidas."}), 401
                token = secrets.token_urlsafe(32)
                # Barrer lo caducado en cada login evita una tarea programada
                # para algo que crece a razon de una fila por inicio de sesion.
                cur.execute("DELETE FROM sesiones WHERE expira_en <= now();")
                cur.execute("INSERT INTO sesiones (token, correo, expira_en)"
                            " VALUES (%s, %s, now() + make_interval(hours => %s));",
                            (token, correo, HORAS_DE_SESION))
                return jsonify({"token": token, "usuario": usuario_publico(fila)})
        finally:
            conn.close()

    @app.post("/api/logout")
    def logout():
        token = token_de_peticion()
        if not token:
            return jsonify({"error": "Sin sesión."}), 401
        try:
            conn = get_conn()
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500
        try:
            with conn, conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
                # Solo esta sesion. Cerrar en un dispositivo no debe cerrar el resto.
                cur.execute("DELETE FROM sesiones WHERE token = %s;", (token,))
                return jsonify({"ok": True})
        finally:
            conn.close()

    @app.get("/api/sesion")
    def sesion():
        try:
            conn = get_conn()
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500
        try:
            with conn, conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
                actual = sesion_por_token(cur, token_de_peticion())
                if not actual:
                    return jsonify({"error": "Sin sesión."}), 401
                return jsonify({"usuario": actual})
        finally:
            conn.close()

    @app.get("/api/usuarios")
    def listar_usuarios():
        try:
            conn = get_conn()
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500
        try:
            with conn, conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
                actual = sesion_por_token(cur, token_de_peticion())
                if not actual or actual["rol"] != "fundacion":
                    return jsonify({"error": "Solo fundación."}), 403
                cur.execute("SELECT correo, nombre, rol, sujeto_id FROM usuarios ORDER BY correo;")
                return jsonify({"usuarios": [dict(r) for r in cur.fetchall()]})
        finally:
            conn.close()

    @app.post("/api/usuarios")
    def crear_usuario():
        body = request.get_json(force=True, silent=True) or {}
        datos = {"nombre": body.get("nombre"), "correo": normalizar_correo(body.get("correo")),
                 "clave": body.get("clave") or "", "rol": body.get("rol"),
                 "sujeto_id": body.get("sujeto_id") or None}
        error = validar_usuario(datos)
        if error:
            return jsonify({"error": error}), 400
        try:
            conn = get_conn()
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500
        try:
            with conn, conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
                cur.execute("SELECT COUNT(*) AS n FROM usuarios;")
                total = (cur.fetchone() or {}).get("n", 0) or 0
                if total > 0:
                    actual = sesion_por_token(cur, token_de_peticion())
                    if not actual or actual["rol"] != "fundacion":
                        return jsonify({"error": "Solo fundación."}), 403
                if datos["rol"] == "benefactor" and not entidad_existe(
                        cur, "donantes", "id_donante", datos["sujeto_id"]):
                    return jsonify({"error": f"Donante {datos['sujeto_id']} no existe."}), 400
                if datos["rol"] == "organizacion" and not entidad_existe(
                        cur, "organizaciones", "id_organizacion", datos["sujeto_id"]):
                    return jsonify({"error": f"Organización {datos['sujeto_id']} no existe."}), 400
                if entidad_existe(cur, "usuarios", "correo", datos["correo"]):
                    return jsonify({"error": f"El correo {datos['correo']} ya existe."}), 409
                insertar(cur, "usuarios", USUARIOS_COLS, {
                    "correo": datos["correo"], "nombre": str(datos["nombre"]).strip(),
                    "rol": datos["rol"], "sujeto_id": datos["sujeto_id"],
                    "hash_clave": generate_password_hash(datos["clave"]),
                })
        except psycopg2.errors.UniqueViolation as e:
            return jsonify({"error": "Correo duplicado.", "detalle": recortar(e)}), 409
        except (psycopg2.errors.CheckViolation, psycopg2.errors.NotNullViolation) as e:
            return jsonify({"error": "La base rechazó el usuario.", "detalle": recortar(e)}), 400
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500
        finally:
            conn.close()
        return jsonify({"ok": True, "usuario": {"correo": datos["correo"],
                        "nombre": str(datos["nombre"]).strip(), "rol": datos["rol"],
                        "sujeto_id": datos["sujeto_id"]}}), 201

    @app.get("/api/datos")
    def datos():
        """Fuente del frontend: las tablas que el rol del usuario puede ver.

        Exige sesion y filtra en SQL. El frontend ya acotaba la vista, pero eso
        solo controla lo que se dibuja: quien abriera las herramientas del
        navegador o llamara al endpoint a mano se llevaba el conjunto entero.
        El alcance tiene que aplicarse donde nace el dato, no donde se pinta.

        - fundacion   -> todo.
        - benefactor  -> sus donaciones, sus lotes y las lineas que salieron de
                         ellos, con las entregas y organizaciones implicadas.
        - organizacion-> lo que recibio, con los lotes de los que salio. El
                         donante de origen se envia porque la cadena lo
                         necesita; que se muestre o no lo decide la politica de
                         alcance del cliente.

        Los catalogos y el diccionario son publicos para todos: son metadatos
        del modelo, no datos de nadie.
        """
        try:
            conn = get_conn()
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500
        try:
            with conn, conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
                actual = sesion_por_token(cur, token_de_peticion())
                if not actual:
                    return jsonify({"error": "Sesion requerida."}), 401
                rol, sujeto = actual["rol"], actual.get("sujeto_id")
                if rol != "fundacion" and not sujeto:
                    return jsonify({"error": "La cuenta no tiene sujeto asignado."}), 403

                def filas(tabla, columnas="*", where="", params=()):
                    cur.execute(f"SELECT {columnas} FROM {tabla} {where};", params)
                    return [serializar(dict(r)) for r in cur.fetchall()]

                if rol == "fundacion":
                    out = {
                        "donantes": filas("donantes"),
                        "productos": filas("productos"),
                        "organizaciones": filas("organizaciones"),
                        "donaciones": filas("donaciones"),
                        "lotes": filas("lotes"),
                        "entregas": filas("entregas"),
                        "detalle_entregas": filas("detalle_entregas"),
                        "incidencias": filas("incidencias"),
                        "catalogos": filas("catalogos"),
                        "diccionario": filas("diccionario"),
                    }
                else:
                    # Un unico predicado define el recorte; todo lo demas cuelga
                    # de las lineas que sobreviven, para que no quede ninguna
                    # fila hablando de un actor que este rol no puede ver.
                    col = "id_donante" if rol == "benefactor" else "id_organizacion"
                    det = f"WHERE {col} = %s"
                    out = {
                        "detalle_entregas": filas("detalle_entregas", where=det, params=(sujeto,)),
                        "lotes": filas(
                            "lotes",
                            where=("WHERE id_donante = %s" if rol == "benefactor" else
                                   "WHERE id_lote IN (SELECT id_lote FROM detalle_entregas"
                                   " WHERE id_organizacion = %s)"),
                            params=(sujeto,)),
                        "entregas": filas(
                            "entregas",
                            where=("WHERE id_entrega IN (SELECT id_entrega FROM detalle_entregas"
                                   f" WHERE {col} = %s)"),
                            params=(sujeto,)),
                        "catalogos": filas("catalogos"),
                        "diccionario": filas("diccionario"),
                        "productos": filas("productos"),
                    }
                    ids_lote = tuple(l["id_lote"] for l in out["lotes"]) or ("",)
                    out["donaciones"] = filas(
                        "donaciones",
                        where="WHERE id_donacion IN (SELECT id_donacion FROM lotes WHERE id_lote IN %s)",
                        params=(ids_lote,))
                    out["donantes"] = filas(
                        "donantes",
                        where="WHERE id_donante IN (SELECT id_donante FROM lotes WHERE id_lote IN %s)",
                        params=(ids_lote,))
                    ids_org = tuple({d["id_organizacion"] for d in out["detalle_entregas"]}) or ("",)
                    out["organizaciones"] = filas(
                        "organizaciones", where="WHERE id_organizacion IN %s", params=(ids_org,))
                    # Las incidencias de calidad son informacion de la Fundacion
                    # y de quien dono; una receptora no ve la merma ajena.
                    out["incidencias"] = filas(
                        "incidencias",
                        where="WHERE id_lote IN %s", params=(ids_lote,),
                    ) if rol == "benefactor" else []
                cur.execute("SELECT valor FROM parametros_simulacion WHERE clave = 'kg_por_racion';")
                fila = cur.fetchone()
                out["parametros"] = {"kg_por_racion": float(fila["valor"]) if fila else 0.45}
                if rol == 'fundacion':
                    out['eventos_trazabilidad'] = filas('eventos_trazabilidad', where='ORDER BY escaneado_en, id_evento')
                elif rol == 'benefactor':
                    out['eventos_trazabilidad'] = filas('eventos_trazabilidad',
                        columnas='id_evento, id_lote, id_entrega, tipo_evento, escaneado_en, ubicacion',
                        where='WHERE id_lote IN (SELECT id_lote FROM lotes WHERE id_donante = %s) ORDER BY escaneado_en, id_evento', params=(sujeto,))
                else:
                    out['eventos_trazabilidad'] = filas('eventos_trazabilidad',
                        columnas='id_evento, id_lote, id_entrega, tipo_evento, escaneado_en',
                        where="WHERE tipo_evento = 'Entrega' AND id_entrega IN (SELECT id_entrega FROM entregas WHERE id_organizacion = %s) ORDER BY escaneado_en, id_evento", params=(sujeto,))
        finally:
            conn.close()
        return jsonify(out)

    @app.post("/api/carga")
    def carga():
        """Sube un .xlsm y lo importa con el ETL (upsert idempotente). Solo fundación."""
        try:
            conn = get_conn()
        except RuntimeError as e:
            return jsonify({"error": str(e)}), 500
        try:
            with conn, conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
                actual = sesion_por_token(cur, token_de_peticion())
                if not actual or actual["rol"] != "fundacion":
                    return jsonify({"error": "Solo fundación."}), 403
        finally:
            conn.close()
        archivo = request.files.get("archivo")
        if not archivo or not archivo.filename:
            return jsonify({"error": "Falta el archivo."}), 400
        if not archivo.filename.lower().endswith((".xlsm", ".xlsx", ".xls")):
            return jsonify({"error": "Formato no admitido: usa .xlsm, .xlsx o .xls."}), 400
        import tempfile
        from etl.import_from_excel import cargar_workbook  # lazy: pandas solo aquí
        try:
            with tempfile.NamedTemporaryFile(suffix=".xlsm", delete=True) as tmp:
                archivo.save(tmp.name)
                conteos = cargar_workbook(tmp.name, DSN)
        except ValueError as e:
            return jsonify({"error": "El libro no pasó la validación.", "detalle": str(e)[:2000]}), 400
        return jsonify({"ok": True, "conteos": conteos}), 201

    from .checkpoints import registrar_rutas
    registrar_rutas(app, lambda: get_conn(), exigir_fundacion, serializar)
    return app


def validar_ingreso(donacion, lotes, incidencia):
    """Solo lo que da un mensaje mejor que el error crudo de Postgres."""
    if not donacion.get("id_donacion") or not donacion.get("id_donante"):
        return "Faltan id_donacion o id_donante."
    if not donacion.get("fecha_recepcion"):
        return "Falta fecha_recepcion."
    if donacion.get("fecha_registro") and donacion["fecha_registro"] > donacion["fecha_recepcion"]:
        return "El registro no puede ser posterior a la recepción."
    if donacion.get("fecha_retiro") and donacion["fecha_retiro"] > donacion["fecha_recepcion"]:
        return "El retiro no puede ser posterior a la recepción."
    for i, lote in enumerate(lotes or [], 1):
        if not lote.get("id_lote") or not lote.get("id_producto"):
            return f"Lote #{i}: faltan id_lote o id_producto."
        try:
            rec, ace, des = float(lote["kg_recibidos"]), float(lote["kg_aceptados"]), float(lote["kg_descartados"])
        except (TypeError, ValueError):
            return f"Lote #{i}: kilos inválidos."
        if abs(rec - (ace + des)) > 0.01:
            return f"Lote #{i}: recibidos ≠ aceptados + descartados."
    if incidencia:
        padres = [incidencia.get(k) for k in ("id_lote", "id_donacion", "id_entrega") if incidencia.get(k)]
        if len(padres) != 1:
            return "La incidencia debe apuntar a un solo padre."
    return None


def validar_entrega(entrega, lineas):
    if not entrega.get("id_entrega") or not entrega.get("id_organizacion"):
        return "Faltan id_entrega o id_organizacion."
    if not entrega.get("fecha_entrega"):
        return "Falta fecha_entrega."
    if not isinstance(lineas, list) or not lineas:
        return "Incluye al menos una línea."
    vistos = set()
    for i, lin in enumerate(lineas, 1):
        if not lin.get("id_detalle") or not lin.get("id_lote"):
            return f"Línea #{i}: faltan id_detalle o id_lote."
        if lin.get("id_detalle") in vistos:
            return f"Línea #{i}: id_detalle duplicado."
        vistos.add(lin.get("id_detalle"))
        if lin.get("destino_uso") and lin["destino_uso"] not in DESTINOS_USO:
            return f"Línea #{i}: destino_uso debe ser {', '.join(DESTINOS_USO)}."
    return None


def insertar(cur, tabla, columnas, fila):
    valores = [fila.get(c) for c in columnas]
    cur.execute(f"INSERT INTO {tabla} ({', '.join(columnas)}) "
                f"VALUES ({', '.join(['%s'] * len(columnas))})", valores)


def num(v):
    return float(v) if v is not None else None


def serializar(fila):
    out = {}
    for k, v in fila.items():
        if hasattr(v, "isoformat"):
            out[k] = v.isoformat()
        elif isinstance(v, float):
            out[k] = v
        elif v is not None and not isinstance(v, (int, str)):
            try:
                out[k] = float(v)
            except (TypeError, ValueError):
                out[k] = str(v)
        else:
            out[k] = v
    return out


def recortar(e):
    primario = getattr(getattr(e, "diag", None), "message_primary", None)
    return (primario or str(e)).strip()[:300]


app = create_app()

if __name__ == "__main__":
    app.run(port=int(os.environ.get("API_PORT", "8000")))
