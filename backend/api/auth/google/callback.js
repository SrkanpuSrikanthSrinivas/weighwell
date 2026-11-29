// Step 2 of "Continue with Google": Google sends the user back here.
import { baseUrl, failLogin, finishLogin } from '../../_auth.js';
import { db } from '../../_db.js';
import { verifyToken } from '../../_jwt.js';

export default async function handler(req, res) {
  const state = verifyToken(req.query?.state, process.env.JWT_SECRET);
  if (!state || state.typ !== 'oauth' || !state.r) {
    return res.status(400).send('Sign-in expired. Please go back to the app and try again.');
  }
  const redirect = state.r;
  if (req.query?.error) return failLogin(res, redirect, 'Google sign-in was cancelled.');
  const code = req.query?.code;
  if (!code) return failLogin(res, redirect, 'Google did not return a sign-in code.');

  try {
    // Swap the one-time code for tokens.
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: `${baseUrl(req)}/api/auth/google/callback`,
        grant_type: 'authorization_code',
      }),
    });
    if (!tokenRes.ok) {
      console.error('Google token error', tokenRes.status, (await tokenRes.text()).slice(0, 300));
      return failLogin(res, redirect, 'Google sign-in failed. Please try again.');
    }
    const tokens = await tokenRes.json();

    // Ask Google who this is.
    const infoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    if (!infoRes.ok) return failLogin(res, redirect, 'Could not read your Google profile.');
    const info = await infoRes.json();
    if (!info.email || info.email_verified === false) {
      return failLogin(res, redirect, 'Your Google email is not verified.');
    }

    const sql = await db();
    const email = String(info.email).toLowerCase();
    const rows = await sql`
      insert into users (email, google_sub, name)
      values (${email}, ${info.sub}, ${info.name || null})
      on conflict (email) do update
        set google_sub = coalesce(users.google_sub, excluded.google_sub),
            name = coalesce(excluded.name, users.name),
            last_login = now()
      returning id, email, name`;
    return finishLogin(res, redirect, rows[0]);
  } catch (e) {
    console.error('Google callback failed', e);
    return failLogin(res, redirect, 'Sign-in failed. Please try again.');
  }
}
