// Tells the app which sign-in options this server has switched on.
import { accountsEnabled, cors } from '../_auth.js';

export default function handler(req, res) {
  cors(res, 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  res.setHeader('Cache-Control', 'no-store');
  const on = accountsEnabled();
  return res.status(200).json({
    accounts: on,
    google: on && Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    email: on && Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM),
  });
}
