#!/usr/bin/env node
/**
 * Auditoría de rendimiento para teléfonos de gama baja (NO se ejecuta en `npm test`).
 *
 * Mide sobre un servidor ya levantado (idealmente `next start` con el mock
 * `tests/e2e/mock-neon-r2.cjs` y MOCK_BIG=1 para 520 frases / 300 grabaciones):
 *   - JS / CSS / HTML transferidos por ruta (bytes crudos, gzip -9 y brotli q11), nº de peticiones.
 *   - LCP, TBT aproximado (suma de tareas largas − 50 ms), CLS y la peor interacción (≈ INP)
 *     con CPU ×4 y red «3G lenta» (400 kbit/s, 400 ms) emuladas por CDP.
 *   - Nodos del DOM y filas de frases tras recorrer la lista completa.
 *   - Heap JS tras 100 interacciones (búsqueda + cambio de tema), con GC forzado.
 *   - Opcional: Lighthouse móvil (si LIGHTHOUSE_DIR apunta a un node_modules con lighthouse).
 * Y compara con los presupuestos de `tools/perf-budgets.json` (código de salida 1 si se superan).
 *
 * Uso:
 *   node tools/perf-audit.mjs --base http://localhost:3141 --out /tmp/perf.json [--label DESPUES]
 *   LIGHTHOUSE_DIR=/tmp/lh/node_modules node tools/perf-audit.mjs --base ... --lighthouse
 */
import { chromium } from "@playwright/test";
import { execFile, spawn } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import zlib from "node:zlib";

const execFileP = promisify(execFile);
const args = process.argv.slice(2);
const arg = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const flag = (name) => args.includes(`--${name}`);

const BASE = arg("base", "http://localhost:3141");
const OUT = arg("out", "");
const LABEL = arg("label", "medicion");
const TOKEN = arg("token", "tkn_DEMO_VALIDO");
const ADMIN_EMAIL = process.env.PERF_ADMIN_EMAIL || "admin@test.local";
const ADMIN_PASSWORD = process.env.PERF_ADMIN_PASSWORD || "test-password-1234567890";
const IDENTITY = {
  contributor_id: "33333333-3333-3333-3333-333333333333",
  anon_code: "VOZ-001",
};

const SLOW_3G = {
  offline: false,
  latency: 400,
  downloadThroughput: (400 * 1024) / 8,
  uploadThroughput: (400 * 1024) / 8,
};
const CPU_SLOWDOWN = 4;

const gz = (buf) => zlib.gzipSync(buf, { level: 9 }).length;
const br = (buf) =>
  zlib.brotliCompressSync(buf, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
  }).length;
const kb = (n) => Math.round((n / 1024) * 10) / 10;

