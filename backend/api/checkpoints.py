"""Registro explícito de evidencia QR. No inventa eventos para datos históricos."""
from flask import jsonify, request
import psycopg2.extras

TIPOS = ('Recepcion', 'Control_calidad', 'Almacenamiento', 'Salida_bodega', 'Entrega')


def registrar_rutas(app, get_conn, exigir_fundacion, serializar):
    @app.post('/api/checkpoints')
    def registrar_checkpoint():
        conn = get_conn()
        try:
            with conn, conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
                actual, negado = exigir_fundacion(cur)
                if negado:
                    return negado
                body = request.get_json(silent=True)
                if not isinstance(body, dict):
                    return jsonify(error='Envía los datos del punto de control.'), 400
                lote_id = body.get('id_lote')
                codigo = body.get('codigo_qr')
                tipo = body.get('tipo_evento')
                ubicacion = body.get('ubicacion')
                if not isinstance(lote_id, str) or not lote_id or codigo not in (lote_id, f'KN:{lote_id}'):
                    return jsonify(error='El código leído no corresponde al lote seleccionado.'), 400
                if tipo not in TIPOS:
                    return jsonify(error='Selecciona un punto de control válido.'), 400
                if not isinstance(ubicacion, str) or not 1 <= len(ubicacion.strip()) <= 160:
                    return jsonify(error='Indica la ubicación (máximo 160 caracteres).'), 400
                observaciones = body.get('observaciones') or ''
                if not isinstance(observaciones, str) or len(observaciones) > 1000:
                    return jsonify(error='La observación admite hasta 1000 caracteres.'), 400
                cur.execute('SELECT id_lote FROM lotes WHERE id_lote = %s FOR UPDATE;', (lote_id,))
                if not cur.fetchone():
                    return jsonify(error='No se encontró el lote.'), 404
                entrega_id = body.get('id_entrega') or None
                if tipo == 'Entrega' and not entrega_id:
                    return jsonify(error='Selecciona el comprobante de entrega.'), 400
                if entrega_id:
                    cur.execute('SELECT id_detalle FROM detalle_entregas WHERE id_lote = %s AND id_entrega = %s LIMIT 1;', (lote_id, entrega_id))
                    if not cur.fetchone():
                        return jsonify(error='La entrega no corresponde a este lote.'), 400
                # Un doble clic/reintento de red no debe duplicar la evidencia.
                cur.execute('''SELECT * FROM eventos_trazabilidad
                    WHERE id_lote = %s AND tipo_evento = %s
                    AND id_entrega IS NOT DISTINCT FROM %s AND codigo_qr = %s
                    AND ubicacion = %s AND responsable = %s AND observaciones = %s
                    AND escaneado_en > now() - interval '30 seconds'
                    ORDER BY id_evento DESC LIMIT 1;''',
                    (lote_id, tipo, entrega_id, codigo, ubicacion.strip(), actual['correo'], observaciones.strip()))
                existente = cur.fetchone()
                if existente:
                    return jsonify(ok=True, evento=serializar(dict(existente)), repetido=True)
                cur.execute('''INSERT INTO eventos_trazabilidad
                    (id_lote, id_entrega, tipo_evento, codigo_qr, ubicacion, responsable, observaciones)
                    VALUES (%s, %s, %s, %s, %s, %s, %s) RETURNING *;''',
                    (lote_id, entrega_id, tipo, codigo, ubicacion.strip(), actual['correo'], observaciones.strip()))
                evento = serializar(dict(cur.fetchone()))
            return jsonify(ok=True, evento=evento), 201
        finally:
            conn.close()
