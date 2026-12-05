import { describe, expect, it } from "vitest";
import {
  buildSearchIndex,
  countDone,
  filterPrompts,
  mergeIds,
  normalizeText,
  parseStoredIds,
  pickNextPending,
  pickNextPendingForUnit,
  promptMatchesQuery,
  sortPrompts,
  summarizeUnits,
  unitLabel,
  type PickablePrompt,
} from "@/lib/promptPicker";

const P = (
  id: string,
  unit: string,
  order: number,
  es: string,
  mi: string
): PickablePrompt => ({
  id,
  unit_id: unit,
  order_index: order,
  text_es: es,
  text_mi: mi,
  phonetic_hint: null,
});

const LIST: PickablePrompt[] = [
  P("u02_001", "unidad_02_familia", 1, "Mi mamá", "Yang mama"),
  P("u01_002", "unidad_01_saludos", 2, "Estoy bien, gracias.", "Yang pain sna, tingki."),
  P("u01_001", "unidad_01_saludos", 1, "Buenos días, ¿cómo estás?", "Naksa, ¿nahki sa?"),
  P("u10_001", "unidad_10_numeros", 1, "Uno", "Kumi"),
];

describe("normalizeText / unitLabel", () => {
  it("quita tildes, signos y mayúsculas", () => {
    expect(normalizeText("  ¿Cómo  ESTÁS? ")).toBe("como estas");
  });
  it("formatea el id de unidad desconocido", () => {
    expect(unitLabel("unidad_01_saludos")).toBe("Unidad 01 saludos");
    expect(unitLabel("")).toBe("Sin tema");
  });
  it("usa etiquetas legibles con tildes para las categorías conocidas", () => {
    expect(unitLabel("dialogo_salud")).toBe("Diálogo de salud");
    expect(unitLabel("frases_basicas")).toBe("Frases básicas");
    expect(unitLabel("lenguaje_teocratico")).toBe("Lenguaje teocrático");
    expect(unitLabel("ministerio_teocratico")).toBe("Ministerio teocrático");
    expect(unitLabel("posesivos_partes_cuerpo")).toBe("Posesivos y partes del cuerpo");
    expect(unitLabel("pronombres_atonos_e_irregulares")).toBe(
      "Pronombres átonos e irregulares"
    );
    expect(unitLabel("saludos_y_basicos")).toBe("Saludos y básicos");
  });
});

describe("sortPrompts", () => {
  it("ordena por unidad (numérico), orden y id sin mutar", () => {
    const sorted = sortPrompts(LIST);
    expect(sorted.map((p) => p.id)).toEqual(["u01_001", "u01_002", "u02_001", "u10_001"]);
    expect(LIST[0]!.id).toBe("u02_001");
  });
});

describe("búsqueda y filtros", () => {
  const done = new Set(["u01_001"]);

  it("busca sin acentos en miskito y español", () => {
    expect(promptMatchesQuery(LIST[2]!, "como estas")).toBe(true);
    expect(promptMatchesQuery(LIST[2]!, "NAKSA")).toBe(true);
    expect(promptMatchesQuery(LIST[2]!, "kumi")).toBe(false);
  });

  it("todas las palabras deben coincidir", () => {
    expect(promptMatchesQuery(LIST[1]!, "bien gracias")).toBe(true);
    expect(promptMatchesQuery(LIST[1]!, "bien kumi")).toBe(false);
  });

  it("filtra por estado pendiente / hecho", () => {
    expect(filterPrompts(LIST, { status: "pending" }, done).map((p) => p.id)).not.toContain("u01_001");
    expect(filterPrompts(LIST, { status: "done" }, done).map((p) => p.id)).toEqual(["u01_001"]);
    expect(filterPrompts(LIST, { status: "all" }, done)).toHaveLength(4);
  });

  it("filtra por tema y búsqueda juntos", () => {
    const r = filterPrompts(LIST, { unit: "unidad_01_saludos", query: "gracias" }, done);
    expect(r.map((p) => p.id)).toEqual(["u01_002"]);
  });

  it("resume temas con conteo de hechas", () => {
    const units = summarizeUnits(LIST, done);
    expect(units.map((u) => u.id)).toEqual([
      "unidad_01_saludos",
      "unidad_02_familia",
      "unidad_10_numeros",
    ]);
    expect(units[0]).toMatchObject({ total: 2, done: 1, label: "Unidad 01 saludos" });
    expect(countDone(LIST, done)).toBe(1);
  });
});

