import { Link } from 'react-router-dom';
import { Icono } from '../components/Icono.jsx';
import { Cabecera, Tarjeta, Vacio } from '../components/ui.jsx';

export function NoEncontradaPage() {
  return (
    <>
      <Cabecera titulo="Página no encontrada" sub="La ruta que intentaste abrir no existe en el sistema." />
      <Tarjeta>
        <Vacio
          icono="buscar"
          titulo="No hay nada en esta dirección"
          texto="Si buscabas un lote, un acta o un comprobante, el explorador de cadena los encuentra por su número."
          accion={
            <div className="fila">
              <Link className="btn btn-primario" to="/">
                <Icono nombre="panel" />
                Ir al panel
              </Link>
              <Link className="btn btn-sec" to="/trazabilidad">
                <Icono nombre="traza" />
                Explorador de cadena
              </Link>
            </div>
          }
        />
      </Tarjeta>
    </>
  );
}
