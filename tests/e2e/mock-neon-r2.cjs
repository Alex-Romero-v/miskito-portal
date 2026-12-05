// Mock preload for E2E tests without real Neon DB or R2.
// Loaded via NODE_OPTIONS="--require ./tests/e2e/mock-neon-r2.cjs" only during local test runs.
const bcrypt = require("bcryptjs");
const crypto = require("node:crypto");

const ADMIN_ID = "11111111-1111-1111-1111-111111111111";
const LINK_ID = "22222222-2222-2222-2222-222222222222";
const CONTRIB_ID = "33333333-3333-3333-3333-333333333333";
const REC_ID_1 = "44444444-4444-4444-4444-444444444444";
const REC_ID_2 = "55555555-5555-5555-5555-555555555555";
const ADMIN_HASH = bcrypt.hashSync("test-password-1234567890", 4);

const SAMPLE_AUDIO = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02, 0x03, 0x04]);
const SAMPLE_SHA256 = crypto.createHash("sha256").update(SAMPLE_AUDIO).digest("hex");

// Almacén en memoria para objetos subidos por PUT durante E2E
const r2Objects = new Map([
  ["raw_mi/2026/12/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.webm", SAMPLE_AUDIO],
  ["raw_mi/2026/12/bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb.webm", SAMPLE_AUDIO],
]);

