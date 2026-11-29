// The link from the sign-in email lands here, then opens the app signed in.
import { failLogin, finishLogin } from '../../_auth.js';
import { db } from '../../_db.js';
import { verifyToken } from '../../_jwt.js';

export default async function handler(req, res) {
  const t = verifyToken(req.query?.t, process.env.JWT_SECRET);
  if (!t || t.typ !== 'email' || !t.email || !t.r) {
    return res
      .status(400)
      .send('This sign-in link has expired or is not valid. Please ask for a new one in the app.');
  }
  try {
    const sql = await db();
    const rows = await sql`
      insert into users (email) values (${t.email})
      on conflict (email) do update set last_login = now()
      returning id, email, name`;
    return finishLogin(res, t.r, rows[0]);
  } catch (e) {
    console.error('Email verify failed', e);
    return failLogin(res, t.r, 'Sign-in failed. Please try again.');
  }
}
