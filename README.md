# CashPlay — Version 1

CashPlay is a responsive rewards-platform starter with account registration, virtual points, daily check-ins, offers, leaderboards, a separate cash-rewards wallet, withdrawal requests and administrator review.

## Important reward rules

- Virtual points are not money and cannot be withdrawn.
- Real cash rewards are credited only after an administrator verifies an eligible offer submission.
- Only create cash offers when the reward budget is genuinely funded and the offer terms are clear.
- Withdrawal requests are reviewed by an administrator. The administrator must send the Mobile Money payment manually, then select **Mark paid**. Approval alone is not payment.
- Do not advertise guaranteed earnings. Reward availability depends on real sponsored offers and their terms.

## 1. Create and configure Supabase

1. Create a Supabase project.
2. Open **SQL Editor** and run the complete contents of `database/schema.sql` once.
3. In **Project Settings → API**, copy the Project URL and the public anon key.
4. Open `public/config.js` and replace `YOUR_PROJECT` and `YOUR_SUPABASE_ANON_KEY` with those public values.
5. In **Authentication → URL Configuration**, add your deployed website URL to Site URL and Redirect URLs.
6. Enable Email authentication. If email confirmation is enabled, users must confirm their email before signing in.

Never put the Supabase `service_role` key in `public/config.js`, HTML, JavaScript served to browsers, GitHub or screenshots.

## 2. Make your first administrator

1. Register a normal CashPlay account using the email you want as the administrator.
2. Confirm the email and sign in once so the profile trigger creates the profile.
3. In Supabase SQL Editor, run this query after replacing the email:

```sql
update public.profiles p
set is_admin = true
from auth.users u
where p.id = u.id
  and lower(u.email) = lower('YOUR_ADMIN_EMAIL');
```

Only do this for an account you control. Admin privileges are checked on the server.

## 3. Run locally

Install Node.js 20 or later, then:

```bash
npm install
cp .env.example .env
```

Edit `.env` and set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from your Supabase project. Keep `.env` private. Then run:

```bash
npm start
```

Open `http://localhost:3000`.

## 4. Deploy to Render

1. Push the complete project to your GitHub repository.
2. Create a Render **Web Service** connected to the repository.
3. Build command: `npm install`
4. Start command: `npm start`
5. Add environment variables `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in Render. Optionally set `ALLOWED_ORIGINS` to your exact website origin.
6. Deploy, then visit `/api/health`. It should return `success: true` and `configured: true`.
7. Update Supabase Auth Site URL and Redirect URLs to your Render domain.

## 5. Main pages

- `/index.html` — public home
- `/register.html` and `/login.html` — account access
- `/dashboard.html` — points and wallet summary
- `/offers.html` — available offers and submissions
- `/leaderboard.html` — points ranking
- `/wallet.html` — wallet balance and transaction history; `/transactions.html` — transaction history
- `/withdraw.html` — Mobile Money withdrawal request
- `/admin.html` — administrator tools
- `/account.html` — profile and account deletion
- `/privacy.html`, `/terms.html`, `/delete-account.html` — legal information

## 6. Before public launch

- Replace the contact placeholders in the privacy and terms pages with real business contact information and have the policies reviewed for the laws and markets where you operate.
- Add real sponsored offers and ensure cash reward funds are available before publishing them.
- Test registration, email confirmation, daily check-in, offer submission, admin approval, withdrawal rejection/refund and manual payment marking using test accounts.
- Set a real support process and publish clear offer eligibility, privacy, fees, withdrawal minimums and processing times.
- Add rate limiting, monitoring, backups and a formal fraud/abuse review before scaling.
- A third-party survey provider, game provider or Mobile Money API is not included. Those integrations require a genuine provider account, API documentation, credentials and provider approval.

## Security notes

The browser uses only the Supabase anon key. The backend uses the service-role key and verifies each user's Supabase access token before serving private endpoints. Wallet changes and reward approvals are performed by server-only database functions. Never expose the service-role key. This is a first-version foundation, not a security audit; arrange an independent review before handling significant funds.
