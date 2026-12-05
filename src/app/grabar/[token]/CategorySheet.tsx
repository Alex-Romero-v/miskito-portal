"use client";

import type { CSSProperties } from "react";
import Sheet from "@/components/Sheet";
import { STRINGS } from "@/lib/strings.es";
import type { UnitSummary } from "@/lib/promptPicker";
import { categoryColor } from "./categoryColors";
import { CategoryIcon } from "./CategoryIcon";

/** Hoja «Todos los temas»: tarjetas grandes con nombre completo, icono y avance. */
export default function CategorySheet({
  units,
  selectedUnit,
  totalPrompts,
  doneTotal,
  disabled,
  onClose,
  onSelectUnit,
}: {
  units: readonly UnitSummary[];
  selectedUnit: string;
  totalPrompts: number;
  doneTotal: number;
  disabled: boolean;
  onClose: () => void;
  onSelectUnit: (unitId: string) => void;
}) {
  const choose = (unitId: string) => {
    if (disabled) return;
    onClose();
    onSelectUnit(unitId);
  };

  const card = (unitId: string, label: string, done: number, total: number) => {
    const selected = selectedUnit === unitId;
    const completed = total > 0 && done >= total;
    const ratio = total > 0 ? Math.min(1, done / total) : 0;
    return (
      <button
        key={unitId || "__all__"}
        type="button"
        className={`cat-card${selected ? " is-active" : ""}${unitId ? "" : " cat-card-all"}`}
        aria-pressed={selected}
        aria-label={STRINGS.categories.itemAria(label, done, total, selected)}
        style={{ "--cat": categoryColor(unitId) } as CSSProperties}
        onClick={() => choose(unitId)}
      >
        <span className="cat-card-top">
          <span className="cat-card-icon">
            <CategoryIcon unitId={unitId} size={20} />
          </span>
          <span className="cat-card-count">
            {completed ? "✓ " : ""}
            {STRINGS.categories.progressShort(done, total)}
          </span>
        </span>
        <span className="cat-card-name">{label}</span>
        <span className="cat-card-track" aria-hidden="true">
          <span className="cat-card-fill" style={{ transform: `scaleX(${ratio})` }} />
        </span>
      </button>
    );
  };

  return (
    <Sheet
      label={STRINGS.categories.sheetTitle}
      title={STRINGS.categories.sheetTitle}
      subtitle={STRINGS.picker.progress(doneTotal, totalPrompts)}
      closeLabel={STRINGS.categories.closeSheetBtn}
      onClose={onClose}
      className="cat-sheet"
    >
      {card("", STRINGS.picker.allUnits, doneTotal, totalPrompts)}
      <div className="cat-grid">{units.map((u) => card(u.id, u.label, u.done, u.total))}</div>
    </Sheet>
  );
}
