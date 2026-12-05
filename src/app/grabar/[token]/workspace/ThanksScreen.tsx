"use client";

import { STRINGS } from "@/lib/strings.es";

export default function ThanksScreen({
  pendingCount,
  onSeeAll,
  onFreeForm,
  onOpenStatus,
}: {
  pendingCount: number;
  onSeeAll: () => void;
  onFreeForm: () => void;
  onOpenStatus: () => void;
}) {
  return (
    <section className="screen screen-center" aria-labelledby="thanks-title">
      <p className="eyebrow">{STRINGS.thanks.eyebrow}</p>
      <h1 id="thanks-title" className="hero-title grad">
        {STRINGS.thanks.headline}
      </h1>
      <p className="lead mt-4">{STRINGS.thanks.body}</p>

      {pendingCount > 0 && (
        <p className="notice notice-info mt-4" role="status">
          {STRINGS.thanks.pendingWarn(pendingCount)}
        </p>
      )}

      <div className="actions-stack mt-6">
        <button type="button" className="btn-primary btn-xl btn-full" onClick={onSeeAll}>
          {STRINGS.picker.seeAllBtn}
        </button>
        <button type="button" className="btn-secondary btn-full" onClick={onFreeForm}>
          + {STRINGS.recorder.freeModeTab}
        </button>
        <button type="button" className="btn-plain btn-full" onClick={onOpenStatus}>
          {STRINGS.queueSheet.title}
        </button>
      </div>
    </section>
  );
}
