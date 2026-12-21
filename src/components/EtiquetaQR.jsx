import { useEffect, useState } from 'react';
import { Icono } from './Icono.jsx';
import { etiquetaQR } from '../lib/trace/etiquetaQR.js';

/**
 * La etiqueta QR de un lote, con la espiga en el centro.
 *
 * Se genera en el cliente y se cachea por lote y tamaño mientras viva el
 * componente. `qrcode` entra por importación dinámica dentro de `etiquetaQR`,
 * así que no pesa en la primera carga de quien nunca abre una etiqueta.
 */
export function EtiquetaQR({ idLote, tam = 220, descargable = false }) {
  const [url, setUrl] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let vivo = true;
    setUrl(null);
    setError(false);
    etiquetaQR(idLote, { tam })
      .then((u) => { if (vivo) setUrl(u); })
      .catch(() => { if (vivo) setError(true); });
    return () => { vivo = false; };
  }, [idLote, tam]);

  if (error) {
    return <p className="txt-sm txt-dim">No se pudo generar la etiqueta QR de {idLote}.</p>;
  }

  return (
    <div className="etiqueta-qr">
      {/* El hueco reservado evita que el bloque salte cuando llega la imagen. */}
      <div className="etiqueta-qr-marco" style={{ width: tam, height: tam }}>
        {url ? <img src={url} alt={`Código QR del lote ${idLote}`} width={tam} height={tam} /> : null}
      </div>
      <p className="etiqueta-qr-id mono">{idLote}</p>
      {descargable && url ? (
        <a className="btn btn-sec" href={url} download={`QR-${idLote}.png`}>
          <Icono nombre="descargar" tam={15} />
          Descargar etiqueta
        </a>
      ) : null}
    </div>
  );
}