const state = {
  admins: [
    {
      id: ADMIN_ID,
      email: "admin@test.local",
      password_hash: ADMIN_HASH,
      totp_secret_enc: null,
      created_at: new Date("2026-12-01T00:00:00Z").toISOString(),
      updated_at: new Date("2026-12-01T00:00:00Z").toISOString(),
    },
  ],
  invite_links: [
    {
      id: LINK_ID,
      token: "tkn_DEMO_VALIDO",
      label: "Comunidad Bilwi — Grupo A",
      is_active: true,
      expires_at: new Date("2027-12-31T23:59:59Z").toISOString(),
      max_contributors: 50,
      max_recordings: 500,
      created_at: new Date("2026-12-01T00:00:00Z").toISOString(),
      updated_at: new Date("2026-12-01T00:00:00Z").toISOString(),
    },
  ],
  contributors: [
    {
      id: CONTRIB_ID,
      invite_link_id: LINK_ID,
      anon_code: "VOZ-001",
      alias: "Hablante 1",
      dialect_region: "litoral",
      voice_gender: "F",
      consent_given: true,
      consent_at: new Date("2026-12-01T10:00:00Z").toISOString(),
      created_at: new Date("2026-12-01T00:00:00Z").toISOString(),
      updated_at: new Date("2026-12-01T00:00:00Z").toISOString(),
    },
  ],
  prompts: [
    {
      id: "u01_001",
      unit_id: "unidad_01_saludos",
      order_index: 1,
      text_es: "Buenos días, ¿cómo estás?",
      text_mi: "Naksa, ¿nahki sa?",
      literal_gloss: "Buenos días, cómo estás",
      grammar_note: "Saludo cotidiano",
      phonetic_hint: "nak-sa, nah-ki sa",
      conflict_group_id: null,
      target_takes: 3,
      is_active: true,
      text_version: 1,
      previous_text_mi: null,
      previous_text_es: null,
      text_updated_at: null,
      created_at: new Date("2026-12-01T00:00:00Z").toISOString(),
      updated_at: new Date("2026-12-01T00:00:00Z").toISOString(),
    },
    {
      id: "u01_002",
      unit_id: "unidad_01_saludos",
      order_index: 2,
      text_es: "Estoy bien, gracias.",
      text_mi: "Yang pain sna, tingki.",
      literal_gloss: "Yo bien estoy, gracias",
      grammar_note: null,
      phonetic_hint: "yang pain sna, ting-ki",
      conflict_group_id: null,
      target_takes: 3,
      is_active: true,
      text_version: 1,
      previous_text_mi: null,
      previous_text_es: null,
      text_updated_at: null,
      created_at: new Date("2026-12-01T00:00:00Z").toISOString(),
      updated_at: new Date("2026-12-01T00:00:00Z").toISOString(),
    },
    {
      id: "u02_001",
      unit_id: "unidad_02_familia",
      order_index: 1,
      text_es: "Mi mamá se llama Rosa.",
      text_mi: "Yang mama nina Rosa.",
      literal_gloss: null,
      grammar_note: null,
      phonetic_hint: null,
      conflict_group_id: null,
      target_takes: 1,
      is_active: true,
      text_version: 1,
      previous_text_mi: null,
      previous_text_es: null,
      text_updated_at: null,
      created_at: new Date("2026-12-01T00:00:00Z").toISOString(),
      updated_at: new Date("2026-12-01T00:00:00Z").toISOString(),
    },
    {
      id: "u02_002",
      unit_id: "unidad_02_familia",
      order_index: 2,
      text_es: "Mi papá trabaja en el río.",
      text_mi: "Yang papa awala ra warkka daukisa.",
      literal_gloss: null,
      grammar_note: null,
      phonetic_hint: null,
      conflict_group_id: null,
      target_takes: 1,
      is_active: true,
      text_version: 1,
      previous_text_mi: null,
      previous_text_es: null,
      text_updated_at: null,
      created_at: new Date("2026-12-01T00:00:00Z").toISOString(),
      updated_at: new Date("2026-12-01T00:00:00Z").toISOString(),
    },
    {
      id: "u02_003",
      unit_id: "unidad_02_familia",
      order_index: 3,
      text_es: "Tengo dos hermanos.",
      text_mi: "Yang muihni wal brisna.",
      literal_gloss: null,
      grammar_note: null,
      phonetic_hint: null,
      conflict_group_id: null,
      target_takes: 1,
      is_active: true,
      text_version: 1,
      previous_text_mi: null,
      previous_text_es: null,
      text_updated_at: null,
      created_at: new Date("2026-12-01T00:00:00Z").toISOString(),
      updated_at: new Date("2026-12-01T00:00:00Z").toISOString(),
    },
    {
      id: "u03_001",
      unit_id: "unidad_03_numeros",
      order_index: 1,
      text_es: "Uno, dos, tres.",
      text_mi: "Kumi, wal, yumhpa.",
      literal_gloss: null,
      grammar_note: null,
      phonetic_hint: null,
      conflict_group_id: null,
      target_takes: 1,
      is_active: true,
      text_version: 1,
      previous_text_mi: null,
      previous_text_es: null,
      text_updated_at: null,
      created_at: new Date("2026-12-01T00:00:00Z").toISOString(),
      updated_at: new Date("2026-12-01T00:00:00Z").toISOString(),
    },
    {
      id: "u03_002",
      unit_id: "unidad_03_numeros",
      order_index: 2,
      text_es: "Cuatro, cinco.",
      text_mi: "Walhwal, matsip.",
      literal_gloss: null,
      grammar_note: null,
      phonetic_hint: null,
      conflict_group_id: null,
      target_takes: 1,
      is_active: true,
      text_version: 1,
      previous_text_mi: null,
      previous_text_es: null,
      text_updated_at: null,
      created_at: new Date("2026-12-01T00:00:00Z").toISOString(),
      updated_at: new Date("2026-12-01T00:00:00Z").toISOString(),
    },
  ],
  prompt_revisions: [],
  recordings: [
    {
      id: REC_ID_1,
      prompt_id: "u01_001",
      prompt_text_version: 1,
      contributor_id: CONTRIB_ID,
      source_type: "guided",
      text_es: "Buenos días, ¿cómo estás?",
      text_mi: "Naksa, ¿nahki sa?",
      raw_mi_key: "raw_mi/2026/12/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.webm",
      raw_mi_url: null,
      raw_mi_mime: "audio/webm",
      raw_mi_bytes: SAMPLE_AUDIO.byteLength,
      raw_mi_ms: 2100,
      raw_mi_sha256: SAMPLE_SHA256,
      sha256_verified: true,
      verified_at: new Date("2026-12-02T12:00:05Z").toISOString(),
      storage_provider: "r2",
      device_info: { ua_short: "Android 11 · Chrome 88", recorder_mode: "mediarecorder" },
      recorded_at: new Date("2026-12-02T12:00:00Z").toISOString(),
      status: "verified",
      anon_engine: null,
      review_notes: null,
      reviewed_by: null,
      reviewed_at: null,
      deleted_at: null,
      deleted_by: null,
      raw_purged_at: null,
      client_uuid: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      created_at: new Date("2026-12-02T12:00:00Z").toISOString(),
      updated_at: new Date("2026-12-02T12:00:05Z").toISOString(),
    },
    {
      id: REC_ID_2,
      prompt_id: "u01_002",
      prompt_text_version: 1,
      contributor_id: CONTRIB_ID,
      source_type: "guided",
      text_es: "Estoy bien, gracias.",
      text_mi: "Yang pain sna, tingki.",
      raw_mi_key: "raw_mi/2026/12/bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb.webm",
      raw_mi_url: null,
      raw_mi_mime: "audio/webm",
      raw_mi_bytes: SAMPLE_AUDIO.byteLength,
      raw_mi_ms: 1850,
      raw_mi_sha256: SAMPLE_SHA256,
      sha256_verified: true,
      verified_at: new Date("2026-12-02T12:15:05Z").toISOString(),
      storage_provider: "r2",
      device_info: { ua_short: "Android 11 · Chrome 88", recorder_mode: "mediarecorder" },
      recorded_at: new Date("2026-12-02T12:15:00Z").toISOString(),
      status: "approved",
      anon_engine: null,
      review_notes: "Audio claro",
      reviewed_by: ADMIN_ID,
      reviewed_at: new Date("2026-12-02T13:00:00Z").toISOString(),
      deleted_at: null,
      deleted_by: null,
      raw_purged_at: null,
      client_uuid: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
      created_at: new Date("2026-12-02T12:15:00Z").toISOString(),
      updated_at: new Date("2026-12-02T13:00:00Z").toISOString(),
    },
  ],
  rate_limits: new Map(),
};

