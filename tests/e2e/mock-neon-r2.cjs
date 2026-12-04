// Mock preload for E2E tests and screenshot capture without real Neon DB or R2.
// Loaded via NODE_OPTIONS="--require ./tests/e2e/mock-neon-r2.cjs" only during local test runs.
const bcrypt = require("bcryptjs");

const ADMIN_ID = "11111111-1111-1111-1111-111111111111";
const LINK_ID = "22222222-2222-2222-2222-222222222222";
const CONTRIB_ID = "33333333-3333-3333-3333-333333333333";
const REC_ID_1 = "44444444-4444-4444-4444-444444444444";
const REC_ID_2 = "55555555-5555-5555-5555-555555555555";
const ADMIN_HASH = bcrypt.hashSync("test-password-1234567890", 4);

const state = {
  admins: [
    {
      id: ADMIN_ID,
      email: "admin@test.local",
      password_hash: ADMIN_HASH,
      totp_secret_enc: null,
      created_at: new Date("2026-12-01T00:00:00Z").toISOString(),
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
    },
  ],
  contributors: [
    {
      id: CONTRIB_ID,
      invite_link_id: LINK_ID,
      anon_code: "MSK-001",
      alias: "Hablante 1",
      dialect_region: "Costa Caribe Norte (Bilwi)",
      voice_gender: "femenino",
      consent_given: true,
      consent_at: new Date("2026-12-01T10:00:00Z").toISOString(),
      created_at: new Date("2026-12-01T10:00:00Z").toISOString(),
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
      created_at: new Date("2026-12-01T00:00:00Z").toISOString(),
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
      created_at: new Date("2026-12-01T00:00:00Z").toISOString(),
    },
    {
      id: "u02_001",
      unit_id: "unidad_02_familia",
      order_index: 3,
      text_es: "Mi familia vive cerca del río.",
      text_mi: "Yang taya ba awala lamara iwi sa.",
      literal_gloss: "Mi familia río cerca vive",
      grammar_note: null,
      phonetic_hint: "yang ta-ya ba a-wa-la la-ma-ra i-wi sa",
      conflict_group_id: null,
      target_takes: 3,
      is_active: true,
      created_at: new Date("2026-12-01T00:00:00Z").toISOString(),
    },
  ],
  recordings: [
    {
      id: REC_ID_1,
      prompt_id: "u01_001",
      contributor_id: CONTRIB_ID,
      source_type: "prompt",
      text_es: "Buenos días, ¿cómo estás?",
      text_mi: "Naksa, ¿nahki sa?",
      raw_mi_key: "raw/u01_001_1.webm",
      raw_mi_mime: "audio/webm",
      raw_mi_bytes: 24500,
      raw_mi_ms: 2100,
      status: "pending",
      anon_engine: null,
      review_notes: null,
      reviewed_by: null,
      reviewed_at: null,
      raw_purged_at: null,
      client_uuid: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      created_at: new Date("2026-12-02T12:00:00Z").toISOString(),
    },
    {
      id: REC_ID_2,
      prompt_id: "u01_002",
      contributor_id: CONTRIB_ID,
      source_type: "prompt",
      text_es: "Estoy bien, gracias.",
      text_mi: "Yang pain sna, tingki.",
      raw_mi_key: "raw/u01_002_1.webm",
      raw_mi_mime: "audio/webm",
      raw_mi_bytes: 19800,
      raw_mi_ms: 1850,
      status: "approved_raw",
      anon_engine: null,
      review_notes: "Audio claro",
      reviewed_by: ADMIN_ID,
      reviewed_at: new Date("2026-12-02T13:00:00Z").toISOString(),
      raw_purged_at: null,
      client_uuid: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
      created_at: new Date("2026-12-02T12:15:00Z").toISOString(),
    },
  ],
  rate_limits: new Map(),
};

function parseSelectColumns(query) {
  const m = query.match(/^select\s+([\s\S]+?)\s+from\s+/i);
  if (!m) return [];
  const raw = m[1];
  // Split by comma outside parentheses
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
    if (asMatch) return { expr: c, name: asMatch[1] };
    const dotMatch = c.match(/"([^"]+)"\.?"([^"]+)"$/);
    if (dotMatch) return { expr: c, name: dotMatch[2] };
    const bare = c.replace(/"/g, "");
    return { expr: c, name: bare };
  });
}

function formatResult(cols, rowObjects) {
  const fields = cols.map((c) => ({ name: c.name }));
  const rows = rowObjects.map((obj) =>
    cols.map((c) => {
      const val = obj[c.name];
      if (val === undefined || val === null) return null;
      if (typeof val === "boolean") return val ? "t" : "f";
      return String(val);
    })
  );
  return { rows, fields };
}

