"use client";

import dynamic from "next/dynamic";
import { memo, useEffect, useRef, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { STRINGS } from "@/lib/strings.es";
import type { UnitSummary } from "@/lib/promptPicker";
import { categoryColor } from "./categoryColors";

// La hoja «Temas» (cuadrícula con iconos) solo se descarga cuando se abre.
const CategorySheet = dynamic(() => import("./CategorySheet"), { ssr: false });

/** Etiqueta del tema: punto de color + nombre completo (nunca recortado). */
export function CategoryBadge({
  unitId,
  label,
  suffix,
}: {
  unitId: string;
  label: string;
  suffix?: string;
}) {
  return (
    <span className="topic-badge" style={{ "--cat": categoryColor(unitId) } as CSSProperties}>
      <span className="topic-dot" aria-hidden="true" />
      <span>
        {label}
        {suffix ?? ""}
      </span>
    </span>
  );
}

interface CategoryNavProps {
  units: readonly UnitSummary[];
  selectedUnit: string;
  totalPrompts: number;
  doneTotal: number;
  disabled: boolean;
  sheetOpen: boolean;
  onSheetOpenChange: (open: boolean) => void;
  onSelectUnit: (unitId: string) => void;
}

function CategoryNav({
  units,
  selectedUnit,
  totalPrompts,
  doneTotal,
  disabled,
  sheetOpen,
  onSheetOpenChange,
  onSelectUnit,
}: CategoryNavProps) {
  const chipRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  // Mantener visible el tema elegido (sin animar si se pidió menos movimiento)
  useEffect(() => {
    const el = chipRefs.current.get(selectedUnit);
    if (!el || typeof el.scrollIntoView !== "function") return;
    const reduced =
      document.documentElement.hasAttribute("data-lite") ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", inline: "center", block: "nearest" });
  }, [selectedUnit]);

  // Si empieza una grabación, cerrar la hoja de temas
  useEffect(() => {
    if (disabled && sheetOpen) onSheetOpenChange(false);
  }, [disabled, onSheetOpenChange, sheetOpen]);

  const allIds = ["", ...units.map((u) => u.id)];

  const onKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = -1;
    if (e.key === "ArrowRight") next = (index + 1) % allIds.length;
    else if (e.key === "ArrowLeft") next = (index - 1 + allIds.length) % allIds.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = allIds.length - 1;
    if (next >= 0) {
      e.preventDefault();
      chipRefs.current.get(allIds[next] ?? "")?.focus();
    }
  };

  const chip = (unitId: string, label: string, done: number, total: number, index: number) => {
    const selected = selectedUnit === unitId;
    const completed = total > 0 && done >= total;
    return (
      <button
        key={unitId || "__all__"}
        ref={(node) => {
          if (node) chipRefs.current.set(unitId, node);
          else chipRefs.current.delete(unitId);
        }}
        type="button"
        role="tab"
        aria-selected={selected}
        aria-label={STRINGS.categories.itemAria(label, done, total, selected)}
        tabIndex={selected ? 0 : -1}
        disabled={disabled}
        className={`cat-chip${selected ? " is-active" : ""}`}
        style={{ "--cat": categoryColor(unitId) } as CSSProperties}
        onClick={() => onSelectUnit(unitId)}
        onKeyDown={(e) => onKeyDown(e, index)}
      >
        {unitId ? <span className="topic-dot" aria-hidden="true" /> : null}
        <span className="cat-chip-name">{label}</span>
        {completed ? (
          <span className="cat-chip-check" aria-hidden="true">
            ✓
          </span>
        ) : null}
      </button>
    );
  };

  return (
    <>
      <nav
        className="cat-bar"
        aria-label={STRINGS.categories.barLabel}
        data-disabled={disabled ? "true" : undefined}
      >
        <div className="cat-bar-inner">
          <div className="cat-rail" role="tablist" aria-label={STRINGS.categories.barLabel}>
            {chip("", STRINGS.picker.allUnits, doneTotal, totalPrompts, 0)}
            {units.map((u, i) => chip(u.id, u.label, u.done, u.total, i + 1))}
          </div>
          <button
            type="button"
            className="cat-all-btn"
            disabled={disabled}
            aria-label={STRINGS.categories.openSheetAria}
            aria-haspopup="dialog"
            aria-expanded={sheetOpen}
            onClick={() => onSheetOpenChange(true)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
              <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
              <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
              <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
            </svg>
            <span>{STRINGS.categories.openSheetBtn}</span>
          </button>
        </div>
        {disabled && (
          <p className="sr-only" role="status">
            {STRINGS.categories.recordingLockHint}
          </p>
        )}
      </nav>

      {sheetOpen && (
        <CategorySheet
          units={units}
          selectedUnit={selectedUnit}
          totalPrompts={totalPrompts}
          doneTotal={doneTotal}
          disabled={disabled}
          onClose={() => onSheetOpenChange(false)}
          onSelectUnit={onSelectUnit}
        />
      )}
    </>
  );
}

export default memo(CategoryNav);