// Banco grande de frases (520 en 15 temas reales) para probar la lista virtualizada.
const BIG_UNITS = [
  "adjetivos_y_oraciones", "animales", "dialogo_salud", "frases_basicas",
  "frases_comunes", "lenguaje_teocratico", "ministerio_teocratico",
  "partes_del_cuerpo_y_frases", "posesivos", "posesivos_partes_cuerpo",
  "pronombres_atonos_e_irregulares", "pronombres_y_conjugaciones",
  "saludos_y_basicos", "sustantivos", "verbos_infinitivos",
];
function makeBigPrompts() {
  const base = new Date("2026-12-01T00:00:00Z").toISOString();
  const out = [];
  for (let i = 0; i < 520; i++) {
    const unit = BIG_UNITS[i % BIG_UNITS.length];
    out.push({
      id: `big_${String(i).padStart(4, "0")}`,
      unit_id: unit,
      order_index: Math.floor(i / BIG_UNITS.length) + 1,
      text_es: `Frase de prueba número ${i + 1} para el tema ${unit.replace(/_/g, " ")}.`,
      text_mi: `Miskitu bila ${i + 1} ${unit.slice(0, 6)} ba wal kaikaia.`,
      literal_gloss: null,
      grammar_note: null,
      phonetic_hint: i % 3 === 0 ? `mis-ki-tu ${i + 1}` : null,
      conflict_group_id: null,
      target_takes: 1,
      is_active: true,
      text_version: 1,
      previous_text_mi: null,
      previous_text_es: null,
      text_updated_at: null,
      created_at: base,
      updated_at: base,
    });
  }
  return out;
}
const BIG_PROMPTS = makeBigPrompts();
// Enlace extra: /grabar/tkn_DEMO_GRANDE muestra solo el banco grande (e2e de lista virtualizada).
const BIG_LINK_ID = "88888888-8888-4888-8888-888888888888";
state.invite_links.push({
  ...state.invite_links[0],
  id: BIG_LINK_ID,
  token: "tkn_DEMO_GRANDE",
  label: "Prueba — banco grande",
});
let lastLinkToken = null;

