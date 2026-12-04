import { STRINGS } from "@/lib/strings.es";

export default function NotFound() {
  return (
    <main className="page-shell">
      <section className="section-block">
        <p className="eyebrow">{STRINGS.appName}.</p>
        <h1 className="h2">{STRINGS.invalidLinkTitle}</h1>
        <p className="lead">{STRINGS.invalidLinkBody}</p>
      </section>
    </main>
  );
}
