"use client";

import { useEffect, useRef, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { STRINGS } from "@/lib/strings.es";
import type { UnitSummary } from "@/lib/promptPicker";

export interface CategoryPalette {
  bg: string;
  border: string;
  fg: string;
  activeBg: string;
}

const PALETTES: readonly CategoryPalette[] = [
  { bg: "#edf4ff", border: "#bdd4fb", fg: "#12408a", activeBg: "#1a56b0" }, // azul
  { bg: "#ebf7ef", border: "#b6e0c4", fg: "#14532d", activeBg: "#1b6b3a" }, // verde
  { bg: "#fef0f1", border: "#f7c2c7", fg: "#8c1421", activeBg: "#b51f2e" }, // coral/salud
  { bg: "#fef6e7", border: "#f2d29b", fg: "#783f04", activeBg: "#995006" }, // ámbar
  { bg: "#f4effe", border: "#d5c2f7", fg: "#4c1d95", activeBg: "#642cb5" }, // morado
  { bg: "#e9f7f6", border: "#a9ded9", fg: "#114e4a", activeBg: "#136863" }, // turquesa
  { bg: "#eef0fe", border: "#c1c7f7", fg: "#2b2d8a", activeBg: "#3b3fa8" }, // índigo
  { bg: "#fdf1eb", border: "#f3c6b2", fg: "#7c2d12", activeBg: "#a33b17" }, // terracota
];

const ALL_PALETTE: CategoryPalette = {
  bg: "#f0f4f8",
  border: "#c8d2dc",
  fg: "#1d1d1f",
  activeBg: "#0066cc",
};

const KNOWN_PALETTE_INDEX: Readonly<Record<string, number>> = {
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

function hashUnitId(unitId: string): number {
  let h = 0;
  for (let i = 0; i < unitId.length; i++) {
    h = (h * 31 + unitId.charCodeAt(i)) >>> 0;
  }
  return h;
}

export function getCategoryPalette(unitId: string): CategoryPalette {
  if (!unitId) return ALL_PALETTE;
  const idx = KNOWN_PALETTE_INDEX[unitId];
  if (idx !== undefined) {
    return PALETTES[idx] ?? ALL_PALETTE;
  }
  return PALETTES[hashUnitId(unitId) % PALETTES.length] ?? ALL_PALETTE;
}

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

export function CategoryBadge({
  unitId,
  label,
  suffix,
}: {
  unitId: string;
  label: string;
  suffix?: string;
}) {
  const palette = getCategoryPalette(unitId);
  return (
    <span
      className="prompt-unit-badge"
      style={{
        backgroundColor: palette.bg,
        borderColor: palette.border,
        color: palette.fg,
      }}
    >
      <CategoryIcon unitId={unitId} size={15} />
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

export default function CategoryNav({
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
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  // Mantener visible el chip seleccionado al cambiar de categoría
  useEffect(() => {
    const el = chipRefs.current.get(selectedUnit);
    if (!el || typeof el.scrollIntoView !== "function") return;
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({
      behavior: reduced ? "auto" : "smooth",
      inline: "center",
      block: "nearest",
    });
  }, [selectedUnit]);

  // Cierre del panel con tecla Escape y foco inicial en el botón Cerrar
  useEffect(() => {
    if (!sheetOpen) return;
    closeBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onSheetOpenChange(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onSheetOpenChange, sheetOpen]);

  // Si empieza una grabación, cerrar la hoja de temas automáticamente
  useEffect(() => {
    if (disabled && sheetOpen) {
      onSheetOpenChange(false);
    }
  }, [disabled, onSheetOpenChange, sheetOpen]);

  const allIds = ["", ...units.map((u) => u.id)];

  const handleTabKeyDown = (
    e: ReactKeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    let nextIndex = -1;
    if (e.key === "ArrowRight") {
      nextIndex = (index + 1) % allIds.length;
    } else if (e.key === "ArrowLeft") {
      nextIndex = (index - 1 + allIds.length) % allIds.length;
    } else if (e.key === "Home") {
      nextIndex = 0;
    } else if (e.key === "End") {
      nextIndex = allIds.length - 1;
    }
    if (nextIndex >= 0) {
      e.preventDefault();
      const targetId = allIds[nextIndex] ?? "";
      const targetEl = chipRefs.current.get(targetId);
      targetEl?.focus();
    }
  };

  const chooseFromSheet = (unitId: string) => {
    if (disabled) return;
    onSheetOpenChange(false);
    onSelectUnit(unitId);
  };

  const renderChip = (
    unitId: string,
    label: string,
    done: number,
    total: number,
    index: number
  ) => {
    const selected = selectedUnit === unitId;
    const completed = total > 0 && done >= total;
    const palette = getCategoryPalette(unitId);
    const chipStyle: CSSProperties = selected
      ? {
          backgroundColor: palette.activeBg,
          borderColor: palette.activeBg,
          color: "#ffffff",
        }
      : {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          color: palette.fg,
        };

    return (
      <button
        key={unitId || "__all__"}
        ref={(node) => {
          if (node) {
            chipRefs.current.set(unitId, node);
          } else {
            chipRefs.current.delete(unitId);
          }
        }}
        type="button"
        role="tab"
        aria-selected={selected}
        aria-label={STRINGS.categories.itemAria(label, done, total, selected)}
        tabIndex={selected ? 0 : -1}
        disabled={disabled}
        className={`cat-chip ${selected ? "cat-chip-active" : ""}`}
        style={chipStyle}
        onClick={() => onSelectUnit(unitId)}
        onKeyDown={(e) => handleTabKeyDown(e, index)}
      >
        <CategoryIcon unitId={unitId} size={16} />
        <span className="cat-chip-name">{label}</span>
        <span
          className={`cat-chip-count ${selected ? "cat-chip-count-active" : ""}`}
        >
          {completed ? "✓ " : ""}
          {STRINGS.categories.progressShort(done, total)}
        </span>
      </button>
    );
  };

  const allCompleted = totalPrompts > 0 && doneTotal >= totalPrompts;
  const allRatio =
    totalPrompts > 0 ? Math.min(1, doneTotal / totalPrompts) : 0;

  return (
    <>
      <nav
        className="cat-bar"
        aria-label={STRINGS.categories.barLabel}
        data-disabled={disabled ? "true" : undefined}
      >
        <div className="cat-bar-inner">
          <div className="cat-rail-wrap">
            <div
              className="cat-rail"
              role="tablist"
              aria-label={STRINGS.categories.barLabel}
            >
              {renderChip(
                "",
                STRINGS.picker.allUnits,
                doneTotal,
                totalPrompts,
                0
              )}
              {units.map((u, idx) =>
                renderChip(u.id, u.label, u.done, u.total, idx + 1)
              )}
            </div>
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
            <CategoryIcon unitId="" size={16} />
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
        <div
          className="sheet-backdrop cat-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={STRINGS.categories.sheetTitle}
          onClick={(e) => {
            if (e.target === e.currentTarget) onSheetOpenChange(false);
          }}
        >
          <div className="sheet-panel cat-sheet-panel">
            <div className="cat-sheet-head">
              <div>
                <h2 className="h3">{STRINGS.categories.sheetTitle}</h2>
                <p className="small-copy">
                  {STRINGS.picker.progress(doneTotal, totalPrompts)}
                </p>
              </div>
              <button
                ref={closeBtnRef}
                type="button"
                className="cat-close-btn"
                onClick={() => onSheetOpenChange(false)}
              >
                {STRINGS.categories.closeSheetBtn}
              </button>
            </div>

            <div className="cat-sheet-body">
              <button
                type="button"
                className={`cat-card cat-card-all ${selectedUnit === "" ? "cat-card-active" : ""}`}
                aria-pressed={selectedUnit === ""}
                aria-label={STRINGS.categories.itemAria(
                  STRINGS.picker.allUnits,
                  doneTotal,
                  totalPrompts,
                  selectedUnit === ""
                )}
                style={
                  selectedUnit === ""
                    ? {
                        backgroundColor: ALL_PALETTE.activeBg,
                        borderColor: ALL_PALETTE.activeBg,
                        color: "#ffffff",
                      }
                    : {
                        backgroundColor: ALL_PALETTE.bg,
                        borderColor: ALL_PALETTE.border,
                        color: ALL_PALETTE.fg,
                      }
                }
                onClick={() => chooseFromSheet("")}
              >
                <div className="cat-card-top">
                  <span className="cat-card-icon">
                    <CategoryIcon unitId="" size={20} />
                  </span>
                  <span className="cat-card-count">
                    {allCompleted ? "✓ " : ""}
                    {STRINGS.categories.progressShort(doneTotal, totalPrompts)}
                  </span>
                </div>
                <span className="cat-card-name">{STRINGS.picker.allUnits}</span>
                <div className="cat-card-track" aria-hidden="true">
                  <div
                    className="cat-card-fill"
                    style={{
                      transform: `scaleX(${allRatio})`,
                      backgroundColor:
                        selectedUnit === "" ? "#ffffff" : ALL_PALETTE.activeBg,
                    }}
                  />
                </div>
              </button>

              <div className="cat-grid">
                {units.map((u) => {
                  const selected = selectedUnit === u.id;
                  const completed = u.total > 0 && u.done >= u.total;
                  const ratio = u.total > 0 ? Math.min(1, u.done / u.total) : 0;
                  const palette = getCategoryPalette(u.id);
                  const cardStyle: CSSProperties = selected
                    ? {
                        backgroundColor: palette.activeBg,
                        borderColor: palette.activeBg,
                        color: "#ffffff",
                      }
                    : {
                        backgroundColor: palette.bg,
                        borderColor: palette.border,
                        color: palette.fg,
                      };

                  return (
                    <button
                      key={u.id}
                      type="button"
                      className={`cat-card ${selected ? "cat-card-active" : ""}`}
                      aria-pressed={selected}
                      aria-label={STRINGS.categories.itemAria(
                        u.label,
                        u.done,
                        u.total,
                        selected
                      )}
                      style={cardStyle}
                      onClick={() => chooseFromSheet(u.id)}
                    >
                      <div className="cat-card-top">
                        <span className="cat-card-icon">
                          <CategoryIcon unitId={u.id} size={20} />
                        </span>
                        <span className="cat-card-count">
                          {completed ? "✓ " : ""}
                          {STRINGS.categories.progressShort(u.done, u.total)}
                        </span>
                      </div>
                      <span className="cat-card-name">{u.label}</span>
                      <div className="cat-card-track" aria-hidden="true">
                        <div
                          className="cat-card-fill"
                          style={{
                            transform: `scaleX(${ratio})`,
                            backgroundColor: selected
                              ? "#ffffff"
                              : palette.activeBg,
                          }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
