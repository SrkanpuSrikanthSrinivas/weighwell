// Cloud backup of everything the signed-in user logs.
// GET    /api/records?offset=0   → { records: [...], next: 1000 | null }
// POST   /api/records            { records: [{ kind, id, data, deleted }] } → { saved: n }
// DELETE /api/records            → removes all of this user's records
import { cors, requireUser } from './_auth.js';
import { db } from './_db.js';

const KINDS = new Set(['profile', 'plan', 'myfoods', 'food', 'workout', 'checkin']);
const PAGE = 1000;
const MAX_BATCH = 500;

export function cleanRecords(list) {
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const r of list) {
    if (!r || !KINDS.has(r.kind) || typeof r.id !== 'string' || !r.id || r.id.length > 100) return null;
    const data = r.data && typeof r.data === 'object' && !Array.isArray(r.data) ? r.data : {};
    if (JSON.stringify(data).length > 50000) return null;
    out.push({ kind: r.kind, id: r.id, data, deleted: r.deleted === true });
  }
  return out;
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  const user = await requireUser(req, res, { strict: true });
  if (!user) return;

  try {
    const sql = await db();

    if (req.method === 'GET') {
      const offset = Math.max(0, parseInt(req.query?.offset ?? '0', 10) || 0);
      const rows = await sql`
        select kind, id, data, deleted from records
        where user_id = ${user.id}
        order by kind, id
        limit ${PAGE} offset ${offset}`;
      return res.status(200).json({ records: rows, next: rows.length === PAGE ? offset + PAGE : null });
    }

    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
      const records = cleanRecords(body.records);
      if (!records) return res.status(400).json({ error: 'Bad records' });
      if (records.length === 0) return res.status(200).json({ saved: 0 });
      if (records.length > MAX_BATCH) return res.status(413).json({ error: `At most ${MAX_BATCH} at a time` });
      await sql`
        insert into records (user_id, kind, id, data, deleted, updated_at)
        select ${user.id}::uuid, r.kind, r.id, r.data, r.deleted, now()
        from jsonb_to_recordset(${JSON.stringify(records)}::jsonb)
          as r(kind text, id text, data jsonb, deleted boolean)
        on conflict (user_id, kind, id) do update
          set data = excluded.data, deleted = excluded.deleted, updated_at = now()`;
      return res.status(200).json({ saved: records.length });
    }

    if (req.method === 'DELETE') {
      await sql`delete from records where user_id = ${user.id}`;
      return res.status(200).json({ deleted: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    console.error('records failed', e);
    return res.status(500).json({ error: 'Could not reach the database' });
  }
}