async function adminCookie() {
  const res = await fetch(`${BASE}/api/admin/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  const set = res.headers.get("set-cookie") || "";
  const m = set.match(/^([^=]+)=([^;]+)/);
  if (!res.ok || !m) throw new Error(`login admin falló (${res.status})`);
  return { name: m[1], value: m[2] };
}

/** Script inyectado antes de cargar: registra LCP, CLS, tareas largas e interacciones. */
const OBSERVERS = `(() => {
  const w = window; w.__perf = { lcp: 0, cls: 0, longTasks: [], events: [] };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__perf.lcp = e.startTime; })
    .observe({ type: "largest-contentful-paint", buffered: true }); } catch (e) {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) w.__perf.cls += e.value; })
    .observe({ type: "layout-shift", buffered: true }); } catch (e) {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__perf.longTasks.push([e.startTime, e.duration]); })
    .observe({ type: "longtask", buffered: true }); } catch (e) {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.interactionId) w.__perf.events.push([e.name, e.duration]); })
    .observe({ type: "event", buffered: true, durationThreshold: 16 }); } catch (e) {}
})();`;

async function measureRoute(browser, { name, url, cookie, identity, ready, throttle = true }) {
  const context = await browser.newContext({
    viewport: { width: 360, height: 740 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  if (cookie) {
    const u = new URL(BASE);
    await context.addCookies([{ ...cookie, domain: u.hostname, path: "/" }]);
  }
  const page = await context.newPage();
  await page.addInitScript(OBSERVERS);
  if (identity) {
    await page.addInitScript(
      ([key, val]) => {
        try {
          localStorage.setItem(key, val);
        } catch {}
      },
      [`vm_contrib_v1_${TOKEN}`, JSON.stringify(identity)]
    );
  }
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Performance.enable");
  if (throttle) {
    await cdp.send("Network.emulateNetworkConditions", SLOW_3G);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU_SLOWDOWN });
  }

  const resources = [];
  page.on("response", async (res) => {
    const req = res.request();
    const type = req.resourceType();
    if (!["document", "script", "stylesheet", "font", "image", "fetch", "xhr"].includes(type)) return;
    try {
      const body = await res.body();
      resources.push({ url: res.url(), type, raw: body.length, gzip: gz(body), brotli: br(body) });
    } catch {
      resources.push({ url: res.url(), type, raw: 0, gzip: 0, brotli: 0 });
    }
  });

  const t0 = Date.now();
  await page.goto(url, { waitUntil: "load", timeout: 180_000 });
  if (ready) await ready(page);
  await page.waitForLoadState("networkidle", { timeout: 180_000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const readyMs = Date.now() - t0;

  const vitals = await page.evaluate(() => {
    const p = window.__perf;
    const nav = performance.getEntriesByType("navigation")[0];
    const fcp = performance.getEntriesByName("first-contentful-paint")[0];
    const tbt = p.longTasks
      .filter(([s]) => !fcp || s >= fcp.startTime)
      .reduce((acc, [, d]) => acc + Math.max(0, d - 50), 0);
    return {
      fcp: fcp ? Math.round(fcp.startTime) : null,
      lcp: Math.round(p.lcp),
      cls: Math.round(p.cls * 1000) / 1000,
      tbt: Math.round(tbt),
      longTasks: p.longTasks.length,
      domContentLoaded: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      domNodes: document.getElementsByTagName("*").length,
    };
  });

  // JS crítico = pedido antes del evento load; el resto es precarga diferida (para usar sin señal)
  const timing = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0];
    const loadEnd = nav ? nav.loadEventEnd : 0;
    return {
      loadEnd,
      late: performance
        .getEntriesByType("resource")
        .filter((e) => e.initiatorType === "script" && e.startTime > loadEnd)
        .map((e) => new URL(e.name).pathname),
    };
  });
  const lateSet = new Set(timing.late);
  const isLate = (r) => lateSet.has(new URL(r.url).pathname);

  const sum = (type, key) =>
    resources.filter((r) => r.type === type).reduce((a, r) => a + r[key], 0);
  const result = {
    name,
    url,
    readyMs,
    requests: resources.length,
    js: { files: resources.filter((r) => r.type === "script").length, raw: sum("script", "raw"), gzip: sum("script", "gzip"), brotli: sum("script", "brotli") },
    jsCritical: {
      gzip: resources.filter((r) => r.type === "script" && !isLate(r)).reduce((a, r) => a + r.gzip, 0),
      brotli: resources.filter((r) => r.type === "script" && !isLate(r)).reduce((a, r) => a + r.brotli, 0),
    },
    jsDeferredGzip: resources.filter((r) => r.type === "script" && isLate(r)).reduce((a, r) => a + r.gzip, 0),
    css: { files: resources.filter((r) => r.type === "stylesheet").length, raw: sum("stylesheet", "raw"), gzip: sum("stylesheet", "gzip"), brotli: sum("stylesheet", "brotli") },
    html: { raw: sum("document", "raw"), gzip: sum("document", "gzip"), brotli: sum("document", "brotli") },
    fonts: sum("font", "raw"),
    images: sum("image", "raw"),
    data: { raw: sum("fetch", "raw") + sum("xhr", "raw"), gzip: sum("fetch", "gzip") + sum("xhr", "gzip") },
    totalTransferGzip: resources.reduce((a, r) => a + r.gzip, 0),
    vitals,
    scripts: resources
      .filter((r) => r.type === "script")
      .map((r) => ({ file: new URL(r.url).pathname.split("/").pop(), gzip: r.gzip })),
  };
  return { result, page, context, cdp };
}

async function heapUsed(cdp) {
  await cdp.send("HeapProfiler.enable").catch(() => {});
  await cdp.send("HeapProfiler.collectGarbage").catch(() => {});
  await cdp.send("HeapProfiler.collectGarbage").catch(() => {});
  const { metrics } = await cdp.send("Performance.getMetrics");
  const get = (n) => metrics.find((m) => m.name === n)?.value ?? 0;
  return { jsHeapUsed: get("JSHeapUsedSize"), nodes: get("Nodes"), listeners: get("JSEventListeners") };
}

/** Recorre la lista completa (pulsa «Ver más» si existe y desplaza hasta el final). */
async function walkWholeList(page) {
  for (let i = 0; i < 40; i++) {
    const more = page.getByRole("button", { name: /^Ver más/ });
    if ((await more.count()) === 0) break;
    await more.first().click();
    await page.waitForTimeout(150);
  }
  let maxRows = 0;
  let maxNodes = 0;
  for (let i = 0; i < 80; i++) {
    const s = await page.evaluate(() => {
      window.scrollBy(0, window.innerHeight * 0.9);
      return {
        rows: document.querySelectorAll(".prompt-row, [data-prompt-row]").length,
        nodes: document.getElementsByTagName("*").length,
        atEnd: window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4,
      };
    });
    maxRows = Math.max(maxRows, s.rows);
    maxNodes = Math.max(maxNodes, s.nodes);
    await page.waitForTimeout(60);
    if (s.atEnd) break;
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  return { maxRows, maxNodes };
}

async function interact100(page) {
  const search = page.locator('input[type="search"]').first();
  const tabs = page.getByRole("navigation", { name: "Temas de frases" }).getByRole("tab");
  const nTabs = await tabs.count();
  const words = ["miskitu", "frase", "bila", "kaikaia", "tema"];
  const durations = [];
  let done = 0;
  for (let i = 0; done < 100 && i < 200; i++) {
    const t = performance.now();
    if (i % 2 === 0 && (await search.count()) > 0) {
      await search.fill(words[(i / 2) % words.length].slice(0, 1 + (i % 6)));
    } else if (nTabs > 0) {
      await tabs.nth(i % nTabs).click();
    } else {
      continue;
    }
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))));
    durations.push(performance.now() - t);
    done++;
  }
  if ((await search.count()) > 0) await search.fill("");
  if (nTabs > 0) await tabs.first().click();
  const events = await page.evaluate(() => window.__perf.events.map(([, d]) => d));
  events.sort((a, b) => b - a);
  durations.sort((a, b) => a - b);
  return {
    interactions: done,
    worstEventMs: Math.round(events[0] ?? 0),
    p98EventMs: Math.round(events[Math.floor(events.length * 0.02)] ?? 0),
    medianRoundTripMs: Math.round(durations[Math.floor(durations.length / 2)] ?? 0),
  };
}

async function runLighthouse(name, url, { cookie, identity, throttling }) {
  const dir = process.env.LIGHTHOUSE_DIR;
  if (!dir) return null;
  const cli = path.join(dir, "lighthouse", "cli", "index.js");
  const profile = mkdtempSync(path.join(tmpdir(), "lh-prof-"));
  const port = 9300 + Math.floor(Math.random() * 500);
  const chrome = spawn(
    process.env.CHROME_PATH || "/usr/bin/google-chrome",
    [
      "--headless=new",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-gpu",
      "about:blank",
    ],
    { stdio: "ignore" }
  );
  try {
    await new Promise((r) => setTimeout(r, 1500));
    if (identity) {
      const b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
      const ctx = b.contexts()[0];
      const p = await ctx.newPage();
      await p.goto(`${BASE}/robots.txt`);
      await p.evaluate(
        ([k, v]) => localStorage.setItem(k, v),
        [`vm_contrib_v1_${TOKEN}`, JSON.stringify(identity)]
      );
      await p.close();
      await b.close().catch(() => {});
    }
    const outFile = path.join(profile, "lh.json");
    const lhArgs = [
      cli,
      url,
      `--port=${port}`,
      "--output=json",
      `--output-path=${outFile}`,
      "--only-categories=performance,accessibility",
      "--form-factor=mobile",
      "--screenEmulation.mobile",
      "--screenEmulation.width=360",
      "--screenEmulation.height=740",
      "--screenEmulation.deviceScaleFactor=2",
      "--throttling-method=simulate",
      `--throttling.rttMs=${throttling.rttMs}`,
      `--throttling.throughputKbps=${throttling.kbps}`,
      `--throttling.cpuSlowdownMultiplier=${throttling.cpu}`,
      "--quiet",
    ];
    if (identity) lhArgs.push("--disable-storage-reset");
    if (cookie) lhArgs.push(`--extra-headers=${JSON.stringify({ Cookie: `${cookie.name}=${cookie.value}` })}`);
    await execFileP(process.execPath, lhArgs, { timeout: 240_000 });
    const lhr = JSON.parse(readFileSync(outFile, "utf8"));
    const a = lhr.audits;
    return {
      name,
      profile: throttling.label,
      performance: Math.round((lhr.categories.performance?.score ?? 0) * 100),
      accessibility: Math.round((lhr.categories.accessibility?.score ?? 0) * 100),
      fcpMs: Math.round(a["first-contentful-paint"]?.numericValue ?? 0),
      lcpMs: Math.round(a["largest-contentful-paint"]?.numericValue ?? 0),
      tbtMs: Math.round(a["total-blocking-time"]?.numericValue ?? 0),
      cls: Math.round((a["cumulative-layout-shift"]?.numericValue ?? 0) * 1000) / 1000,
      ttiMs: Math.round(a["interactive"]?.numericValue ?? 0),
      speedIndexMs: Math.round(a["speed-index"]?.numericValue ?? 0),
      transferKB: kb(a["total-byte-weight"]?.numericValue ?? 0),
      domSize: a["dom-size"]?.numericValue ?? null,
    };
  } catch (err) {
    return { name, profile: throttling.label, error: String(err?.message || err).slice(0, 300) };
  } finally {
    chrome.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 500));
    rmSync(profile, { recursive: true, force: true });
  }
}

async function main() {
  const cookie = await adminCookie();
  const browser = await chromium.launch({
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--enable-precise-memory-info"],
  });
  const out = { label: LABEL, base: BASE, date: new Date().toISOString(), routes: [], list: null, lighthouse: [] };

  const pickReady = async (page) => {
    await page.getByRole("heading", { name: /Elige una frase|Frases/ }).first().waitFor({ timeout: 180_000 });
  };

  // 1. Grabador, primera visita (consentimiento)
  {
    const { result, context } = await measureRoute(browser, { name: "grabar (primera visita)", url: `${BASE}/grabar/${TOKEN}` });
    out.routes.push(result);
    await context.close();
  }
  // 2. Grabador, colaborador que vuelve (lista de frases)
  {
    const { result, page, context, cdp } = await measureRoute(browser, {
      name: "grabar (lista, colaborador que vuelve)",
      url: `${BASE}/grabar/${TOKEN}`,
      identity: IDENTITY,
      ready: pickReady,
    });
    out.routes.push(result);
    // Memoria e interacciones sobre la lista (CPU ×4, sin limitar red)
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const heap0 = await heapUsed(cdp);
    const listaInicial = await page.evaluate(() => ({
      rows: document.querySelectorAll(".prompt-row, [data-prompt-row]").length,
      nodes: document.getElementsByTagName("*").length,
    }));
    const walk = await walkWholeList(page);
    const inter = await interact100(page);
    const heap1 = await heapUsed(cdp);
    out.list = {
      totalPromptsInPage: await page.evaluate(() => {
        const m = document.body.innerText.match(/(\d+)\s+de\s+(\d+)/);
        return m ? Number(m[2]) : null;
      }),
      initialRows: listaInicial.rows,
      initialDomNodes: listaInicial.nodes,
      afterWalkMaxRows: walk.maxRows,
      afterWalkMaxDomNodes: walk.maxNodes,
      heapBeforeMB: Math.round((heap0.jsHeapUsed / 1048576) * 100) / 100,
      heapAfter100MB: Math.round((heap1.jsHeapUsed / 1048576) * 100) / 100,
      listenersAfter: heap1.listeners,
      ...inter,
    };
    await context.close();
  }
  // 3. Admin
  for (const [name, p] of [
    ["admin inicio", "/admin"],
    ["admin revisar", "/admin/revisar"],
    ["admin frases", "/admin/frases"],
  ]) {
    const { result, context } = await measureRoute(browser, { name, url: `${BASE}${p}`, cookie });
    out.routes.push(result);
    await context.close();
  }
  await browser.close();

  if (flag("lighthouse")) {
    const profiles = [
      { label: "Lighthouse móvil «Slow 4G» (150 ms, 1,6 Mbit/s, CPU ×4)", rttMs: 150, kbps: 1638, cpu: 4 },
      { label: "3G lenta (400 ms, 400 kbit/s, CPU ×6)", rttMs: 400, kbps: 400, cpu: 6 },
    ];
    for (const prof of profiles) {
      out.lighthouse.push(await runLighthouse("grabar (primera visita)", `${BASE}/grabar/${TOKEN}`, { throttling: prof }));
      out.lighthouse.push(await runLighthouse("grabar (colaborador que vuelve)", `${BASE}/grabar/${TOKEN}`, { identity: IDENTITY, throttling: prof }));
      out.lighthouse.push(await runLighthouse("admin inicio", `${BASE}/admin`, { cookie, throttling: prof }));
      out.lighthouse.push(await runLighthouse("admin revisar", `${BASE}/admin/revisar`, { cookie, throttling: prof }));
    }
  }

  // Presupuestos
  const budgets = JSON.parse(readFileSync(new URL("./perf-budgets.json", import.meta.url), "utf8"));
  const failures = [];
  for (const r of out.routes) {
    const b = r.name.startsWith("admin") ? budgets.admin : budgets.grabar;
    if (r.jsCritical.gzip / 1024 > b.jsGzipKB)
      failures.push(`${r.name}: JS crítico ${kb(r.jsCritical.gzip)} KB gzip > ${b.jsGzipKB}`);
    if (r.jsDeferredGzip / 1024 > b.jsDeferredGzipKB)
      failures.push(`${r.name}: JS diferido ${kb(r.jsDeferredGzip)} KB gzip > ${b.jsDeferredGzipKB}`);
    if (r.css.gzip / 1024 > b.cssGzipKB) failures.push(`${r.name}: CSS ${kb(r.css.gzip)} KB gzip > ${b.cssGzipKB}`);
    if (r.fonts > 0) failures.push(`${r.name}: descarga fuentes web (${r.fonts} B)`);
    if (r.vitals.cls > budgets.cls) failures.push(`${r.name}: CLS ${r.vitals.cls} > ${budgets.cls}`);
  }
  if (out.list && out.list.afterWalkMaxRows > budgets.maxPromptRowsInDom)
    failures.push(`lista: ${out.list.afterWalkMaxRows} filas en el DOM > ${budgets.maxPromptRowsInDom}`);
  for (const l of out.lighthouse) {
    if (!l || l.error || !l.profile.startsWith("Lighthouse")) continue;
    const b = l.name.startsWith("admin") ? budgets.admin : budgets.grabar;
    if (l.lcpMs > b.lcpMs) failures.push(`${l.name} (Lighthouse): LCP ${l.lcpMs} ms > ${b.lcpMs}`);
    if (l.tbtMs > b.tbtMs) failures.push(`${l.name} (Lighthouse): TBT ${l.tbtMs} ms > ${b.tbtMs}`);
  }
  out.budgetFailures = failures;

  // Resumen legible
  console.log(`\n== ${LABEL} (${BASE}) ==`);
  for (const r of out.routes) {
    console.log(
      `${r.name.padEnd(42)} JS ${String(kb(r.js.gzip)).padStart(6)} KB gz [crítico ${kb(r.jsCritical.gzip)} gz / ${kb(r.jsCritical.brotli)} br + diferido ${kb(r.jsDeferredGzip)}] (${r.js.files} arch.) · CSS ${kb(r.css.gzip)} KB gz · HTML ${kb(r.html.gzip)} KB gz · ${r.requests} pet. · LCP ${r.vitals.lcp} ms · TBT ${r.vitals.tbt} ms · CLS ${r.vitals.cls} · DOM ${r.vitals.domNodes}`
    );
  }
  if (out.list) console.log("lista:", JSON.stringify(out.list));
  for (const l of out.lighthouse) console.log("lighthouse:", JSON.stringify(l));
  console.log(failures.length ? `\nPresupuestos superados:\n- ${failures.join("\n- ")}` : "\nPresupuestos: OK");
  if (OUT) writeFileSync(OUT, JSON.stringify(out, null, 2));
  process.exitCode = failures.length && flag("strict") ? 1 : 0;
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
