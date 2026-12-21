/**
 * Marca del equipo que construyó el sistema.
 *
 * Deliberadamente separada de `Logo.jsx`, que es la marca del producto: aquí
 * conviven tres identidades y conviene no mezclarlas en un mismo archivo.
 *   · Fundación Banco de Alimentos Imbabura — de quién son los datos, y quien
 *     firma los informes que recibe un donante.
 *   · Kernel Nutritivo — el producto, y lo que manda dentro de la aplicación.
 *   · Red Bytes — quién lo hizo, que es esto.
 *
 * Por eso esta marca no aparece en ningún informe. Un Excel con el logotipo de
 * un equipo de desarrollo deja de parecer un documento de la Fundación, que es
 * justo lo que tiene que parecer. La autoría técnica va en los metadatos del
 * archivo (`creator`), no en la portada.
 *
 * El símbolo es una malla: cuatro nodos unidos en rombo. Comparte el eje
 * vertical de la espiga y su mismo trazo —1,5, extremos redondeados,
 * `currentColor`— para leerse como parte del sistema, pero es geométrico donde
 * la espiga es orgánica, así que rima con ella sin competir.
 *
 * Se dibuja pensando en los 17 px del pie de la barra, no en una lámina
 * ampliada: cuatro nodos y cinco aristas es todo lo que sobrevive a ese tamaño.
 */

/** Solo el símbolo, sin texto. */
export function Malla({ tam = 17, className, ...resto }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={tam}
      height={tam}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
      {...resto}
    >
      {/* Aristas: el rombo y su diagonal */}
      <path d="M12 5.6 6.6 12 12 18.4 17.4 12Z" />
      <path d="M6.6 12h10.8" />
      {/* Nodos */}
      <circle cx="12" cy="5.6" r="1.8" fill="currentColor" stroke="none" />
      <circle cx="6.6" cy="12" r="1.8" fill="currentColor" stroke="none" />
      <circle cx="17.4" cy="12" r="1.8" fill="currentColor" stroke="none" />
      <circle cx="12" cy="18.4" r="1.8" fill="currentColor" stroke="none" />
    </svg>
  );
}

/**
 * Firma del equipo: símbolo + nombre + contexto.
 *
 * Va por debajo del producto en jerarquía a propósito. La espiga de la barra
 * mide 34 px sobre fondo de acento sólido; esta mide 17 sobre un borde
 * translúcido. Se ve y se lee, y nadie la confunde con la marca del producto.
 */
export function FirmaEquipo() {
  return (
    <p className="firma-equipo">
      <span className="firma-equipo-marca"><Malla /></span>
      <span className="firma-equipo-texto">
        <span className="firma-equipo-nombre">Red Bytes</span>
        <span className="firma-equipo-sub">Hackathon Innovación Aplicada</span>
      </span>
    </p>
  );
}
