import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { auditLog, prompts } from "@/lib/schema";
import { getAdminSession } from "@/lib/auth";
import { promptRowSchema } from "@/lib/validate";

const MAX_IMPORT_ROWS = 5000;

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function parseCsvText(text: string): Record<string, string>[] {
  // Eliminar BOM UTF-8 si el archivo fue exportado desde Excel / LibreOffice
  const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const lines = normalized
    .split("\n")
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]!).map((h) => h.trim());
  const rows: Record<string, string>[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]!);
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = (cols[idx] ?? "").trim();
    });
    rows.push(obj);
  }
  return rows;
}

export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json(
      { error: "unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const dryRun = req.nextUrl.searchParams.get("dry_run") === "1";
  const contentType = req.headers.get("content-type") ?? "";

  let rawRows: unknown[] = [];
  try {
    if (contentType.includes("application/json")) {
      const json = await req.json();
      rawRows = Array.isArray(json)
        ? json
        : Array.isArray(json?.rows)
          ? json.rows
          : [];
    } else {
      const text = await req.text();
      rawRows = parseCsvText(text);
    }
  } catch {
    return NextResponse.json(
      { error: "parse_error" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (rawRows.length > MAX_IMPORT_ROWS) {
    return NextResponse.json(
      { error: "too_many_rows", limit: MAX_IMPORT_ROWS },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const validRows: Array<ReturnType<typeof promptRowSchema.parse>> = [];
  const errors: Array<{ row: number; message: string }> = [];

  rawRows.forEach((row, index) => {
    const parsed = promptRowSchema.safeParse(row);
    if (parsed.success) {
      validRows.push(parsed.data);
    } else {
      errors.push({
        row: index + 1,
        message: parsed.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; "),
      });
    }
  });

  if (dryRun) {
    return NextResponse.json(
      {
        dry_run: true,
        total: rawRows.length,
        valid: validRows.length,
        errors,
        preview: validRows.slice(0, 10),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  if (errors.length > 0 || validRows.length === 0) {
    return NextResponse.json(
      { error: "validation_failed", errors },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const db = getDb();
  for (const r of validRows) {
    await db
      .insert(prompts)
      .values({
        id: r.id,
        unitId: r.unit_id,
        orderIndex: r.order_index,
        textEs: r.text_es,
        textMi: r.text_mi,
        literalGloss: r.literal_gloss || null,
        grammarNote: r.grammar_note || null,
        phoneticHint: r.phonetic_hint || null,
        conflictGroupId: r.conflict_group_id || null,
        targetTakes: r.target_takes,
        isActive: r.is_active,
      })
      .onConflictDoUpdate({
        target: prompts.id,
        set: {
          unitId: r.unit_id,
          orderIndex: r.order_index,
          textEs: r.text_es,
          textMi: r.text_mi,
          literalGloss: r.literal_gloss || null,
          grammarNote: r.grammar_note || null,
          phoneticHint: r.phonetic_hint || null,
          conflictGroupId: r.conflict_group_id || null,
          targetTakes: r.target_takes,
          isActive: r.is_active,
        },
      });
  }

  await db.insert(auditLog).values({
    adminId: session.adminId,
    action: "prompts_import",
    detail: { count: validRows.length },
  });

  return NextResponse.json(
    { imported: validRows.length },
    { headers: { "Cache-Control": "no-store" } }
  );
}