function handleSql(query, params = []) {
  const q = query.trim();
  const ql = q.toLowerCase();

  // Rate limits upsert
  if (ql.includes("into \"rate_limits\"")) {
    const key = params[0] || "default";
    const cur = state.rate_limits.get(key) || 0;
    const next = cur + 1;
    state.rate_limits.set(key, next);
    return { rows: [[String(next)]], fields: [{ name: "count" }] };
  }

  // Audit log insert
  if (ql.includes("into \"audit_log\"")) {
    return { rows: [], fields: [] };
  }

  // Contributor insert
  if (ql.includes("into \"contributors\"")) {
    const cols = ["id", "anon_code"];
    const newRow = {
      id: CONTRIB_ID,
      anon_code: "MSK-001",
    };
    return formatResult(cols.map((n) => ({ name: n })), [newRow]);
  }

  // Recording insert
  if (ql.includes("into \"recordings\"")) {
    return { rows: [[REC_ID_1]], fields: [{ name: "id" }] };
  }

  // Prompt insert/update
  if (ql.includes("into \"prompts\"") || ql.startsWith("update \"prompts\"")) {
    return { rows: [], fields: [] };
  }

  // Invite link insert/update
  if (ql.includes("into \"invite_links\"") || ql.startsWith("update \"invite_links\"")) {
    return { rows: [[LINK_ID]], fields: [{ name: "id" }] };
  }

  // Recording update
  if (ql.startsWith("update \"recordings\"")) {
    return { rows: [[REC_ID_1]], fields: [{ name: "id" }] };
  }

  if (!ql.startsWith("select")) {
    return { rows: [], fields: [] };
  }

  const cols = parseSelectColumns(q);

  // Count queries
  if (ql.includes("count(") && !ql.includes("group by")) {
    let val = 0;
    if (ql.includes("from \"contributors\"")) val = state.contributors.length;
    else if (ql.includes("from \"recordings\"")) {
      if (ql.includes("'pending'")) val = state.recordings.filter((r) => r.status === "pending").length;
      else if (ql.includes("'approved_raw'")) val = state.recordings.filter((r) => r.status === "approved_raw").length;
      else if (ql.includes("'anonymized'")) val = state.recordings.filter((r) => r.status === "anonymized").length;
      else val = state.recordings.length;
    }
    return formatResult(cols, [{ [cols[0]?.name || "value"]: val }]);
  }

  // Unit stats in /admin dashboard
  if (ql.includes("group by") && ql.includes("from \"prompts\"")) {
    return formatResult(cols, [
      { unit_id: "unidad_01_saludos", total_prompts: 2, recorded_prompts: 2 },
      { unit_id: "unidad_02_familia", total_prompts: 1, recorded_prompts: 0 },
    ]);
  }

  // Admins query
  if (ql.includes("from \"admins\"")) {
    const emailParam = params[0];
    const matched = emailParam
      ? state.admins.filter((a) => a.email === emailParam || a.id === emailParam)
      : state.admins;
    return formatResult(cols, matched);
  }

  // Invite links query
  if (ql.includes("from \"invite_links\"")) {
    let matched = state.invite_links;
    if (params.length > 0 && typeof params[0] === "string") {
      if (params[0].startsWith("tkn_")) {
        matched = state.invite_links.filter((l) => l.token === params[0]);
      } else if (ql.includes("\"id\" =")) {
        matched = state.invite_links.filter((l) => l.id === params[0]);
      }
    }
    return formatResult(cols, matched);
  }

  // Contributors query
  if (ql.includes("from \"contributors\"")) {
    return formatResult(cols, state.contributors);
  }

  // Prompts query
  if (ql.includes("from \"prompts\"")) {
    return formatResult(cols, state.prompts);
  }

  // Recordings query (including joins with contributors / prompts)
  if (ql.includes("from \"recordings\"")) {
    const joined = state.recordings.map((r) => {
      const c = state.contributors.find((x) => x.id === r.contributor_id) || state.contributors[0];
      const p = state.prompts.find((x) => x.id === r.prompt_id) || state.prompts[0];
      return {
        ...r,
        anon_code: c?.anon_code,
        alias: c?.alias,
        dialect_region: c?.dialect_region,
        voice_gender: c?.voice_gender,
        unit_id: p?.unit_id,
      };
    });
    const statusParam = params.find((p) =>
      ["pending", "approved_raw", "rejected", "anonymized", "purged"].includes(p)
    );
    const filtered = statusParam ? joined.filter((r) => r.status === statusParam) : joined;
    return formatResult(cols, filtered);
  }

  return formatResult(cols, []);
}

const origFetch = globalThis.fetch;
globalThis.fetch = async function mockedFetch(input, init) {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  if (url.startsWith("https://localhost/sql") || url.startsWith("http://localhost/sql")) {
    const body = init && init.body ? JSON.parse(init.body) : {};
    const res = handleSql(body.query || "", body.params || []);
    return new Response(JSON.stringify(res), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
  if (url.includes("r2.cloudflarestorage.com")) {
    const method = (init && init.method) || "GET";
    if (method === "HEAD") {
      return new Response(null, { status: 200, headers: { "content-length": "24500", "content-type": "audio/webm" } });
    }
    if (method === "GET") {
      return new Response(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x00]), {
        status: 200,
        headers: { "content-type": "audio/webm" },
      });
    }
    return new Response(null, { status: 200 });
  }
  return origFetch.call(this, input, init);
};