// Modo «datos grandes» (solo para auditoría de rendimiento, nunca en el e2e normal):
// MOCK_BIG=1 añade las 520 frases al banco general y 300 grabaciones.
if (process.env.MOCK_BIG === "1") {
  state.prompts.push(...BIG_PROMPTS);
  const template = state.recordings[0];
  for (let i = 0; i < 300; i++) {
    const hex = (i + 1).toString(16).padStart(12, "0");
    state.recordings.push({
      ...template,
      id: `66666666-6666-4666-8666-${hex}`,
      client_uuid: `77777777-7777-4777-8777-${hex}`,
      prompt_id: `big_${String(i).padStart(4, "0")}`,
      text_es: `Frase de prueba número ${i + 1}.`,
      text_mi: `Miskitu bila ${i + 1}.`,
      status: i % 4 === 0 ? "approved" : "verified",
      recorded_at: new Date(Date.UTC(2026, 11, 2, 12, i % 60)).toISOString(),
      created_at: new Date(Date.UTC(2026, 11, 2, 12, i % 60)).toISOString(),
    });
  }
}

function parseSelectColumns(query) {
  const m = query.match(/^select\s+([\s\S]+?)\s+from\s+/i);
  if (!m) return [];
  const raw = m[1];
  const cols = [];
  let depth = 0;
  let cur = "";
  for (const ch of raw) {
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      cols.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) cols.push(cur.trim());
  return cols.map((c) => {
    const asMatch = c.match(/\s+as\s+"?([^"\s]+)"?$/i);
    if (asMatch) return { expr: c, name: asMatch[1], table: null };
    const dotMatch = c.match(/"([^"]+)"\.?"([^"]+)"$/);
    if (dotMatch) return { expr: c, name: dotMatch[2], table: dotMatch[1] };
    const bare = c.replace(/"/g, "");
    return { expr: c, name: bare, table: null };
  });
}

function formatResult(cols, rowObjects) {
  const fields = cols.map((c) => ({ name: c.name }));
  const rows = rowObjects.map((obj) =>
    cols.map((c, i) => {
      const val = Array.isArray(obj) ? obj[i] : obj[c.name];
      if (val === undefined || val === null) return null;
      if (typeof val === "boolean") return val ? "t" : "f";
      if (typeof val === "object") return JSON.stringify(val);
      return String(val);
    })
  );
  return { rows, fields };
}

function applyPromptUpdate(query, params) {
  const setMatch = query.match(/set\s+([\s\S]+?)\s+where\s+/i);
  const whereMatch = query.match(/where\s+[\s\S]*?\$(\d+)/i);
  if (!setMatch || !whereMatch) return;
  const idIdx = Number(whereMatch[1]) - 1;
  const targetId = params[idIdx];
  const prompt = state.prompts.find((p) => p.id === targetId);
  if (!prompt) return;

  const assignments = setMatch[1].split(",");
  for (const part of assignments) {
    const m = part.match(/"([^"]+)"\s*=\s*\$(\d+)/);
    if (!m) continue;
    const col = m[1];
    const val = params[Number(m[2]) - 1];
    prompt[col] = val;
  }
}

