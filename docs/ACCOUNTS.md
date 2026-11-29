# Turn on sign-in, cloud backup, photo recognition and the AI coach

**Stack:** your own backend on Vercel (`backend/`) + Neon Postgres + Google sign-in + email sign-in links through Resend. It's the same kind of setup as HackFest Hub.

The app needs only **one value**: your backend address in `lib/config.dart`. Every secret stays in Vercel. This takes about 30 minutes, and you only do it once.

## 1. Neon database

1. Create a project at https://console.neon.tech.
2. Open **SQL Editor**, paste `backend/schema.sql`, and click **Run**.
3. Under **Connection details**, copy the connection string (`postgresql://…?sslmode=require`). This is your `DATABASE_URL`.

## 2. Deploy the backend to Vercel

```bash
cd backend
npx vercel          # first time: accept the defaults
npx vercel --prod
```

Note your address, e.g. `https://weighwell-backend.vercel.app`.

## 3. Google sign-in

1. In https://console.cloud.google.com, create a project or reuse one.
2. Go to **APIs & Services → OAuth consent screen**. Set it up as **External**, with the app name WeighWell and your support email.
3. Go to **Credentials → Create credentials → OAuth client ID → Web application**:
   - **Authorised redirect URI**: `https://weighwell-backend.vercel.app/api/auth/google/callback`
   - Copy the **Client ID** and **Client secret**.

## 4. Email sign-in links (optional but recommended)

1. At https://resend.com, verify your sending domain (or reuse HackFest Hub's) and create an API key.
2. The "from" address looks like `WeighWell <signin@yourdomain.com>`.

## 5. Vercel environment variables

Go to the project → **Settings → Environment Variables**, add these, then **Redeploy**:

| Name | Value |
|---|---|
| `DATABASE_URL` | Neon connection string |
| `JWT_SECRET` | a long random string (run `openssl rand -hex 32`) |
| `PUBLIC_BASE_URL` | `https://weighwell-backend.vercel.app` |
| `GOOGLE_CLIENT_ID` | from step 3 |
| `GOOGLE_CLIENT_SECRET` | from step 3 |
| `RESEND_API_KEY` | from step 4 |
| `EMAIL_FROM` | `WeighWell <signin@yourdomain.com>` |
| `ALLOWED_WEB_ORIGINS` | your web app address(es), comma separated, e.g. `https://weighwell.vercel.app` |
| `ANTHROPIC_API_KEY` | for photo recognition and the AI coach |

How these fit together:
- Once `JWT_SECRET` is set, photo recognition and the AI coach only work for signed-in users, so strangers can't run up your bill.
- The phone app's return address (`com.aiqeacademy.weighwell://login-callback/`) is always allowed.
- `localhost` is allowed for testing. Set `ALLOW_LOCALHOST=false` to turn that off.

To check it worked, open `https://weighwell-backend.vercel.app/api/auth/config`. It should show `{"accounts":true,"google":true,"email":true}`.

## 6. Point the app at it

In `lib/config.dart`:

```dart
static const String _apiBase = 'https://weighwell-backend.vercel.app/api';
```

```bash
git add lib/config.dart
git commit -m "Connect app to backend"
git push
```

Codemagic builds automatically. On first launch you'll see **Continue with Google** and **Continue with email**.

## How sign-in works

1. The app opens `/api/auth/google/start` in the browser, and Google asks the user to choose an account.
2. Google returns to `/api/auth/google/callback`. The backend saves or updates the user in Neon and creates a session that lasts 60 days.
3. The browser hands the session back to the app (`com.aiqeacademy.weighwell://login-callback/#token=…` on phones, or your web address on the web).
4. The app stores the session securely (Keychain on iPhone, Keystore on Android) and sends it with every request.

Email links work the same way, through `/api/auth/email/start` and then `/api/auth/email/verify`. A link stays valid for 15 minutes.

## What happens to data

- Everything you log is saved on the device straight away and uploaded within a couple of seconds, into the `records` table. Offline changes upload when you're back online.
- Signing in on the website or another phone brings all your data there. Anything logged before signing in on a device is added to the account.
- **Sign out** wipes the device, but the data stays in the account.
- **Delete my account** permanently removes the user and all their data (Apple and Google require this option).
- The API only ever reads or writes the signed-in user's own rows.

## Before publishing to the App Store

Apple requires **Sign in with Apple** in any app that offers Google sign-in (App Review guideline 4.8). It's not needed for TestFlight testing. Ask Claude to add it when you're ready. It follows the same pattern as Google, through the backend.
