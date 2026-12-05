import { describe, expect, it } from "vitest";
import {
  computePromptTextChange,
  describeRecordingPromptVersion,
  patchPromptSchema,
  resolveDeletePromptAction,
} from "@/lib/promptEdit";

describe("promptEdit", () => {
  it("valida campos obligatorios y opcionales en patchPromptSchema", () => {
    expect(
      patchPromptSchema.safeParse({
        text_mi: "  Naksa, ¿nahki sa?  ",
        text_es: "Buenos días, ¿cómo estás?",
        unit_id: "unidad_01_saludos",
        literal_gloss: "Buenos días",
        grammar_note: "Saludo formal",
        phonetic_hint: null,
      }).success
    ).toBe(true);

    // Rechaza cuerpo vacío
    expect(patchPromptSchema.safeParse({}).success).toBe(false);
    // Rechaza textos en blanco
    expect(patchPromptSchema.safeParse({ text_mi: "   " }).success).toBe(false);
    expect(patchPromptSchema.safeParse({ text_es: "" }).success).toBe(false);
    expect(patchPromptSchema.safeParse({ unit_id: "  " }).success).toBe(false);
    // Permite solo activar/desactivar
    expect(patchPromptSchema.safeParse({ is_active: false }).success).toBe(true);
  });

  it("no registra revisión cuando el texto no cambia o no hay grabaciones", () => {
    const base = {
      textMi: "Naksa",
      textEs: "Buenos días",
      textVersion: 1,
      previousTextMi: null,
      previousTextEs: null,
      textUpdatedAt: null,
    };

    const sameText = computePromptTextChange(
      base,
      { textMi: "Naksa", textEs: "Buenos días" },
      5
    );
    expect(sameText.textChanged).toBe(false);
    expect(sameText.shouldRecordRevision).toBe(false);
    expect(sameText.nextVersion).toBe(1);

    const noRecs = computePromptTextChange(
      base,
      { textMi: "Naksa, painki", textEs: "Buenos días, bien" },
      0
    );
    expect(noRecs.textChanged).toBe(true);
    expect(noRecs.shouldRecordRevision).toBe(false);
    expect(noRecs.nextVersion).toBe(1);
    expect(noRecs.previousTextMi).toBeNull();
  });

  it("guarda texto anterior, fecha e incrementa versión si ya existen grabaciones", () => {
    const now = new Date("2026-12-05T10:00:00.000Z");
    const res = computePromptTextChange(
      {
        textMi: "Naksa, ¿nahki sa?",
        textEs: "Buenos días, ¿cómo estás?",
        textVersion: 1,
        previousTextMi: null,
        previousTextEs: null,
        textUpdatedAt: null,
      },
      {
        textMi: "Naksa, ¿nahki sma?",
        textEs: "Buenos días, ¿cómo estás?",
      },
      3,
      now
    );

    expect(res.textChanged).toBe(true);
    expect(res.shouldRecordRevision).toBe(true);
    expect(res.nextVersion).toBe(2);
    expect(res.previousTextMi).toBe("Naksa, ¿nahki sa?");
    expect(res.previousTextEs).toBe("Buenos días, ¿cómo estás?");
    expect(res.textUpdatedAt?.toISOString()).toBe("2026-12-05T10:00:00.000Z");
  });

  it("impide borrar frases con grabaciones y solo las desactiva", () => {
    expect(resolveDeletePromptAction(0)).toBe("delete");
    expect(resolveDeletePromptAction(1)).toBe("deactivate");
    expect(resolveDeletePromptAction(15)).toBe("deactivate");
  });

  it("identifica correctamente a qué versión del texto corresponde cada audio en exportación", () => {
    const changedAt = new Date("2026-12-05T10:00:00.000Z");
    const editedPrompt = {
      text_mi: "Naksa, ¿nahki sma?",
      text_es: "Buenos días, ¿cómo estás?",
      text_version: 2,
      previous_text_mi: "Naksa, ¿nahki sa?",
      previous_text_es: "Buenos días, ¿cómo estás?",
      text_updated_at: changedAt,
    };

    // Audio grabado antes de la edición (versión 1)
    const oldAudio = describeRecordingPromptVersion(
      {
        prompt_id: "u01_001",
        prompt_text_version: 1,
        text_mi: "Naksa, ¿nahki sa?",
        text_es: "Buenos días, ¿cómo estás?",
      },
      editedPrompt
    );
    expect(oldAudio).toEqual({
      prompt_text_version: 1,
      prompt_current_text_version: 2,
      prompt_text_changed_at: "2026-12-05T10:00:00.000Z",
      prompt_previous_text_mi: "Naksa, ¿nahki sa?",
      prompt_previous_text_es: "Buenos días, ¿cómo estás?",
      prompt_text_matches_current: false,
    });

    // Audio grabado después de la edición (versión 2)
    const newAudio = describeRecordingPromptVersion(
      {
        prompt_id: "u01_001",
        prompt_text_version: 2,
        text_mi: "Naksa, ¿nahki sma?",
        text_es: "Buenos días, ¿cómo estás?",
      },
      editedPrompt
    );
    expect(newAudio.prompt_text_version).toBe(2);
    expect(newAudio.prompt_text_matches_current).toBe(true);

    // Aporte libre sin prompt_id
    const freeAudio = describeRecordingPromptVersion(
      {
        prompt_id: null,
        prompt_text_version: null,
        text_mi: "Tingki",
        text_es: "Gracias",
      },
      null
    );
    expect(freeAudio.prompt_text_version).toBeNull();
    expect(freeAudio.prompt_text_matches_current).toBeNull();
  });
});
