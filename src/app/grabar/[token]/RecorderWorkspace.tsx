"use client";

import dynamic from "next/dynamic";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { STRINGS } from "@/lib/strings.es";
import {
  buildSearchIndex,
  countDone,
  filterPrompts,
  mergeIds,
  parseStoredIds,
  pickNextPendingForUnit,
  sortPrompts,
  summarizeUnits,
  unitLabel,
  type PromptStatusFilter,
} from "@/lib/promptPicker";
import { MIN_TAKE_MS } from "@/lib/audioCapture";
import type { DeviceInfo } from "@/lib/schema";
import { generateClientUuid } from "@/lib/uuid";
import CategoryNav from "./CategoryNav";
import PickScreen from "./workspace/PickScreen";
import RecordScreen, { type PhraseView } from "./workspace/RecordScreen";
import ReviewScreen from "./workspace/ReviewScreen";
import FreeFormScreen from "./workspace/FreeFormScreen";
import ThanksScreen from "./workspace/ThanksScreen";
import { useCapture, type RecorderMode } from "./workspace/useCapture";
import { useUploadQueue } from "./workspace/useUploadQueue";

// Solo se descarga si se abre el estado de envíos
const QueueSheet = dynamic(() => import("./workspace/QueueSheet"), { ssr: false });

export interface PromptItem {
  id: string;
  unit_id: string;
  order_index: number;
  text_es: string;
  text_mi: string;
  phonetic_hint: string | null;
}

export interface StoredIdentity {
  contributor_id: string;
  anon_code: string;
}

interface RecorderWorkspaceProps {
  token: string;
  initialPrompts: PromptItem[];
  maxBytes: number;
  maxMs: number;
  identity: StoredIdentity;
}

type Step = "pick" | "record" | "review" | "thanks" | "free_form";

const PROMPTS_CACHE_KEY_PREFIX = "vm_prompts_v1_";
const DONE_CACHE_KEY_PREFIX = "vm_done_v1_";
const SKIPPED_KEY_PREFIX = "vm_skipped_v1_";

function readStoredIds(key: string): string[] {
  try {
    return parseStoredIds(localStorage.getItem(key));
  } catch {
    return [];
  }
}

function writeStoredIds(key: string, ids: Iterable<string>) {
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(ids).slice(0, 5000)));
  } catch {
    // Sin localStorage: se pierde solo la marca visual, no las grabaciones
  }
}

function collectDeviceInfo(recorderMode: RecorderMode): DeviceInfo {
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { effectiveType?: string };
  };
  const ua = nav.userAgent || "";
  const chromeMatch = ua.match(/Chrome\/(\d+)/);
  const androidMatch = ua.match(/Android\s([\d.]+)/);
  const uaShort = [
    androidMatch ? `Android ${androidMatch[1]}` : nav.platform || "Web",
    chromeMatch ? `Chrome ${chromeMatch[1]}` : "",
  ]
    .filter(Boolean)
    .join(" · ")
    .slice(0, 100);
  return {
    platform: (nav.platform || "").slice(0, 50) || undefined,
    ua_short: uaShort || undefined,
    memory_gb: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
    connection: nav.connection?.effectiveType ?? null,
    recorder_mode: recorderMode,
    screen: `${window.innerWidth}x${window.innerHeight}`,
  };
}

