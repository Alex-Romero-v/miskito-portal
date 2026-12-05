#!/usr/bin/env node
/**
 * Descargador CLI reanudable para Voz Miskito (Node >= 18, cero dependencias).
 * Descarga TODOS los audios + manifiesto JSON y CSV a una carpeta local,
 * verificando tamaño y SHA-256. Si se interrumpe, vuelve a ejecutar el mismo
 * comando y omitirá los archivos ya descargados e íntegros.
 *
 * Uso:
 *   PORTAL_URL=https://tu-portal.vercel.app \
 *   ADMIN_EMAIL=admin@ejemplo.com \
 *   ADMIN_PASSWORD=... \
 *   node tools/download-all.mjs --out ./respaldo-voz --status all
 *
 * También admite un manifiesto ya descargado:
 *   node tools/download-all.mjs --manifest ./export_manifest.json --out ./respaldo-voz
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

function loadEnvFiles() {
  for (const name of [".env.local", ".env"]) {
    const p = path.resolve(process.cwd(), name);
    if (!fs.existsSync(p)) continue;
    const raw = fs.readFileSync(p, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith("#")) continue;
      const idx = t.indexOf("=");
      if (idx <= 0) continue;
      const k = t.slice(0, idx).trim();
      let v = t.slice(idx + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      if (process.env[k] === undefined) process.env[k] = v;
    }
  }
}

function parseArgs(argv) {
  const opts = {
    out: "./descargas-voz-miskito",
    status: "all",
    contributor: "",
    unit: "",
    from: "",
    to: "",
    includeDeleted: false,
    manifest: "",
    concurrency: 3,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out" && argv[i + 1]) opts.out = argv[++i];
    else if (a === "--status" && argv[i + 1]) opts.status = argv[++i];
    else if (a === "--contributor" && argv[i + 1]) opts.contributor = argv[++i];
    else if (a === "--unit" && argv[i + 1]) opts.unit = argv[++i];
    else if (a === "--from" && argv[i + 1]) opts.from = argv[++i];
    else if (a === "--to" && argv[i + 1]) opts.to = argv[++i];
    else if (a === "--include-deleted") opts.includeDeleted = true;
    else if (a === "--manifest" && argv[i + 1]) opts.manifest = argv[++i];
    else if (a === "--concurrency" && argv[i + 1]) {
      const n = Number.parseInt(argv[++i], 10);
      if (Number.isFinite(n) && n >= 1 && n <= 10) opts.concurrency = n;
    }
  }
  return opts;
}

function escapeCsvCell(value) {
  if (value === null || value === undefined) return "";
  let s = typeof value === "object" ? JSON.stringify(value) : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function buildCsv(headers, rows) {
  const lines = [headers.map(escapeCsvCell).join(",")];
  for (const r of rows) {
    lines.push(headers.map((h) => escapeCsvCell(r[h])).join(","));
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

function fileSha256(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(buf).digest("hex");
}

async function loginAndGetCookie(portalUrl, email, password, totp) {
  const res = await fetch(`${portalUrl}/api/admin/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      password,
      ...(totp ? { totp } : {}),
    }),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`Fallo al iniciar sesión (${res.status}): ${txt}`);
  }
  const setCookie = res.headers.get("set-cookie");
  if (!setCookie) {
    throw new Error("El servidor no devolvió cookie de sesión.");
  }
  return setCookie.split(";")[0];
}

async function fetchAllManifestItems(portalUrl, cookie, opts) {
  const all = [];
  let page = 1;
  let hasMore = true;

  while (hasMore) {
    const qs = new URLSearchParams({
      format: "json",
      status: opts.status,
      page: String(page),
      limit: "100",
    });
    if (opts.contributor) qs.set("contributor", opts.contributor);
    if (opts.unit) qs.set("unit_id", opts.unit);
    if (opts.from) qs.set("from", new Date(opts.from).toISOString());
    if (opts.to) qs.set("to", new Date(`${opts.to}T23:59:59.999Z`).toISOString());
    if (opts.includeDeleted) qs.set("include_deleted", "1");

    const res = await fetch(`${portalUrl}/api/admin/export/manifest?${qs.toString()}`, {
      headers: { Cookie: cookie },
    });
    if (!res.ok) {
      throw new Error(`Error al leer manifiesto página ${page} (${res.status})`);
    }
    const data = await res.json();
    all.push(...(data.items || []));
    hasMore = Boolean(data.has_more);
    console.log(
      `Manifiesto página ${page}/${data.total_pages || 1}: ${all.length}/${data.total || all.length} registros`
    );
    page++;
  }
  return all;
}

async function downloadItem(item, audioDir) {
  const rawFilename =
    item.filename ||
    `${item.prompt_id || "libre"}_${item.anon_code || "VOZ"}_${String(item.id).slice(0, 8)}.webm`;
  const filename = path.basename(rawFilename).replace(/[^a-zA-Z0-9._-]+/g, "_") || `${String(item.id).slice(0, 8)}.webm`;
  const targetPath = path.join(audioDir, filename);
  const partPath = `${targetPath}.part`;

  // Reanudación: verificar si el archivo ya existe y es íntegro
  if (fs.existsSync(targetPath)) {
    const stat = fs.statSync(targetPath);
    const sizeOk = !item.raw_mi_bytes || stat.size === item.raw_mi_bytes;
    const hashOk = !item.raw_mi_sha256 || fileSha256(targetPath) === item.raw_mi_sha256;
    if (sizeOk && hashOk) {
      return { status: "skipped", filename };
    }
  }

  if (!item.url) {
    return { status: "failed", filename, error: "Sin URL firmada (¿purgado?)" };
  }

  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(item.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());

      if (item.raw_mi_bytes && buf.byteLength !== item.raw_mi_bytes) {
        throw new Error(`Tamaño distinto (${buf.byteLength} != ${item.raw_mi_bytes})`);
      }
      if (item.raw_mi_sha256) {
        const actualHash = crypto.createHash("sha256").update(buf).digest("hex");
        if (actualHash !== item.raw_mi_sha256) {
          throw new Error("SHA-256 no coincide");
        }
      }

      fs.writeFileSync(partPath, buf);
      fs.renameSync(partPath, targetPath);
      return { status: "downloaded", filename };
    } catch (err) {
      lastErr = err;
      if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
      await new Promise((r) => setTimeout(r, attempt * 1500));
    }
  }

  return {
    status: "failed",
    filename,
    error: lastErr instanceof Error ? lastErr.message : String(lastErr),
  };
}

async function main() {
  loadEnvFiles();
  const opts = parseArgs(process.argv.slice(2));
  const outDir = path.resolve(process.cwd(), opts.out);
  const audioDir = path.join(outDir, "audio");
  fs.mkdirSync(audioDir, { recursive: true });

  let items = [];
  if (opts.manifest) {
    const raw = JSON.parse(fs.readFileSync(path.resolve(opts.manifest), "utf8"));
    items = Array.isArray(raw) ? raw : raw.items || [];
    console.log(`Cargados ${items.length} registros desde ${opts.manifest}`);
  } else {
    const portalUrl = (process.env.PORTAL_URL || process.env.APP_ORIGIN || "").replace(/\/+$/, "");
    const email = process.env.ADMIN_EMAIL || process.env.ADMIN_BOOTSTRAP_EMAIL;
    const password = process.env.ADMIN_PASSWORD || process.env.ADMIN_BOOTSTRAP_PASSWORD;
    const totp = process.env.ADMIN_TOTP;

    if (!portalUrl || !email || !password) {
      console.error(
        "Define PORTAL_URL, ADMIN_EMAIL y ADMIN_PASSWORD (o pasa --manifest archivo.json)."
      );
      process.exit(1);
    }

    console.log(`Conectando a ${portalUrl}…`);
    const cookie = await loginAndGetCookie(portalUrl, email, password, totp);
    items = await fetchAllManifestItems(portalUrl, cookie, opts);
  }

  // Guardar manifiestos JSON y CSV
  const manifestJsonPath = path.join(outDir, "manifest.json");
  fs.writeFileSync(
    manifestJsonPath,
    JSON.stringify({ generated_at: new Date().toISOString(), count: items.length, items }, null, 2),
    "utf8"
  );

  const csvHeaders = [
    "id",
    "client_uuid",
    "filename",
    "status",
    "prompt_id",
    "prompt_text_version",
    "prompt_current_text_version",
    "prompt_text_matches_current",
    "prompt_text_changed_at",
    "prompt_previous_text_mi",
    "prompt_previous_text_es",
    "unit_id",
    "source_type",
    "text_es",
    "text_mi",
    "literal_gloss",
    "grammar_note",
    "anon_code",
    "dialect_region",
    "invite_link_label",
    "raw_mi_mime",
    "raw_mi_bytes",
    "raw_mi_ms",
    "raw_mi_sha256",
    "sha256_verified",
    "review_notes",
    "device_info",
    "created_at",
  ];
  fs.writeFileSync(path.join(outDir, "manifest.csv"), buildCsv(csvHeaders, items), "utf8");

  let downloaded = 0;
  let skipped = 0;
  let failed = 0;
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const idx = cursor++;
      const item = items[idx];
      const res = await downloadItem(item, audioDir);
      if (res.status === "downloaded") {
        downloaded++;
        console.log(`[OK ${idx + 1}/${items.length}] ${res.filename}`);
      } else if (res.status === "skipped") {
        skipped++;
        console.log(`[SKIP ${idx + 1}/${items.length}] ${res.filename}`);
      } else {
        failed++;
        console.error(`[FAIL ${idx + 1}/${items.length}] ${res.filename}: ${res.error}`);
      }
    }
  }

  await Promise.all(Array.from({ length: opts.concurrency }, () => worker()));

  console.log("\n=== Resumen de descarga ===");
  console.log(`Carpeta: ${outDir}`);
  console.log(`Descargados: ${downloaded} | Ya existentes válidos: ${skipped} | Fallidos: ${failed}`);
  if (failed > 0) {
    console.log("Vuelve a ejecutar el mismo comando para reintentar solo los fallidos.");
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("Error fatal:", err instanceof Error ? err.message : err);
  process.exit(1);
});
