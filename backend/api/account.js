// GET    /api/account → { id, email, name }
// DELETE /api/account → permanently deletes the user and all their data
//                       (Apple and Google require this for apps with sign-up).
import { cors, requireUser } from './_auth.js';
import { db } from './_db.js';

export default async function handler(req, res) {
  cors(res, 'GET, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  const user = await requireUser(req, res, { strict: true });
  if (!user) return;

  try {
    const sql = await db();
    if (req.method === 'GET') {
      const rows = await sql`select id, email, name from users where id = ${user.id}`;
      if (rows.length === 0) return res.status(404).json({ error: 'Account not found' });
      return res.status(200).json(rows[0]);
    }
    if (req.method === 'DELETE') {
      // records are removed automatically (on delete cascade).
      await sql`delete from users where id = ${user.id}`;
      return res.status(200).json({ deleted: true });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    console.error('account failed', e);
    return res.status(500).json({ error: 'Could not reach the database' });
  }
}
