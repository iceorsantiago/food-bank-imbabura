"""Fixture aislada para la prueba QR; solo crea/elimina sus propios IDs."""
import os
import re
import sys
import psycopg2

accion, marca = sys.argv[1:]
if accion not in ('crear', 'limpiar') or not re.fullmatch(r'AUDQR-[0-9]{13}', marca):
    raise SystemExit('Acción o identificador de prueba inválido')
with psycopg2.connect(os.environ['DATABASE_URL']) as conn:
    with conn.cursor() as cur:
        if accion == 'crear':
            cur.execute('INSERT INTO donantes (id_donante, nombre_organizacion, periodicidad_informe) VALUES (%s,%s,%s)', (marca, 'Prueba aislada QR', 'Mensual'))
            cur.execute('INSERT INTO donaciones (id_donacion,id_donante,fecha_registro,fecha_recepcion,kg_declarados) VALUES (%s,%s,CURRENT_DATE,CURRENT_DATE,1)', (marca, marca))
            cur.execute('''INSERT INTO lotes (id_lote,id_donacion,id_donante,id_producto,fecha_recepcion,
                kg_recibidos,kg_aceptados,kg_descartados,kg_distribuidos,kg_saldo,producto,resultado_control_calidad,estado_lote)
                SELECT %s,%s,%s,id_producto,CURRENT_DATE,1,1,0,0,1,producto,'Apto','Disponible' FROM productos ORDER BY id_producto LIMIT 1''', (marca, marca, marca))
        else:
            # Marca aleatoria de esta ejecución; nunca borra registros del usuario.
            cur.execute('DELETE FROM eventos_trazabilidad WHERE id_lote = %s', (marca,))
            cur.execute('DELETE FROM detalle_entregas WHERE id_lote = %s AND id_entrega = %s', (marca, marca))
            cur.execute('DELETE FROM entregas WHERE id_entrega = %s', (marca,))
            cur.execute('DELETE FROM lotes WHERE id_lote = %s AND id_donante = %s', (marca, marca))
            cur.execute('DELETE FROM donaciones WHERE id_donacion = %s AND id_donante = %s', (marca, marca))
            cur.execute('DELETE FROM donantes WHERE id_donante = %s AND nombre_organizacion = %s', (marca, 'Prueba aislada QR'))
print(f'{accion}: {marca}')
