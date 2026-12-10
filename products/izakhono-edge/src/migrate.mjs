import { readFile } from "node:fs/promises";
import { Pool } from "pg";
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined });
try {
  const sql = await readFile(new URL("../migrations/0001_edge_control_plane.sql", import.meta.url), "utf8");
  await pool.query(sql);
  process.stdout.write("IZAKHONO EDGE database migration applied.\n");
} finally {
  await pool.end();
}
