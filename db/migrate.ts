import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { loadEnv } from "../src/server/env.js";

loadEnv([".env.local", ".env"]);

const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL_UNPOOLED or DATABASE_URL is required");
}

const pool = new Pool({ connectionString, ssl: { rejectUnauthorized: false } });

async function main() {
  const sql = fs.readFileSync(path.resolve("db/schema.sql"), "utf8");
  await pool.query(sql);
  console.log("Migration completed successfully.");
}

main()
  .catch((err) => {
    console.error("Migration failed:", err);
    process.exit(1);
  })
  .finally(() => pool.end());
