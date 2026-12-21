"""Permisos, identidad del lote, entrega vinculada y evidencia del servidor."""
import importlib
from datetime import datetime, timezone
api = importlib.import_module('api.app')


class Cursor:
    def __init__(self):
        self.row = None
        self.guardado = None
    def __enter__(self): return self
    def __exit__(self, *args): pass
    def execute(self, sql, params=()):
        if 'JOIN usuarios' in sql:
            self.row = {'correo': 'equipo@example.org', 'rol': 'fundacion' if params[0] == 'tok-admin' else 'benefactor'}
        elif 'FROM lotes' in sql:
            self.row = {'id_lote': params[0]} if params[0] == 'LOT-1' else None
        elif 'FROM detalle_entregas' in sql:
            self.row = {'id_detalle': 'DET-1'} if params[1] == 'ENT-1' else None
        elif sql.startswith('INSERT'):
            self.guardado = params
            self.row = {'id_evento': 1, 'id_lote': params[0], 'tipo_evento': params[2],
                        'responsable': params[5], 'escaneado_en': datetime.now(timezone.utc)}
        else: self.row = None
    def fetchone(self): return self.row


class Conn:
    def __init__(self, cur): self.cur = cur
    def __enter__(self): return self
    def __exit__(self, *args): pass
    def cursor(self, **kwargs): return self.cur
    def close(self): pass


def preparar(monkeypatch):
    cur = Cursor()
    monkeypatch.setattr(api, 'get_conn', lambda: Conn(cur))
    return cur


def datos(**cambios):
    return {'id_lote': 'LOT-1', 'codigo_qr': 'KN:LOT-1', 'tipo_evento': 'Almacenamiento', 'ubicacion': 'Bodega A', **cambios}


def test_exige_sesion_y_fundacion(anon, monkeypatch):
    preparar(monkeypatch)
    assert anon.post('/api/checkpoints', json=datos()).status_code == 401
    assert anon.post('/api/checkpoints', json=datos(), headers={'Authorization': 'Bearer otro'}).status_code == 403


def test_qr_ajeno_y_tipo_invalido(client, monkeypatch):
    cur = preparar(monkeypatch)
    assert client.post('/api/checkpoints', json=datos(codigo_qr='KN:LOT-2')).status_code == 400
    assert client.post('/api/checkpoints', json=datos(tipo_evento='inventado')).status_code == 400
    assert client.post('/api/checkpoints', json=[]).status_code == 400
    assert cur.guardado is None


def test_no_permite_entrega_ajena(client, monkeypatch):
    preparar(monkeypatch)
    assert client.post('/api/checkpoints', json=datos(tipo_evento='Entrega')).status_code == 400
    assert client.post('/api/checkpoints', json=datos(tipo_evento='Entrega', id_entrega='ENT-2')).status_code == 400


def test_responsable_y_fecha_no_se_suplantan(client, monkeypatch):
    cur = preparar(monkeypatch)
    r = client.post('/api/checkpoints', json=datos(responsable='otra persona', escaneado_en='2000-01-01'))
    assert r.status_code == 201
    assert r.json['evento']['responsable'] == 'equipo@example.org'
    assert '2000-01-01' not in r.json['evento']['escaneado_en']
    assert cur.guardado[0] == 'LOT-1'


def test_entrega_valida_y_lote_inexistente(client, monkeypatch):
    preparar(monkeypatch)
    assert client.post('/api/checkpoints', json=datos(tipo_evento='Entrega', id_entrega='ENT-1')).status_code == 201
    assert client.post('/api/checkpoints', json=datos(id_lote='LOT-2', codigo_qr='KN:LOT-2')).status_code == 404
