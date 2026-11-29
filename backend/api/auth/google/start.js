// Step 1 of "Continue with Google": send the browser to Google.
// GET /api/auth/google/start?redirect=<app address>
import crypto from 'node:crypto';
import { accountsEnabled, allowedRedirect, baseUrl, failLogin, redirectTo } from '../../_auth.js';
import { signToken } from '../../_jwt.js';

export default function handler(req, res) {
  const redirect = allowedRedirect(req.query?.redirect);
  if (!redirect) return res.status(400).send('This sign-in address is not allowed.');
  if (!accountsEnabled() || !process.env.GOOGLE_CLIENT_ID) {
    return failLogin(res, redirect, 'Google sign-in is not set up yet.');
  }
  // The state carries where to return, signed so nobody can change it.
  const state = signToken({ typ: 'oauth', r: redirect, n: crypto.randomBytes(8).toString('hex') }, process.env.JWT_SECRET, 600);
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: `${baseUrl(req)}/api/auth/google/callback`,
    response_type: 'code',
    scope: 'openid email profile',
    prompt: 'select_account',
    state,
  });
  return redirectTo(res, `https://accounts.google.com/o/oauth2/v2/auth?${params}`);
}
