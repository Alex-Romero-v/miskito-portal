"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * Lista virtualizada mínima (≈ 1 KB) que usa el scroll de la ventana.
 * Solo monta las filas visibles + `overscan` arriba y abajo, así el DOM nunca
 * tiene cientos de nodos aunque haya 500+ frases (teléfonos de 1–2 GB de RAM).
 *
 * Requisito: todas las filas miden `rowHeight` px (el CSS recorta el texto
 * largo; el texto completo se ve al abrir la frase).
 */
export interface VirtualListProps<T> {
  items: readonly T[];
  rowHeight: number;
  getKey: (item: T) => string;
  renderRow: (item: T, index: number) => ReactNode;
  overscan?: number;
  className?: string;
  ariaLabel?: string;
  /** Filas que se pintan antes de medir (primer render / servidor). */
  initialRows?: number;
}

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function computeRange(
  listTop: number,
  viewportHeight: number,
  count: number,
  rowHeight: number,
  overscan: number
): { start: number; end: number } {
  if (count === 0 || rowHeight <= 0) return { start: 0, end: 0 };
  const first = Math.floor(Math.max(0, -listTop) / rowHeight);
  const last = Math.ceil(Math.max(0, viewportHeight - listTop) / rowHeight);
  const start = Math.max(0, Math.min(count, first) - overscan);
  const end = Math.min(count, Math.max(start, last) + overscan);
  return { start, end };
}

export default function VirtualList<T>({
  items,
  rowHeight,
  getKey,
  renderRow,
  overscan = 4,
  className,
  ariaLabel,
  initialRows = 10,
}: VirtualListProps<T>) {
  const ref = useRef<HTMLUListElement | null>(null);
  const frame = useRef<number | null>(null);
  const [range, setRange] = useState(() => ({
    start: 0,
    end: Math.min(items.length, initialRows),
  }));

  const measure = useCallback(() => {
    frame.current = null;
    const el = ref.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top;
    const next = computeRange(top, window.innerHeight, items.length, rowHeight, overscan);
    setRange((prev) => (prev.start === next.start && prev.end === next.end ? prev : next));
  }, [items.length, overscan, rowHeight]);

  useIsoLayoutEffect(() => {
    measure();
  }, [measure]);

  useEffect(() => {
    const onScroll = () => {
      if (frame.current === null) frame.current = requestAnimationFrame(measure);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
  }, [measure]);

  const rows: ReactNode[] = [];
  const end = Math.min(range.end, items.length);
  for (let i = range.start; i < end; i++) {
    const item = items[i]!;
    rows.push(
      <li
        key={getKey(item)}
        className="vlist-row"
        aria-setsize={items.length}
        aria-posinset={i + 1}
        style={{ transform: `translateY(${i * rowHeight}px)`, height: rowHeight }}
      >
        {renderRow(item, i)}
      </li>
    );
  }

  return (
    <ul
      ref={ref}
      className={`vlist ${className ?? ""}`}
      aria-label={ariaLabel}
      style={{ height: items.length * rowHeight }}
    >
      {rows}
    </ul>
  );
}
