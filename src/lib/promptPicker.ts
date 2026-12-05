/**
 * Lógica pura para que el colaborador explore y elija frases:
 * búsqueda sin acentos, filtro por tema (unit_id), estado hecho/pendiente
 * y elección de la siguiente frase pendiente (con «saltar»).
 * Sin dependencias del navegador para poder probarla con Vitest.
 */

export interface PickablePrompt {
  id: string;
  unit_id: string;
  order_index: number;
  text_es: string;
  text_mi: string;
  phonetic_hint?: string | null;
}

export type PromptStatusFilter = "pending" | "done" | "all";

export interface PromptFilter {
  query?: string;
  unit?: string;
  status?: PromptStatusFilter;
}

export interface UnitSummary {
  id: string;
  label: string;
  total: number;
  done: number;
}

/** Etiquetas legibles con tildes para las categorías conocidas (sin alterar unit_id en BD). */
export const UNIT_LABELS: Readonly<Record<string, string>> = {
  adjetivos_y_oraciones: "Adjetivos y oraciones",
  animales: "Animales",
  dialogo_salud: "Diálogo de salud",
  frases_basicas: "Frases básicas",
  frases_comunes: "Frases comunes",
  lenguaje_teocratico: "Lenguaje teocrático",
  ministerio_teocratico: "Ministerio teocrático",
  partes_del_cuerpo_y_frases: "Partes del cuerpo y frases",
  posesivos: "Posesivos",
  posesivos_partes_cuerpo: "Posesivos y partes del cuerpo",
  pronombres_atonos_e_irregulares: "Pronombres átonos e irregulares",
  pronombres_y_conjugaciones: "Pronombres y conjugaciones",
  saludos_y_basicos: "Saludos y básicos",
  sustantivos: "Sustantivos",
  verbos_infinitivos: "Verbos infinitivos",
};

/** Minúsculas, sin tildes ni diéresis, espacios colapsados. */
export function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[¿?¡!.,;:"'()«»]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** «dialogo_salud» → «Diálogo de salud»; desconocidos: «unidad_01_saludos» → «Unidad 01 saludos». */
export function unitLabel(unitId: string): string {
  const mapped = UNIT_LABELS[unitId];
  if (mapped) return mapped;
  const clean = unitId.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  if (!clean) return "Sin tema";
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

const collator = new Intl.Collator("es", { numeric: true, sensitivity: "base" });

/** Orden estable: tema, orden dentro del tema, id. No muta la entrada. */
export function sortPrompts<T extends PickablePrompt>(list: readonly T[]): T[] {
  return [...list].sort(
    (a, b) =>
      collator.compare(a.unit_id, b.unit_id) ||
      a.order_index - b.order_index ||
      collator.compare(a.id, b.id)
  );
}

/** Texto normalizado en el que se busca (miskito, español, guía fonética y tema). */
export function promptHaystack(prompt: PickablePrompt): string {
  return normalizeText(
    `${prompt.text_mi} ${prompt.text_es} ${prompt.phonetic_hint ?? ""} ${unitLabel(prompt.unit_id)}`
  );
}

/**
 * Índice id → texto normalizado. Se calcula una sola vez por lista para que
 * cada tecla en el buscador no vuelva a normalizar cientos de frases (CPU lenta).
 */
export function buildSearchIndex(list: readonly PickablePrompt[]): Map<string, string> {
  const index = new Map<string, string>();
  for (const p of list) index.set(p.id, promptHaystack(p));
  return index;
}

export function promptMatchesQuery(prompt: PickablePrompt, query: string): boolean {
  const q = normalizeText(query);
  if (!q) return true;
  const haystack = promptHaystack(prompt);
  return q.split(" ").every((word) => haystack.includes(word));
}

export function filterPrompts<T extends PickablePrompt>(
  list: readonly T[],
  filter: PromptFilter,
  doneIds: ReadonlySet<string>,
  index?: ReadonlyMap<string, string>
): T[] {
  const status = filter.status ?? "all";
  const q = normalizeText(filter.query ?? "");
  const words = q ? q.split(" ") : [];
  return list.filter((p) => {
    if (filter.unit && p.unit_id !== filter.unit) return false;
    const done = doneIds.has(p.id);
    if (status === "pending" && done) return false;
    if (status === "done" && !done) return false;
    if (words.length === 0) return true;
    const haystack = index?.get(p.id) ?? promptHaystack(p);
    return words.every((word) => haystack.includes(word));
  });
}

export function summarizeUnits(
  list: readonly PickablePrompt[],
  doneIds: ReadonlySet<string>
): UnitSummary[] {
  const map = new Map<string, UnitSummary>();
  for (const p of list) {
    let u = map.get(p.unit_id);
    if (!u) {
      u = { id: p.unit_id, label: unitLabel(p.unit_id), total: 0, done: 0 };
      map.set(p.unit_id, u);
    }
    u.total += 1;
    if (doneIds.has(p.id)) u.done += 1;
  }
  return [...map.values()].sort((a, b) => collator.compare(a.id, b.id));
}

export function countDone(
  list: readonly PickablePrompt[],
  doneIds: ReadonlySet<string>
): number {
  let n = 0;
  for (const p of list) if (doneIds.has(p.id)) n += 1;
  return n;
}

/**
 * Siguiente frase pendiente después de `currentId` dentro de `ordered`
 * (dando la vuelta al final). Prefiere las no saltadas; si solo quedan
 * saltadas, las ofrece de nuevo. Nunca devuelve la actual. Null si no queda nada.
 */
export function pickNextPending<T extends PickablePrompt>(
  ordered: readonly T[],
  doneIds: ReadonlySet<string>,
  skippedIds: ReadonlySet<string>,
  currentId: string | null
): T | null {
  if (ordered.length === 0) return null;
  const start = currentId ? ordered.findIndex((p) => p.id === currentId) : -1;
  const rotated = [...ordered.slice(start + 1), ...ordered.slice(0, start + 1)];
  const candidates = rotated.filter((p) => p.id !== currentId && !doneIds.has(p.id));
  return candidates.find((p) => !skippedIds.has(p.id)) ?? candidates[0] ?? null;
}

/**
 * Siguiente frase pendiente respetando estrictamente el tema seleccionado (`unitId`).
 * - Si `unitId` está definido (no vacío), solo busca dentro de ese tema y devuelve
 *   `null` cuando el tema se completa (sin saltar en silencio a otro tema).
 * - Si `unitId` está vacío («Todos los temas»), busca en toda la lista ordenada.
 */
export function pickNextPendingForUnit<T extends PickablePrompt>(
  ordered: readonly T[],
  unitId: string,
  doneIds: ReadonlySet<string>,
  skippedIds: ReadonlySet<string>,
  currentId: string | null
): T | null {
  const scope = unitId ? ordered.filter((p) => p.unit_id === unitId) : ordered;
  return pickNextPending(scope, doneIds, skippedIds, currentId);
}

/** Une varias fuentes de ids (servidor, cola local, historial) en un Set. */
export function mergeIds(
  ...sources: Array<Iterable<string | null | undefined> | null | undefined>
): Set<string> {
  const out = new Set<string>();
  for (const src of sources) {
    if (!src) continue;
    for (const id of src) if (id) out.add(id);
  }
  return out;
}

/** Lee una lista de ids guardada como JSON sin lanzar errores. */
export function parseStoredIds(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 128)
      .slice(0, 5000);
  } catch {
    return [];
  }
}
