import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";
import { getDbEnv } from "./env";

let dbInstance: ReturnType<typeof drizzle<typeof schema>> | null = null;
let lastUrl: string | null = null;

export function getDb() {
  const url = getDbEnv().DATABASE_URL;
  if (!dbInstance || lastUrl !== url) {
    const sql = neon(url);
    dbInstance = drizzle(sql, { schema });
    lastUrl = url;
  }
  return dbInstance;
}
