/**
 * Iconos SVG en línea de cada tema (solo se usan en la hoja «Temas», que se
 * carga de forma diferida: no pesan en la primera carga).
 */
export function CategoryIcon({
  unitId,
  size = 18,
}: {
  unitId: string;
  size?: number;
}) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
    className: "cat-svg",
  };

  switch (unitId) {
    case "":
      // Todos los temas: cuadrícula 2x2
      return (
        <svg {...common}>
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </svg>
      );
    case "adjetivos_y_oraciones":
      // Destello / cualidad
      return (
        <svg {...common}>
          <path d="M12 3l2.2 5.3L19.5 10l-5.3 1.7L12 17l-2.2-5.3L4.5 10l5.3-1.7z" />
          <path d="M18 17l.9 2.1L21 20l-2.1.9L18 23l-.9-2.1L15 20l2.1-.9z" />
        </svg>
      );
    case "animales":
      // Huella
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="1.8" />
          <circle cx="16" cy="8" r="1.8" />
          <circle cx="5.5" cy="13" r="1.6" />
          <circle cx="18.5" cy="13" r="1.6" />
          <path d="M8.5 18.5c0-2.2 1.6-4 3.5-4s3.5 1.8 3.5 4c0 1.4-1.2 2-3.5 2s-3.5-.6-3.5-2z" />
        </svg>
      );
    case "dialogo_salud":
      // Cruz de salud / corazón
      return (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="14" rx="3" />
          <path d="M12 8.5v7M8.5 12h7" />
        </svg>
      );
    case "frases_basicas":
      // Globo de diálogo simple
      return (
        <svg {...common}>
          <path d="M20 11.5a7.5 7.5 0 0 1-11 6.6L4 19.5l1.4-4.6A7.5 7.5 0 1 1 20 11.5z" />
        </svg>
      );
    case "frases_comunes":
      // Dos globos de diálogo
      return (
        <svg {...common}>
          <path d="M16 10a5.5 5.5 0 0 1-8.2 4.8L4 16l1-3.3A5.5 5.5 0 1 1 16 10z" />
          <path d="M16 12.5a4.5 4.5 0 0 1 4 4.5l.8 2.8-2.9-.9a4.5 4.5 0 0 1-5.4-2.4" />
        </svg>
      );
    case "lenguaje_teocratico":
      // Libro abierto
      return (
        <svg {...common}>
          <path d="M12 6.5C9.8 5 6.5 4.8 3.5 5.8v12.4c3-.9 6.3-.7 8.5.8 2.2-1.5 5.5-1.7 8.5-.8V5.8c-3-1-6.3-.8-8.5.7z" />
          <path d="M12 6.5V19" />
        </svg>
      );
    case "ministerio_teocratico":
      // Globo / brújula
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M3.5 12h17M12 3a13 13 0 0 1 0 18M12 3a13 13 0 0 0 0 18" />
        </svg>
      );
    case "partes_del_cuerpo_y_frases":
      // Persona
      return (
        <svg {...common}>
          <circle cx="12" cy="6" r="2.5" />
          <path d="M5 11.5h14M12 11.5v5M9 21l3-4.5 3 4.5" />
        </svg>
      );
    case "posesivos":
      // Llave
      return (
        <svg {...common}>
          <circle cx="8" cy="12" r="4" />
          <path d="M12 12h9M17 12v3M20 12v2.5" />
        </svg>
      );
    case "posesivos_partes_cuerpo":
      // Corazón
      return (
        <svg {...common}>
          <path d="M12 20s-7.5-4.8-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.8C19.5 15.2 12 20 12 20z" />
        </svg>
      );
    case "pronombres_atonos_e_irregulares":
      // Flechas bidireccionales
      return (
        <svg {...common}>
          <path d="M7 7h12l-3-3M17 17H5l3 3" />
          <path d="M16 10l3-3M8 14l-3 3" />
        </svg>
      );
    case "pronombres_y_conjugaciones":
      // Dos personas
      return (
        <svg {...common}>
          <circle cx="9" cy="8" r="3" />
          <path d="M3.5 19a5.5 5.5 0 0 1 11 0" />
          <circle cx="17" cy="9.5" r="2.2" />
          <path d="M16 19h4.5a3.5 3.5 0 0 0-3.5-3.5" />
        </svg>
      );
    case "saludos_y_basicos":
      // Sol / saludo
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4" />
        </svg>
      );
    case "sustantivos":
      // Cubo / objeto
      return (
        <svg {...common}>
          <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" />
          <path d="M12 12l8-4.5M12 12v9M12 12L4 7.5" />
        </svg>
      );
    case "verbos_infinitivos":
      // Rayo / acción
      return (
        <svg {...common}>
          <path d="M13 3L5.5 13.5H12L11 21l7.5-10.5H12L13 3z" />
        </svg>
      );
    default:
      // Etiqueta / marcador genérico para cualquier unidad nueva o de prueba
      return (
        <svg {...common}>
          <path d="M6 4h12a1 1 0 0 1 1 1v15l-7-4-7 4V5a1 1 0 0 1 1-1z" />
        </svg>
      );
  }
}
