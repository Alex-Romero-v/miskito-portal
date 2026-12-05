/**
 * Color estable por tema. En v5 el color es solo un detalle (punto, barra de
 * avance, icono), nunca el fondo de toda la pantalla: un acento + detalles.
 * Cada color tiene contraste ≥ 4,5:1 sobre blanco (claro) y se aclara en oscuro
 * vía CSS (`--cat` se mezcla con el fondo en `globals.css`).
 */
const COLORS = [
  "#1a56b0", // azul
  "#1b6b3a", // verde
  "#b51f2e", // coral
  "#995006", // ámbar
  "#642cb5", // morado
  "#136863", // turquesa
  "#3b3fa8", // índigo
  "#a33b17", // terracota
] as const;

const KNOWN_INDEX: Readonly<Record<string, number>> = {
  adjetivos_y_oraciones: 0,
  animales: 1,
  dialogo_salud: 2,
  frases_basicas: 3,
  frases_comunes: 5,
  lenguaje_teocratico: 4,
  ministerio_teocratico: 5,
  partes_del_cuerpo_y_frases: 2,
  posesivos: 4,
  posesivos_partes_cuerpo: 6,
  pronombres_atonos_e_irregulares: 6,
  pronombres_y_conjugaciones: 0,
  saludos_y_basicos: 3,
  sustantivos: 1,
  verbos_infinitivos: 7,
};

export const ALL_TOPICS_COLOR = "#0066cc";

function hashUnitId(unitId: string): number {
  let h = 0;
  for (let i = 0; i < unitId.length; i++) h = (h * 31 + unitId.charCodeAt(i)) >>> 0;
  return h;
}

export function categoryColor(unitId: string): string {
  if (!unitId) return ALL_TOPICS_COLOR;
  const idx = KNOWN_INDEX[unitId];
  return COLORS[idx ?? hashUnitId(unitId) % COLORS.length] ?? ALL_TOPICS_COLOR;
}
