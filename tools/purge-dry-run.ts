import { and, eq, isNotNull } from "drizzle-orm";
import { getDb } from "../src/lib/db";
import { recordings } from "../src/lib/schema";

async function main() {
  const db = getDb();
  const rows = await db
    .select({
      id: recordings.id,
      rawMiBytes: recordings.rawMiBytes,
      anonEngine: recordings.anonEngine,
    })
    .from(recordings)
    .where(
      and(eq(recordings.status, "anonymized"), isNotNull(recordings.rawMiKey))
    );

  const totalBytes = rows.reduce((acc, r) => acc + (r.rawMiBytes ?? 0), 0);
  const mb = (totalBytes / (1024 * 1024)).toFixed(2);
  console.log(`Simulacro de purga: ${rows.length} audios crudos elegibles (${mb} MB).`);
}

main().catch((err) => {
  console.error("Error en simulacro de purga:", err instanceof Error ? err.message : err);
  process.exit(1);
});
