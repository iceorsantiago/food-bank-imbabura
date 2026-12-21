import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { DatosProvider } from './state/DatosProvider.jsx';
import { SesionProvider } from './state/SesionProvider.jsx';
import './index.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      {/* La sesión envuelve a los datos, no al revés: qué filas devuelve la
          API depende de quién pregunta, así que no hay nada que cargar hasta
          que alguien ha entrado. */}
      <SesionProvider>
        <DatosProvider>
          <App />
        </DatosProvider>
      </SesionProvider>
    </BrowserRouter>
  </StrictMode>,
);
