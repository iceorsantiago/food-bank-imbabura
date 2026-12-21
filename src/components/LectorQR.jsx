import { useEffect, useRef, useState } from 'react';
import { Icono } from './Icono.jsx';

export function LectorQR({ onLeer }) {
  const video = useRef(null);
  const stream = useRef(null);
  const ciclo = useRef(null);
  const activo = useRef(false);
  const [abierto, setAbierto] = useState(false);
  const [error, setError] = useState('');
  const detener = () => {
    activo.current = false;
    cancelAnimationFrame(ciclo.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  };
  useEffect(() => detener, []);
  async function abrir() {
    setError('');
    setAbierto(true);
    activo.current = true;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('La cámara requiere HTTPS o localhost. También puedes usar un lector USB o escribir el código.');
      const [{ default: jsQR }, media] = await Promise.all([
        import('jsqr'), navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false }),
      ]);
      if (!activo.current) { media.getTracks().forEach((t) => t.stop()); return; }
      stream.current = media;
      video.current.srcObject = media;
      await video.current.play();
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      let anterior = 0;
      const leer = (ahora) => {
        if (!activo.current) return;
        const v = video.current;
        if (v?.videoWidth && ahora - anterior > 180) {
          anterior = ahora;
          canvas.width = Math.min(v.videoWidth, 640);
          canvas.height = Math.round(v.videoHeight * canvas.width / v.videoWidth);
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const encontrado = jsQR(img.data, img.width, img.height);
          if (encontrado) { detener(); setAbierto(false); onLeer(encontrado.data); return; }
        }
        ciclo.current = requestAnimationFrame(leer);
      };
      ciclo.current = requestAnimationFrame(leer);
    } catch (e) {
      detener(); setAbierto(false);
      setError(e.name === 'NotAllowedError' ? 'No se autorizó la cámara. Usa un lector USB o escribe el código del lote.' : e.message);
    }
  }
  return <div className="qr-reader">
    {!abierto ? <button type="button" className="btn btn-sec" onClick={abrir}><Icono nombre="buscar" />Escanear QR con cámara</button> : <div className="qr-camera"><video ref={video} muted playsInline aria-label="Cámara para leer el código QR del lote" /><p>Apunta al QR de la etiqueta del lote.</p><button type="button" className="btn btn-sec" onClick={() => { detener(); setAbierto(false); }}>Cerrar cámara</button></div>}
    {error && <p className="txt-sm" role="alert">{error}</p>}
  </div>;
}
