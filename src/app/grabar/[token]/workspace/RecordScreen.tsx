"use client";

import type { RefObject } from "react";
import { CAPTURE_MESSAGES, formatSeconds, needsFileFallback, type CaptureErrorKind } from "@/lib/audioCapture";
import { STRINGS } from "@/lib/strings.es";
import { CategoryBadge } from "../CategoryNav";
import { IconBack, IconMic, IconSkip, IconStop, IconUpload } from "./icons";

export interface PhraseView {
  unitId: string | null;
  unitLabel: string | null;
  textMi: string;
  textEs: string;
  hint: string | null;
  alreadyDone: boolean;
}

export function PhraseCard({ phrase, compact = false }: { phrase: PhraseView; compact?: boolean }) {
  return (
    <div className={`phrase-card${compact ? " is-compact" : ""}`}>
      {phrase.unitId && phrase.unitLabel ? (
        <CategoryBadge
          unitId={phrase.unitId}
          label={phrase.unitLabel}
          suffix={phrase.alreadyDone ? ` · ${STRINGS.picker.alreadyDone}` : undefined}
        />
      ) : (
        <span className="topic-badge">
          <span>{STRINGS.recorder.freeModeTab}</span>
        </span>
      )}
      <h2 className="phrase-mi">{phrase.textMi}</h2>
      <p className="phrase-es">{phrase.textEs}</p>
      {phrase.hint && !compact ? <p className="phrase-hint">{phrase.hint}</p> : null}
    </div>
  );
}

export default function RecordScreen({
  phrase,
  guided,
  flashMsg,
  status,
  error,
  clipped,
  meterRef,
  timerRef,
  maxMs,
  onStart,
  onStop,
  onBack,
  onSkip,
  onFile,
  fileError,
}: {
  phrase: PhraseView;
  guided: boolean;
  flashMsg: string | null;
  status: "idle" | "starting" | "recording";
  error: CaptureErrorKind | null;
  clipped: boolean;
  meterRef: RefObject<HTMLDivElement | null>;
  timerRef: RefObject<HTMLSpanElement | null>;
  maxMs: number;
  onStart: () => void;
  onStop: () => void;
  onBack: () => void;
  onSkip: () => void;
  onFile: (file: File) => void;
  fileError: string | null;
}) {
  const recording = status === "recording";
  const showFile = error ? needsFileFallback(error) : false;

  return (
    <section className="screen" aria-label={STRINGS.recorder.recordBtn}>
      <div className="nav-row">
        <button type="button" className="back-btn" disabled={recording} onClick={onBack}>
          <IconBack />
          <span>{STRINGS.picker.backBtn}</span>
        </button>
      </div>

      {flashMsg && (
        <p className="flash" role="status">
          {flashMsg}
        </p>
      )}

      <PhraseCard phrase={phrase} />

      <div className={`rec-stage${recording ? " is-recording" : ""}`}>
        <button
          type="button"
          className="rec-btn"
          onClick={recording ? onStop : onStart}
          disabled={status === "starting"}
          aria-label={recording ? STRINGS.recorder.stopBtn : STRINGS.recorder.recordBtn}
        >
          <span className="rec-btn-ring" aria-hidden="true" />
          {recording ? <IconStop /> : <IconMic size={34} />}
        </button>
        <p className="rec-caption" aria-hidden="true">
          {status === "starting"
            ? STRINGS.recorder.starting
            : recording
              ? STRINGS.recorder.tapToStop
              : STRINGS.recorder.tapToRecord}
        </p>
        <div className="meter" aria-hidden="true">
          <div ref={meterRef} className="meter-fill" />
        </div>
        <p className="rec-timer">
          <span ref={timerRef}>{formatSeconds(0)}</span>
          <span className="rec-timer-max"> / {formatSeconds(maxMs - 300)}</span>
        </p>
        {clipped && recording ? (
          <p className="text-warn small-copy">{STRINGS.recorder.tooLoud}</p>
        ) : (
          <p className="small-copy">{STRINGS.recorder.hint}</p>
        )}
      </div>

      {error && (
        <div className="notice notice-warn mt-4" role="alert">
          <p>{CAPTURE_MESSAGES[error]}</p>
          {showFile && (
            <>
              <label className="btn-secondary btn-full mt-3" htmlFor="audio-file-input">
                <IconUpload />
                <span>{STRINGS.recorder.uploadFallbackLabel}</span>
              </label>
              <input
                id="audio-file-input"
                type="file"
                accept="audio/*"
                capture="user"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) onFile(f);
                }}
              />
            </>
          )}
          {fileError && <p className="text-danger small-copy mt-2">{fileError}</p>}
        </div>
      )}

      {guided && (
        <button type="button" className="btn-skip btn-full" disabled={recording} onClick={onSkip}>
          <span>{STRINGS.recorder.skipPhraseBtn}</span>
          <IconSkip />
        </button>
      )}
    </section>
  );
}