describe("pickNextPending", () => {
  const ordered = sortPrompts(LIST);

  it("devuelve la siguiente pendiente después de la actual", () => {
    const next = pickNextPending(ordered, new Set(["u01_002"]), new Set(), "u01_001");
    expect(next?.id).toBe("u02_001");
  });

  it("da la vuelta al final de la lista", () => {
    const next = pickNextPending(ordered, new Set(), new Set(), "u10_001");
    expect(next?.id).toBe("u01_001");
  });

  it("evita las saltadas mientras haya otras pendientes", () => {
    const next = pickNextPending(ordered, new Set(), new Set(["u01_002"]), "u01_001");
    expect(next?.id).toBe("u02_001");
  });

  it("si solo quedan saltadas, las vuelve a ofrecer", () => {
    const done = new Set(["u01_001", "u02_001", "u10_001"]);
    const next = pickNextPending(ordered, done, new Set(["u01_002"]), "u01_001");
    expect(next?.id).toBe("u01_002");
  });

  it("devuelve null cuando todo está hecho o la lista está vacía", () => {
    const all = new Set(ordered.map((p) => p.id));
    expect(pickNextPending(ordered, all, new Set(), null)).toBeNull();
    expect(pickNextPending([], new Set(), new Set(), null)).toBeNull();
  });

  it("sin actual empieza por la primera pendiente", () => {
    expect(pickNextPending(ordered, new Set(), new Set(), null)?.id).toBe("u01_001");
  });
});

describe("pickNextPendingForUnit", () => {
  const ordered = sortPrompts(LIST);

  it("se queda dentro del tema elegido y devuelve null al terminarlo sin saltar a otro tema", () => {
    const first = pickNextPendingForUnit(
      ordered,
      "unidad_01_saludos",
      new Set(),
      new Set(),
      null
    );
    expect(first?.id).toBe("u01_001");

    const second = pickNextPendingForUnit(
      ordered,
      "unidad_01_saludos",
      new Set(["u01_001"]),
      new Set(),
      "u01_001"
    );
    expect(second?.id).toBe("u01_002");

    // Al completar unidad_01_saludos, NO cae a unidad_02_familia aunque haya pendientes ahí
    const none = pickNextPendingForUnit(
      ordered,
      "unidad_01_saludos",
      new Set(["u01_001", "u01_002"]),
      new Set(),
      "u01_002"
    );
    expect(none).toBeNull();
  });

  it("al saltar la única pendiente del tema devuelve null en vez de saltar a otro tema", () => {
    const none = pickNextPendingForUnit(
      ordered,
      "unidad_02_familia",
      new Set(),
      new Set(["u02_001"]),
      "u02_001"
    );
    expect(none).toBeNull();
  });

  it("con tema vacío («Todos los temas») recorre todas las pendientes", () => {
    const next = pickNextPendingForUnit(
      ordered,
      "",
      new Set(["u01_001", "u01_002"]),
      new Set(),
      "u01_002"
    );
    expect(next?.id).toBe("u02_001");
  });
});

describe("mergeIds / parseStoredIds", () => {
  it("une fuentes ignorando vacíos", () => {
    const s = mergeIds(["a", null], undefined, new Set(["b", "a"]), [undefined, ""]);
    expect([...s].sort()).toEqual(["a", "b"]);
  });
  it("tolera JSON roto o con tipos incorrectos", () => {
    expect(parseStoredIds(null)).toEqual([]);
    expect(parseStoredIds("{no json")).toEqual([]);
    expect(parseStoredIds('{"a":1}')).toEqual([]);
    expect(parseStoredIds('["x", 3, "", "y"]')).toEqual(["x", "y"]);
  });
});


describe("v5: índice de búsqueda precalculado", () => {
  const list = [
    { id: "a", unit_id: "animales", order_index: 1, text_es: "El perro", text_mi: "Yul", phonetic_hint: null },
    { id: "b", unit_id: "dialogo_salud", order_index: 1, text_es: "Me duele", text_mi: "Ai lukisa", phonetic_hint: null },
  ];
  it("da los mismos resultados con y sin índice", () => {
    const idx = buildSearchIndex(list);
    for (const q of ["perro", "DIÁLOGO", "lukisa", "zzz", ""]) {
      expect(filterPrompts(list, { query: q }, new Set(), idx).map((p) => p.id)).toEqual(
        filterPrompts(list, { query: q }, new Set()).map((p) => p.id)
      );
    }
  });
});