function handleSql(query, params = []) {
  const q = query.trim();
  const ql = q.toLowerCase();

  if (ql.includes('into "rate_limits"')) {
    const key = params[0] || "default";
    const cur = state.rate_limits.get(key) || {
      count: 0,
      windowStart: new Date().toISOString(),
    };
    const next = { count: cur.count + 1, windowStart: cur.windowStart };
    state.rate_limits.set(key, next);
    return {
      rows: [[String(next.count), next.windowStart]],
      fields: [{ name: "count" }, { name: "window_start" }],
    };
  }

  if (ql.includes('into "audit_log"')) {
    return { rows: [], fields: [] };
  }

  if (ql.includes('into "prompt_revisions"')) {
    state.prompt_revisions.push({ params });
    return { rows: [], fields: [] };
  }

  if (ql.includes('into "contributors"')) {
    return formatResult(
      [{ name: "id" }, { name: "anon_code" }],
      [{ id: CONTRIB_ID, anon_code: "VOZ-001" }]
    );
  }

  if (ql.includes('into "recordings"')) {
    const newId = crypto.randomUUID();
    return { rows: [[newId]], fields: [{ name: "id" }] };
  }

  if (ql.includes('into "prompts"')) {
    return { rows: [], fields: [] };
  }

  if (ql.startsWith('update "prompts"')) {
    applyPromptUpdate(q, params);
    return { rows: [], fields: [] };
  }

  if (ql.startsWith('delete from "prompts"')) {
    const targetId = params[0];
    if (targetId) {
      state.prompts = state.prompts.filter((p) => p.id !== targetId);
    }
    return { rows: [], fields: [] };
  }

  if (ql.includes('into "invite_links"') || ql.startsWith('update "invite_links"')) {
    return { rows: [[LINK_ID]], fields: [{ name: "id" }] };
  }

  if (ql.startsWith('update "recordings"')) {
    if (ql.includes('"prompt_text_version"') && params.length >= 2) {
      const version = Number(params[0]);
      const pid = params[1];
      for (const r of state.recordings) {
        if (r.prompt_id === pid && r.prompt_text_version == null) {
          r.prompt_text_version = version;
        }
      }
    }
    return { rows: [[REC_ID_1]], fields: [{ name: "id" }] };
  }

  if (!ql.startsWith("select")) {
    return { rows: [], fields: [] };
  }

  const cols = parseSelectColumns(q);

  // Aggregate count/sum queries
  if (ql.includes("count(") && !ql.includes("group by")) {
    const row = {};
    for (const c of cols) {
      if (c.expr.toLowerCase().includes("sum(")) {
        row[c.name] = state.recordings.reduce((a, r) => a + (r.raw_mi_bytes || 0), 0);
      } else if (ql.includes('from "contributors"')) {
        row[c.name] = state.contributors.length;
      } else if (ql.includes('from "recordings"')) {
        if (ql.includes('"prompt_id" =') && params[0]) {
          row[c.name] = state.recordings.filter((r) => r.prompt_id === params[0]).length;
        } else if (ql.includes("distinct")) {
          row[c.name] = new Set(
            state.recordings.filter((r) => !r.deleted_at && r.prompt_id).map((r) => r.prompt_id)
          ).size;
        } else if (params.includes("verified") || ql.includes("'verified'")) {
          row[c.name] = state.recordings.filter((r) => r.status === "verified").length;
        } else if (params.includes("approved") || ql.includes("'approved'")) {
          row[c.name] = state.recordings.filter((r) => r.status === "approved").length;
        } else if (params.includes("anonymized") || ql.includes("'anonymized'")) {
          row[c.name] = state.recordings.filter(
            (r) => (r.status === "anonymized" || r.deleted_at) && r.raw_mi_key
          ).length;
        } else {
          row[c.name] = state.recordings.length;
        }
      } else if (ql.includes('from "invite_links"')) {
        row[c.name] = state.invite_links.filter(
          (l) => l.is_active && (!l.expires_at || new Date(l.expires_at) > new Date())
        ).length;
      } else {
        row[c.name] = 0;
      }
    }
    return formatResult(cols, [row]);
  }

  if (ql.includes("group by") && ql.includes('from "prompts"')) {
    const recCount = (pid) => state.recordings.filter((r) => r.prompt_id === pid).length;
    // Lista admin de frases: columnas normales + recordings_count (última columna)
    if (ql.includes('"text_es"')) {
      return formatResult(
        cols,
        state.prompts.map((p) =>
          cols.map((c, i) => (i === cols.length - 1 ? recCount(p.id) : p[c.name]))
        )
      );
    }
    // Avance por tema: unit_id, total, grabadas (por posición)
    const activePrompts = state.prompts.filter((p) => p.is_active);
    const units = [...new Set(activePrompts.map((p) => p.unit_id))];
    return formatResult(
      cols,
      units.map((u) => {
        const ps = activePrompts.filter((p) => p.unit_id === u);
        return [u, ps.length, ps.filter((p) => recCount(p.id) > 0).length];
      })
    );
  }

  if (ql.includes('from "admins"')) {
    const emailParam = params[0];
    const matched = emailParam
      ? state.admins.filter((a) => a.email === emailParam || a.id === emailParam)
      : state.admins;
    return formatResult(cols, matched);
  }

  if (ql.includes('from "invite_links"')) {
    let matched = state.invite_links;
    if (params.length > 0 && typeof params[0] === "string") {
      if (params[0].startsWith("tkn_")) {
        lastLinkToken = params[0];
        matched = state.invite_links.filter((l) => l.token === params[0]);
      } else if (ql.includes('"id" =')) {
        matched = state.invite_links.filter((l) => l.id === params[0]);
      }
    }
    return formatResult(cols, matched);
  }

  if (ql.includes('from "contributors"')) {
    return formatResult(cols, state.contributors);
  }

  if (ql.includes('from "prompts"')) {
    if (ql.includes('"id" =') && params[0]) {
      return formatResult(
        cols,
        state.prompts.filter((p) => p.id === params[0])
      );
    }
    if (ql.includes('"is_active" =')) {
      if (lastLinkToken === "tkn_DEMO_GRANDE" && !ql.includes("group by")) {
        return formatResult(cols, BIG_PROMPTS);
      }
      return formatResult(
        cols,
        state.prompts.filter((p) => p.is_active)
      );
    }
    return formatResult(cols, state.prompts);
  }

  if (ql.includes('from "recordings"')) {
    // Búsqueda por client_uuid en upload-url / confirm
    if (ql.includes('"client_uuid" =') && params[0]) {
      const found = state.recordings.filter((r) => r.client_uuid === params[0]);
      return formatResult(cols, found);
    }
    const statusParam = params.find((p) =>
      ["uploading", "received", "verified", "approved", "rejected", "anonymized"].includes(
        p
      )
    );
    const filteredRecs = statusParam
      ? state.recordings.filter((r) => r.status === statusParam)
      : state.recordings;


    // Resolver columnas respetando tabla de origen (recordings vs prompts)
    const rows = filteredRecs.map((r) => {
      const c =
        state.contributors.find((x) => x.id === r.contributor_id) ||
        state.contributors[0];
      const l = state.invite_links[0];
      const p = state.prompts.find((x) => x.id === r.prompt_id) || null;
      return cols.map((col) => {
        if (col.table === "prompts") {
          return p ? p[col.name] : null;
        }
        if (col.table === "contributors") {
          return c ? c[col.name] : null;
        }
        if (col.table === "invite_links") {
          return l ? l[col.name] : null;
        }
        if (col.name in r) return r[col.name];
        if (p && col.name in p) return p[col.name];
        if (c && col.name in c) return c[col.name];
        if (l && col.name in l) return l[col.name];
        return null;
      });
    });
    return formatResult(cols, rows);
  }

  return formatResult(cols, []);
}