export default function RecorderWorkspace({
  token,
  initialPrompts,
  maxBytes,
  maxMs,
  identity,
}: RecorderWorkspaceProps) {
  const [step, setStep] = useState<Step>("pick");
  const [mode, setMode] = useState<"guided" | "community_submission">("guided");
  const [promptsList, setPromptsList] = useState<PromptItem[]>(initialPrompts);
  const [currentId, setCurrentId] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [unitFilter, setUnitFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<PromptStatusFilter>("pending");
  const [serverDoneIds, setServerDoneIds] = useState<string[]>([]);
  const [sessionDoneIds, setSessionDoneIds] = useState<string[]>([]);
  const [skippedIds, setSkippedIds] = useState<string[]>([]);
  const [flashMsg, setFlashMsg] = useState<string | null>(null);
  const [freeEs, setFreeEs] = useState("");
  const [freeMi, setFreeMi] = useState("");
  const [warningMsg, setWarningMsg] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const sendingRef = useRef(false);
  const [statusLive, setStatusLive] = useState("");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [catSheetOpen, setCatSheetOpen] = useState(false);

  const capture = useCapture({ maxMs, maxBytes });
  const uq = useUploadQueue();
  const { queue, sentHistory } = uq;

  // ---------- Datos derivados (sobre datos, nunca sobre el DOM) ----------
  const sortedPrompts = useMemo(() => sortPrompts(promptsList), [promptsList]);
  const searchIndex = useMemo(() => buildSearchIndex(sortedPrompts), [sortedPrompts]);
  const doneIds = useMemo(
    () =>
      mergeIds(
        serverDoneIds,
        sessionDoneIds,
        queue.map((q) => q.prompt_id),
        sentHistory.map((s) => s.prompt_id)
      ),
    [queue, sentHistory, serverDoneIds, sessionDoneIds]
  );
  const skippedSet = useMemo(() => new Set(skippedIds), [skippedIds]);
  const units = useMemo(() => summarizeUnits(sortedPrompts, doneIds), [doneIds, sortedPrompts]);
  const doneTotal = useMemo(() => countDone(sortedPrompts, doneIds), [doneIds, sortedPrompts]);
  const baseForCounts = useMemo(
    () => filterPrompts(sortedPrompts, { unit: unitFilter, query: deferredQuery }, doneIds, searchIndex),
    [deferredQuery, doneIds, searchIndex, sortedPrompts, unitFilter]
  );
  const visiblePrompts = useMemo(
    () =>
      statusFilter === "all" ? baseForCounts : filterPrompts(baseForCounts, { status: statusFilter }, doneIds),
    [baseForCounts, doneIds, statusFilter]
  );
  const pendingInView = useMemo(
    () => baseForCounts.reduce((n, p) => (doneIds.has(p.id) ? n : n + 1), 0),
    [baseForCounts, doneIds]
  );
  const currentPrompt = useMemo(
    () => (currentId ? (sortedPrompts.find((p) => p.id === currentId) ?? null) : null),
    [currentId, sortedPrompts]
  );
  const activeUnit = useMemo(
    () => (unitFilter ? (units.find((u) => u.id === unitFilter) ?? null) : null),
    [unitFilter, units]
  );
  const activeTotal = activeUnit ? activeUnit.total : sortedPrompts.length;
  const activeDone = activeUnit ? activeUnit.done : doneTotal;

  const findNext = useCallback(
    (fromId: string | null, extraDone?: string, extraSkipped?: string, targetUnit: string = unitFilter) => {
      const done = extraDone ? new Set([...doneIds, extraDone]) : doneIds;
      const skipped = extraSkipped ? new Set([...skippedSet, extraSkipped]) : skippedSet;
      return pickNextPendingForUnit(sortedPrompts, targetUnit, done, skipped, fromId);
    },
    [doneIds, skippedSet, sortedPrompts, unitFilter]
  );

  // ---------- Inicio: SW, caché de frases, frases hechas ----------
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    // Precarga de módulos diferidos para que estén en caché antes de quedarse sin señal
    const idle =
      (window as Window & { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback ??
      ((cb: () => void) => window.setTimeout(cb, 1500));
    idle(() => {
      void import("@/lib/webmDuration").catch(() => {});
      void import("@/lib/wavRecorder").catch(() => {});
      void import("./workspace/QueueSheet").catch(() => {});
      void import("./CategorySheet").catch(() => {});
    });
    void (async () => {
      try {
        const { get: idbGet, set: idbSet } = await import("idb-keyval");
        if (initialPrompts.length > 0) {
          await idbSet(PROMPTS_CACHE_KEY_PREFIX + token, initialPrompts);
        } else {
          const cached = await idbGet<PromptItem[]>(PROMPTS_CACHE_KEY_PREFIX + token);
          if (cached && cached.length > 0) setPromptsList(cached);
        }
      } catch {
        // IndexedDB no disponible: se sigue con lo que vino del servidor
      }
    })();
  }, [initialPrompts, token]);

  useEffect(() => {
    setServerDoneIds(readStoredIds(DONE_CACHE_KEY_PREFIX + token));
    setSkippedIds(readStoredIds(SKIPPED_KEY_PREFIX + token));
    if (!navigator.onLine) return;
    let active = true;
    const qs = new URLSearchParams({ token, contributor_id: identity.contributor_id, fields: "done" });
    fetch(`/api/contribute/session?${qs.toString()}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { done_prompt_ids?: unknown } | null) => {
        if (!active || !data || !Array.isArray(data.done_prompt_ids)) return;
        const ids = data.done_prompt_ids.filter((x): x is string => typeof x === "string");
        setServerDoneIds(ids);
        writeStoredIds(DONE_CACHE_KEY_PREFIX + token, ids);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [identity.contributor_id, token]);

  // ---------- Navegación ----------
  const resetTake = useCallback(() => {
    capture.discard();
    setWarningMsg(null);
    setFileError(null);
  }, [capture]);

  const openPrompt = useCallback(
    (id: string) => {
      resetTake();
      setFlashMsg(null);
      setMode("guided");
      setCurrentId(id);
      setStep("record");
      window.scrollTo(0, 0);
    },
    [resetTake]
  );

  const backToList = useCallback(() => {
    if (capture.isRecording) return;
    resetTake();
    setFlashMsg(null);
    setMode("guided");
    setStep("pick");
  }, [capture.isRecording, resetTake]);

  const openNextPending = () => {
    const next = findNext(null);
    if (next) openPrompt(next.id);
    else if (unitFilter) {
      setStatusFilter("pending");
      setFlashMsg(STRINGS.categories.unitCompletedFlash(unitLabel(unitFilter)));
    } else setStep("thanks");
  };

  const handleSelectUnit = useCallback(
    (nextUnit: string) => {
      if (capture.isRecording) return;
      setUnitFilter(nextUnit);
      if (step === "pick") {
        setFlashMsg(null);
        window.scrollTo(0, 0);
        return;
      }
      if (
        step === "record" &&
        mode === "guided" &&
        currentPrompt &&
        nextUnit === unitFilter &&
        (nextUnit === "" || currentPrompt.unit_id === nextUnit)
      ) {
        return;
      }
      resetTake();
      setMode("guided");
      const next = findNext(null, undefined, undefined, nextUnit);
      if (next) {
        setCurrentId(next.id);
        setStep("record");
        setFlashMsg(
          nextUnit ? STRINGS.categories.switchedFlash(unitLabel(nextUnit)) : STRINGS.categories.switchedAllFlash
        );
      } else {
        setStatusFilter("pending");
        setStep("pick");
        setFlashMsg(nextUnit ? STRINGS.categories.unitCompletedFlash(unitLabel(nextUnit)) : STRINGS.picker.allDoneHere);
      }
      window.scrollTo(0, 0);
    },
    [capture.isRecording, currentPrompt, findNext, mode, resetTake, step, unitFilter]
  );

  const handleSkip = () => {
    if (capture.isRecording || !currentPrompt) return;
    const skippedId = currentPrompt.id;
    const nextSkipped = Array.from(new Set([...skippedIds, skippedId]));
    setSkippedIds(nextSkipped);
    writeStoredIds(SKIPPED_KEY_PREFIX + token, nextSkipped);
    const next = findNext(skippedId, undefined, skippedId);
    if (next) {
      openPrompt(next.id);
      setFlashMsg(STRINGS.picker.skippedFlash);
    } else {
      backToList();
      setStatusFilter("pending");
      setFlashMsg(
        unitFilter
          ? STRINGS.categories.unitNoMoreToSkipFlash(unitLabel(unitFilter))
          : STRINGS.categories.allNoMoreToSkipFlash
      );
    }
  };

  // Cuando termina una toma, pasar a «escuchar»
  const takeSeq = capture.take?.seq ?? 0;
  useEffect(() => {
    if (takeSeq > 0) {
      setStep("review");
      setStatusLive(STRINGS.recorder.listenTitle);
    }
  }, [takeSeq]);

  useEffect(() => {
    if (capture.isRecording) setStatusLive(STRINGS.recorder.recordingNow);
  }, [capture.isRecording]);

  const handleSend = async () => {
    const take = capture.take;
    const blob = capture.blobRef.current;
    if (!take || !blob || sendingRef.current) return;
    if (take.ms < MIN_TAKE_MS || blob.size < 100) {
      setWarningMsg(STRINGS.recorder.tooShort);
      return;
    }
    if (blob.size > maxBytes) {
      setWarningMsg(STRINGS.recorder.tooBig);
      return;
    }
    const guided = mode === "guided";
    const promptId = guided ? (currentPrompt?.id ?? null) : null;

    sendingRef.current = true;
    setIsSending(true);
    try {
      await uq.enqueue({
        client_uuid: generateClientUuid(),
        token,
        contributor_id: identity.contributor_id,
        prompt_id: promptId,
        source_type: mode,
        text_es: guided ? (currentPrompt?.text_es ?? "") : freeEs.trim(),
        text_mi: guided ? (currentPrompt?.text_mi ?? "") : freeMi.trim(),
        blob,
        mime: take.mime,
        bytes: blob.size,
        ms: take.ms,
        device_info: collectDeviceInfo(take.mode),
        created_at: Date.now(),
      });
    } catch (err) {
      const { StorageQuotaError } = await import("@/lib/offlineQueue");
      if (err instanceof StorageQuotaError) {
        uq.setStorageWarning(true);
        setWarningMsg(STRINGS.recorder.storageLow);
      } else {
        setWarningMsg(STRINGS.recorder.errorGeneric);
      }
      return;
    } finally {
      sendingRef.current = false;
      setIsSending(false);
    }

    setStatusLive(navigator.onLine ? STRINGS.recorder.savedOnPhone : STRINGS.recorder.offlineNotice);
    resetTake();

    if (!guided) {
      setFreeEs("");
      setFreeMi("");
      setMode("guided");
      setStep("pick");
      setFlashMsg(STRINGS.picker.freeSentFlash);
      window.scrollTo(0, 0);
      return;
    }
    if (!promptId) {
      setStep("pick");
      return;
    }
    setSessionDoneIds((prev) => Array.from(new Set([...prev, promptId])));
    if (skippedIds.includes(promptId)) {
      const nextSkipped = skippedIds.filter((id) => id !== promptId);
      setSkippedIds(nextSkipped);
      writeStoredIds(SKIPPED_KEY_PREFIX + token, nextSkipped);
    }
    const next = findNext(promptId, promptId);
    if (next) {
      setCurrentId(next.id);
      setStep("record");
      setFlashMsg(STRINGS.picker.sentFlash);
    } else if (unitFilter) {
      setStatusFilter("pending");
      setStep("pick");
      setFlashMsg(STRINGS.categories.unitCompletedFlash(unitLabel(unitFilter)));
    } else {
      setStep("thanks");
    }
    window.scrollTo(0, 0);
  };

  const onQueryChange = useCallback((q: string) => setQuery(q), []);
  const onStatusChange = useCallback((s: PromptStatusFilter) => {
    setStatusFilter(s);
    window.scrollTo(0, 0);
  }, []);
  const openTopics = useCallback(() => setCatSheetOpen(true), []);

  // ---------- Vista ----------
  const guided = mode === "guided";
  const phrase: PhraseView = {
    unitId: guided && currentPrompt ? currentPrompt.unit_id : null,
    unitLabel: guided && currentPrompt ? unitLabel(currentPrompt.unit_id) : null,
    textMi: guided ? (currentPrompt?.text_mi ?? "") : freeMi,
    textEs: guided ? (currentPrompt?.text_es ?? "") : freeEs,
    hint: guided ? (currentPrompt?.phonetic_hint ?? null) : null,
    alreadyDone: Boolean(guided && currentPrompt && doneIds.has(currentPrompt.id)),
  };
  const pendingCount = queue.length;
  const hasCategories = units.length > 0;

  let pillText: string = STRINGS.recorder.pendingSend(pendingCount);
  if (uq.isSyncing) {
    pillText = STRINGS.recorder.sendingPill(
      Math.max(1, uq.syncTotal - pendingCount + 1),
      Math.max(uq.syncTotal, pendingCount)
    );
  } else if (!uq.isOnline) {
    pillText = STRINGS.recorder.offlineSaved(pendingCount);
  }

  return (
    <div className="collab-root">
      <header className="top-bar">
        <span className="top-bar-title">{STRINGS.appName}</span>
        <button
          type="button"
          className="code-pill"
          onClick={() => setSheetOpen(true)}
          aria-label="Ver estado de envíos"
        >
          <span className={`status-dot${pendingCount > 0 ? (uq.isOnline ? " is-pending" : " is-offline") : ""}`} aria-hidden="true" />
          {identity.anon_code}
          {pendingCount > 0 ? ` · ${pendingCount}` : ""}
        </button>
      </header>

      {hasCategories && (
        <CategoryNav
          units={units}
          selectedUnit={unitFilter}
          totalPrompts={sortedPrompts.length}
          doneTotal={doneTotal}
          disabled={capture.isRecording}
          sheetOpen={catSheetOpen}
          onSheetOpenChange={setCatSheetOpen}
          onSelectUnit={handleSelectUnit}
        />
      )}

      <main className="page-shell">
        <div className="sr-only" aria-live="polite">
          {statusLive}
        </div>

        {uq.storageWarning && (
          <div className="notice notice-warn mb-4" role="status">
            {STRINGS.recorder.storageLow}
          </div>
        )}

        {step === "pick" && (
          <PickScreen
            activeUnit={activeUnit}
            activeDone={activeDone}
            activeTotal={activeTotal}
            flashMsg={flashMsg}
            query={query}
            onQueryChange={onQueryChange}
            statusFilter={statusFilter}
            onStatusChange={onStatusChange}
            pendingInView={pendingInView}
            doneInView={baseForCounts.length - pendingInView}
            visiblePrompts={visiblePrompts}
            doneIds={doneIds}
            hasPrompts={sortedPrompts.length > 0}
            canChooseOtherTopic={units.length > 1}
            isStale={query !== deferredQuery}
            onOpenPrompt={openPrompt}
            onNext={openNextPending}
            onFreeForm={() => {
              setFlashMsg(null);
              setStep("free_form");
              window.scrollTo(0, 0);
            }}
            onOpenTopics={openTopics}
          />
        )}

        {step === "free_form" && (
          <FreeFormScreen
            freeMi={freeMi}
            freeEs={freeEs}
            onChangeMi={setFreeMi}
            onChangeEs={setFreeEs}
            onBack={backToList}
            onContinue={() => {
              resetTake();
              setMode("community_submission");
              setStep("record");
            }}
          />
        )}

        {step === "record" &&
          (guided && !currentPrompt ? (
            <section className="screen">
              <div className="empty-state">
                <h2 className="title-m">{STRINGS.recorder.emptyTitle}</h2>
                <p className="mt-2">{STRINGS.recorder.emptyBody}</p>
                <button type="button" className="btn-primary btn-full mt-4" onClick={backToList}>
                  {STRINGS.picker.backBtn}
                </button>
              </div>
            </section>
          ) : (
            <RecordScreen
              phrase={phrase}
              guided={guided}
              flashMsg={flashMsg}
              status={capture.status}
              error={capture.error}
              clipped={capture.clipped}
              meterRef={capture.meterRef}
              timerRef={capture.timerRef}
              maxMs={maxMs}
              onStart={() => {
                setFlashMsg(null);
                void capture.start();
              }}
              onStop={capture.stop}
              onBack={backToList}
              onSkip={handleSkip}
              fileError={fileError}
              onFile={(f) => {
                void capture.loadFile(f).then((err) => setFileError(err));
              }}
            />
          ))}

        {step === "review" && capture.take && (
          <ReviewScreen
            phrase={phrase}
            url={capture.take.url}
            ms={capture.take.ms}
            warning={warningMsg ?? capture.take.warning}
            sending={isSending}
            onSend={() => void handleSend()}
            onRetry={() => {
              resetTake();
              setStep("record");
            }}
          />
        )}

        {step === "thanks" && (
          <ThanksScreen
            pendingCount={pendingCount}
            onSeeAll={backToList}
            onFreeForm={() => setStep("free_form")}
            onOpenStatus={() => setSheetOpen(true)}
          />
        )}
      </main>

      {pendingCount > 0 && (
        <div className={`floating-pill${uq.isOnline ? "" : " is-offline"}`} role="status" aria-live="polite">
          <button type="button" className="floating-pill-btn" onClick={() => setSheetOpen(true)}>
            <span className="status-dot is-pending" aria-hidden="true" />
            <span>{pillText}</span>
          </button>
          {uq.isOnline && !uq.isSyncing && (
            <button type="button" className="floating-pill-action" onClick={() => void uq.sync(true)}>
              {STRINGS.recorder.sendNowBtn}
            </button>
          )}
        </div>
      )}

      {sheetOpen && (
        <QueueSheet
          queue={queue}
          sentHistory={sentHistory}
          isOnline={uq.isOnline}
          isSyncing={uq.isSyncing}
          onSyncNow={() => void uq.sync(true)}
          onClose={() => setSheetOpen(false)}
        />
      )}
    </div>
  );
}
