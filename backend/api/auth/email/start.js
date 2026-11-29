// "Continue with email": send a one-tap sign-in link (via Resend).
// POST /api/auth/email/start  { email, redirect }
import { accountsEnabled, allowedRedirect, baseUrl, cors } from '../../_auth.js';
import { signToken } from '../../_jwt.js';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export default async function handler(req, res) {
  cors(res, 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
  if (!accountsEnabled() || !process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
    return res.status(503).json({ error: 'Email sign-in is not set up yet' });
  }
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const email = String(body.email || '').trim().toLowerCase();
  const redirect = allowedRedirect(body.redirect);
  if (!EMAIL_RE.test(email) || email.length > 200) return res.status(400).json({ error: 'Enter a valid email' });
  if (!redirect) return res.status(400).json({ error: 'This sign-in address is not allowed' });

  const t = signToken({ typ: 'email', email, r: redirect }, process.env.JWT_SECRET, 15 * 60);
  const link = `${baseUrl(req)}/api/auth/email/verify?t=${encodeURIComponent(t)}`;

  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM,
        to: [email],
        subject: 'Your WeighWell sign-in link',
        text: `Tap this link to sign in to WeighWell:\n\n${link}\n\nThe link works for 15 minutes. If you did not ask for it, you can ignore this email.`,
        html: `<div style="font-family:Arial,sans-serif;font-size:16px;color:#1C2B24">
          <p>Tap the button to sign in to <b>WeighWell</b>.</p>
          <p><a href="${link}" style="display:inline-block;background:#1F7A4D;color:#fff;padding:14px 22px;border-radius:24px;text-decoration:none;font-weight:bold">Sign in</a></p>
          <p style="color:#5B6B63;font-size:14px">The link works for 15 minutes. If you did not ask for it, you can ignore this email.</p></div>`,
      }),
    });
    if (!r.ok) {
      console.error('Resend error', r.status, (await r.text()).slice(0, 300));
      return res.status(502).json({ error: 'Could not send the email' });
    }
    return res.status(200).json({ sent: true });
  } catch (e) {
    console.error(e);
    return res.status(502).json({ error: 'Could not send the email' });
  }
}