function extractR2Key(urlStr) {
  const u = new URL(urlStr);
  const parts = u.pathname.replace(/^\/+/, "").split("/");
  // quitar nombre del bucket (primer segmento)
  return decodeURIComponent(parts.slice(1).join("/"));
}

const origFetch = globalThis.fetch;
globalThis.fetch = async function mockedFetch(input, init) {
  const url =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;

  if (
    url.startsWith("https://localhost/sql") ||
    url.startsWith("http://localhost/sql")
  ) {
    const body = init && init.body ? JSON.parse(init.body) : {};
    const res = handleSql(body.query || "", body.params || []);
    return new Response(JSON.stringify(res), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (url.includes("r2.cloudflarestorage.com")) {
    const method = ((init && init.method) || "GET").toUpperCase();
    const key = extractR2Key(url);
    if (method === "PUT") {
      const buf = init?.body
        ? new Uint8Array(
            init.body instanceof ArrayBuffer
              ? init.body
              : ArrayBuffer.isView(init.body)
                ? init.body.buffer
                : await new Response(init.body).arrayBuffer()
          )
        : SAMPLE_AUDIO;
      r2Objects.set(key, buf);
      return new Response(null, { status: 200 });
    }
    if (method === "HEAD") {
      const obj = r2Objects.get(key) || SAMPLE_AUDIO;
      return new Response(null, {
        status: 200,
        headers: {
          "content-length": String(obj.byteLength),
          "content-type": "audio/webm",
        },
      });
    }
    if (method === "GET") {
      const obj = r2Objects.get(key) || SAMPLE_AUDIO;
      return new Response(obj, {
        status: 200,
        headers: { "content-type": "audio/webm" },
      });
    }
    if (method === "DELETE") {
      r2Objects.delete(key);
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 200 });
  }

  return origFetch.call(this, input, init);
};
