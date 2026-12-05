"use client";

import { STRINGS } from "@/lib/strings.es";
import { IconBack } from "./icons";

export default function FreeFormScreen({
  freeMi,
  freeEs,
  onChangeMi,
  onChangeEs,
  onContinue,
  onBack,
}: {
  freeMi: string;
  freeEs: string;
  onChangeMi: (v: string) => void;
  onChangeEs: (v: string) => void;
  onContinue: () => void;
  onBack: () => void;
}) {
  return (
    <section className="screen" aria-labelledby="free-title">
      <div className="nav-row">
        <button type="button" className="back-btn" onClick={onBack}>
          <IconBack />
          <span>{STRINGS.picker.backBtn}</span>
        </button>
      </div>
      <h1 id="free-title" className="title-xl">
        {STRINGS.recorder.freeModeTab}.
      </h1>
      <p className="lead-s mt-2">{STRINGS.picker.freeHelp}</p>

      <form
        className="form-card mt-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (freeEs.trim() && freeMi.trim()) onContinue();
        }}
      >
        <label className="field-label" htmlFor="free-mi">
          {STRINGS.recorder.freeMiLabel}
        </label>
        <input
          id="free-mi"
          className="input-ctrl"
          maxLength={200}
          value={freeMi}
          autoComplete="off"
          onChange={(e) => onChangeMi(e.target.value)}
          placeholder="Escribe la frase en miskito"
        />
        <label className="field-label mt-4" htmlFor="free-es">
          {STRINGS.recorder.freeEsLabel}
        </label>
        <input
          id="free-es"
          className="input-ctrl"
          maxLength={200}
          value={freeEs}
          autoComplete="off"
          onChange={(e) => onChangeEs(e.target.value)}
          placeholder="Ej. Buenos días"
        />
        <button
          type="submit"
          className="btn-primary btn-xl btn-full mt-6"
          disabled={!freeEs.trim() || !freeMi.trim()}
        >
          {STRINGS.recorder.freeContinueBtn}
        </button>
      </form>
    </section>
  );
}
