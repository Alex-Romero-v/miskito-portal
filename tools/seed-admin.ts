import { eq } from "drizzle-orm";
import { getDb } from "../src/lib/db";
import { admins } from "../src/lib/schema";
import { hashPassword } from "../src/lib/auth";

async function main() {
  const email = process.env.ADMIN_BOOTSTRAP_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_BOOTSTRAP_PASSWORD;

  if (!email || !password || password.length < 12) {
    console.error(
      "Define ADMIN_BOOTSTRAP_EMAIL y ADMIN_BOOTSTRAP_PASSWORD (mínimo 12 caracteres) en tu entorno local."
    );
    process.exit(1);
  }

  const db = getDb();
  const existing = await db
    .select({ id: admins.id })
    .from(admins)
    .where(eq(admins.email, email))
    .limit(1);

  const passwordHash = await hashPassword(password);

  if (existing[0]) {
    await db
      .update(admins)
      .set({ passwordHash })
      .where(eq(admins.id, existing[0].id));
    console.log("Administrador actualizado correctamente.");
  } else {
    await db.insert(admins).values({
      email,
      passwordHash,
    });
    console.log("Administrador creado correctamente.");
  }
}

main().catch((err) => {
  console.error("Error al sembrar administrador:", err instanceof Error ? err.message : err);
  process.exit(1);
});
