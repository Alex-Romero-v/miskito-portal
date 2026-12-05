"use client";

import { useEffect, useRef, useState } from "react";
import { formatSeconds } from "@/lib/audioCapture";
import { STRINGS } from "@/lib/strings.es";
import { IconPause, IconPlay } from "./icons";
import { PhraseCard, type PhraseView } from "./RecordScreen";

/** Reproductor de la toma: un único <audio>, progreso pintado con transform. */
function TakePlayer({ url, ms }: { url: string; ms: number }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const el = audioRef.current;
    return () => {
      if (el) {
        el.pause();
        el.removeAttribute("src");
        el.load(); // suelta el búfer de audio decodificado
      }
    };
  }, [url]);

  const toggle = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().then(
        () => setPlaying(true),
        () => setPlaying(false)
      );
    } else {
      el.pause();
      setPlaying(false);
    }
  };

  return (
    <div className="player">
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : ms / 1000;
          const r = dur > 0 ? Math.min(1, el.currentTime / dur) : 0;
          if (fillRef.current) fillRef.current.style.transform = `scaleX(${r})`;
        }}
        onEnded={() => {
          setPlaying(false);
          if (fillRef.current) fillRef.current.style.transform = "scaleX(1)";
        }}
        onPause={() => setPlaying(false)}
      />
      <button
        type="button"
        className="play-btn"
        onClick={toggle}
        aria-label={playing ? STRINGS.recorder.pause : STRINGS.recorder.play}
      >
        {playing ? <IconPause /> : <IconPlay />}
      </button>
      <div className="progress-track flex-1" aria-hidden="true">
        <div ref={fillRef} className="progress-fill" style={{ transform: "scaleX(0)" }} />
      </div>
      <span className="player-time">{formatSeconds(ms)}</span>
    </div>
  );
}

export default function ReviewScreen({
  phrase,
  url,
  ms,
  warning,
  sending,
  onSend,
  onRetry,
}: {
  phrase: PhraseView;
  url: string;
  ms: number;
  warning: string | null;
  sending: boolean;
  onSend: () => void;
  onRetry: () => void;
}) {
  return (
    <section className="screen" aria-labelledby="review-title">
      <h1 id="review-title" className="title-l">
        {STRINGS.recorder.listenTitle}
      </h1>
      <p className="lead-s mt-1">{STRINGS.recorder.listenHint}</p>

      <div className="mt-4">
        <PhraseCard phrase={phrase} compact />
      </div>

      <TakePlayer url={url} ms={ms} />

      {warning && (
        <p className="notice notice-warn mt-4" role="alert">
          {warning}
        </p>
      )}

      <div className="actions-stack mt-6">
        <button
          type="button"
          className="btn-primary btn-xl btn-full"
          disabled={sending}
          onClick={onSend}
        >
          {sending ? STRINGS.recorder.sendingBtn : STRINGS.recorder.sendBtn}
        </button>
        <button type="button" className="btn-secondary btn-full" disabled={sending} onClick={onRetry}>
          {STRINGS.recorder.retryBtn}
        </button>
      </div>
    </section>
  );
}
