"use client";

import { memo, useCallback } from "react";
import VirtualList from "@/components/VirtualList";
import { STRINGS } from "@/lib/strings.es";
import type { PromptStatusFilter, UnitSummary } from "@/lib/promptPicker";
import { CategoryBadge } from "../CategoryNav";
import type { PromptItem } from "../RecorderWorkspace";
import { IconCheck, IconChevron, IconMic, IconSearch } from "./icons";

/** Alto fijo de cada fila (el CSS recorta: 2 líneas en miskito, 1 en español). */
export const PROMPT_ROW_HEIGHT = 84;

const PromptRow = memo(function PromptRow({
  prompt,
  done,
  onOpen,
}: {
  prompt: PromptItem;
  done: boolean;
  onOpen: (id: string) => void;
}) {
  return (
    <button
      type="button"
      className="prompt-row"
      data-prompt-row=""
      onClick={() => onOpen(prompt.id)}
      aria-label={`${prompt.text_mi}. ${prompt.text_es}${done ? `. ${STRINGS.picker.doneMark}` : ""}`}
    >
      <span className="prompt-row-text">
        <span className="prompt-row-mi">{prompt.text_mi}</span>
        <span className="prompt-row-es">{prompt.text_es}</span>
      </span>
      <span className={done ? "prompt-row-done" : "prompt-row-go"} aria-hidden="true">
        {done ? <IconCheck /> : <IconChevron />}
      </span>
    </button>
  );
});

export interface PickScreenProps {
  activeUnit: UnitSummary | null;
  activeDone: number;
  activeTotal: number;
  flashMsg: string | null;
  query: string;
  onQueryChange: (q: string) => void;
  statusFilter: PromptStatusFilter;
  onStatusChange: (s: PromptStatusFilter) => void;
  pendingInView: number;
  doneInView: number;
  visiblePrompts: readonly PromptItem[];
  doneIds: ReadonlySet<string>;
  hasPrompts: boolean;
  canChooseOtherTopic: boolean;
  isStale: boolean;
  onOpenPrompt: (id: string) => void;
  onNext: () => void;
  onFreeForm: () => void;
  onOpenTopics: () => void;
}

export default function PickScreen(p: PickScreenProps) {
  const ratio = p.activeTotal > 0 ? Math.min(1, p.activeDone / p.activeTotal) : 0;
  const { doneIds, onOpenPrompt } = p;
  const renderRow = useCallback(
    (prompt: PromptItem) => (
      <PromptRow prompt={prompt} done={doneIds.has(prompt.id)} onOpen={onOpenPrompt} />
    ),
    [doneIds, onOpenPrompt]
  );

  const tabs: Array<[PromptStatusFilter, string]> = [
    ["pending", STRINGS.picker.tabPending(p.pendingInView)],
    ["done", STRINGS.picker.tabDone(p.doneInView)],
    ["all", STRINGS.picker.tabAll],
  ];

  return (
    <section className="screen" aria-labelledby="pick-title">
      <header className="screen-head">
        <h1 id="pick-title" className="title-xl">
          {STRINGS.picker.title}
        </h1>
        {p.activeUnit && (
          <div className="mt-2">
            <CategoryBadge unitId={p.activeUnit.id} label={p.activeUnit.label} />
          </div>
        )}
        <p className="progress-line mt-3">
          <strong>{STRINGS.picker.progressLine(p.activeDone, p.activeTotal)}</strong>{" "}
          <span>{STRINGS.picker.progressSuffix}</span>
        </p>
        <div className="progress-track mt-2" aria-hidden="true">
          <div className="progress-fill" style={{ transform: `scaleX(${ratio})` }} />
        </div>
      </header>

      {p.flashMsg && (
        <p className="flash mt-4" role="status">
          {p.flashMsg}
        </p>
      )}

      <div className="actions-stack mt-6">
        <button
          type="button"
          className="btn-primary btn-xl btn-full"
          disabled={p.activeDone >= p.activeTotal}
          onClick={p.onNext}
        >
          <IconMic />
          <span>{STRINGS.picker.nextBtn}</span>
        </button>
        <button type="button" className="btn-plain btn-full" onClick={p.onFreeForm}>
          + {STRINGS.recorder.freeModeTab}
        </button>
      </div>

      {p.hasPrompts ? (
        <>
          <div className="picker-tools mt-6">
            <label className="search-field">
              <IconSearch />
              <span className="sr-only">{STRINGS.picker.searchLabel}</span>
              <input
                id="pick-search"
                type="search"
                inputMode="search"
                enterKeyHint="search"
                placeholder={STRINGS.picker.searchPlaceholder}
                value={p.query}
                autoComplete="off"
                onChange={(e) => p.onQueryChange(e.target.value)}
              />
            </label>

            <div className="segmented" role="tablist" aria-label={STRINGS.picker.statusLabel}>
              {tabs.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={p.statusFilter === key}
                  className={`segmented-btn${p.statusFilter === key ? " is-active" : ""}`}
                  onClick={() => p.onStatusChange(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {p.visiblePrompts.length === 0 ? (
            <div className="empty-state mt-4">
              <p>
                {p.query.trim()
                  ? STRINGS.picker.noResults
                  : p.statusFilter === "pending"
                    ? STRINGS.picker.allDoneHere
                    : STRINGS.picker.noneDone}
              </p>
              {!p.query.trim() && p.statusFilter === "pending" && p.canChooseOtherTopic && (
                <button type="button" className="btn-secondary btn-full mt-3" onClick={p.onOpenTopics}>
                  {STRINGS.categories.chooseAnotherBtn}
                </button>
              )}
            </div>
          ) : (
            <div className={`list-card mt-4${p.isStale ? " is-stale" : ""}`}>
              <VirtualList
                items={p.visiblePrompts}
                rowHeight={PROMPT_ROW_HEIGHT}
                getKey={(x) => x.id}
                renderRow={renderRow}
                className="prompt-list"
                ariaLabel={STRINGS.picker.listLabel}
              />
            </div>
          )}
        </>
      ) : (
        <div className="empty-state mt-6">
          <h2 className="title-m">{STRINGS.recorder.emptyTitle}</h2>
          <p className="mt-2">{STRINGS.recorder.emptyBody}</p>
        </div>
      )}
    </section>
  );
}
