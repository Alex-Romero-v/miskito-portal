import fs from "node:fs";
import path from "node:path";
import { loadLocalEnv } from "./load-env";
import { getDb } from "../src/lib/db";
import { prompts } from "../src/lib/schema";
import { promptRowSchema } from "../src/lib/validate";

loadLocalEnv();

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

async function main() {
  const fileArg = process.argv[2] ?? "tools/prompts.sample.csv";
  const absPath = path.resolve(process.cwd(), fileArg);
  const content = fs.readFileSync(absPath, "utf8");
  const lines = content
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((l) => l.trim().length > 0);

  if (lines.length < 2) {
    console.error("El archivo CSV no tiene filas de datos.");
    process.exit(1);
  }

  const headers = parseCsvLine(lines[0]!).map((h) => h.trim());
  const db = getDb();
  let count = 0;

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]!);
    const raw: Record<string, string> = {};
    headers.forEach((h, idx) => {
      raw[h] = (cols[idx] ?? "").trim();
    });

    const parsed = promptRowSchema.parse(raw);
    await db
      .insert(prompts)
      .values({
        id: parsed.id,
        unitId: parsed.unit_id,
        orderIndex: parsed.order_index,
        textEs: parsed.text_es,
        textMi: parsed.text_mi,
        literalGloss: parsed.literal_gloss || null,
        grammarNote: parsed.grammar_note || null,
        phoneticHint: parsed.phonetic_hint || null,
        conflictGroupId: parsed.conflict_group_id || null,
        targetTakes: parsed.target_takes,
        isActive: true,
      })
      .onConflictDoUpdate({
        target: prompts.id,
        set: {
          unitId: parsed.unit_id,
          orderIndex: parsed.order_index,
          textEs: parsed.text_es,
          textMi: parsed.text_mi,
          literalGloss: parsed.literal_gloss || null,
          grammarNote: parsed.grammar_note || null,
          phoneticHint: parsed.phonetic_hint || null,
          conflictGroupId: parsed.conflict_group_id || null,
          targetTakes: parsed.target_takes,
        },
      });
    count++;
  }

  console.log(`Se cargaron ${count} frases desde ${fileArg}.`);
}

main().catch((err) => {
  console.error(
    "Error al cargar frases:",
    err instanceof Error ? err.message : err
  );
  process.exit(1);
});
