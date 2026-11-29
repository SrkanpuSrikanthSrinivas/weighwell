// Neon Postgres connection (serverless HTTP driver).
// Use as:  const sql = await db();  const rows = await sql`select 1`;

let override = null;
let cached = null;

export async function db() {
  if (override) return override;
  if (cached) return cached;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const { neon } = await import('@neondatabase/serverless');
  cached = neon(url);
  return cached;
}

/** Tests replace the database with a fake tagged-template function. */
export function setDbForTests(fn) {
  override = fn;
}
