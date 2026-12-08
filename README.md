# Tube-Well Hisaab 💧

An offline-first Android app (PWA) to record tube-well running time per customer, calculate bills at a per-hour price, and track payments.

## What it does

- **Customers**: name (required) and phone (optional).
- **START / STOP**: one big button per customer. Only one customer can run at a time.
  The app saves the *start time*, so the timer keeps going correctly even if the app is closed, the phone restarts or the battery dies.
- **Billing**: exact minutes. `amount = minutes ÷ 60 × price per hour`, rounded to the nearest rupee.
  Example at Rs 500/hr: 1 hr 5 min = Rs 542, 1 hr 10 min = Rs 583.
  Each session keeps the price that applied when it started, so changing the price never changes old bills.
- **Payments**: on each customer's 💰 Payments tab. Balance due = total bill − total paid (shows "still owed", "all clear" or "advance").
- **History**: 📋 tab with a monthly statement (previous balance → this month's bill → paid → closing balance).
- **Admin (PIN-protected)**: price per hour + price history, totals, reports (today / this month / last month / all time),
  hours and revenue grouped by price, list of who owes money, fixing times or payments, adding time by hand, deleting.
- **Settings**: English / اردو, currency symbol, WhatsApp country code, change PIN, Excel (CSV) export,
  full backup/restore file, test mode (separate practice data), cloud backup sign-in.
- **Few taps, no "Are you sure?" pop-ups**: every action happens at once and shows an **Undo** button for a few seconds instead.
  - Start: 1 tap (Start on the customer's row). Stop: 1 tap (big Stop on the top card or the row).
  - Payment: 3 taps (Payment → "Full Rs …" → Save) on the customer's card, whenever the customer pays.
  - After Stop, a popup shows the time the water ran and the bill, e.g. "Ahmed Ali · 1 hr 5 min · Rs 542" (OK or Undo).
  - Hand the tube-well to the next customer: 2 taps (Start on them → Switch).
  - New customer and start right away: 2 taps + typing the name ("Save & Start").
- **Search**: the search box stays pinned at the top of the customer list while scrolling. Type any part of a name
  (English or Urdu, any word, e.g. "ali" finds "Ahmed Ali") or 3+ digits of a phone number. Names starting with the
  typed text come first. Tap ✕ to clear. If nobody matches, one tap adds the typed name as a new customer.
- **WhatsApp**: send the customer their bill with one tap.

## Offline and cloud

- All data is saved on the phone first (IndexedDB). The app never waits for the internet.
- The whole app is cached by a service worker, so it opens with no internet after the first visit.
- Cloud backup (optional, Supabase) runs in the background: on every change, when the internet returns, when the app is opened, and every minute.
  If the cloud is not set up, the app works fully anyway.

## Backup file and weekly reminder

- Settings → **Back up to WhatsApp / Drive** opens the phone's share menu with a backup file, so the copy leaves the phone
  (on a computer it downloads instead). Settings → **Restore from backup** loads it back on any phone (.json or .txt).
- If no backup was made for 7 days, the home screen shows a reminder card: **Back up now** (one tap → share menu)
  or **Later** (asks again tomorrow). The reminder starts 7 days after the app is first opened, and is hidden in practice mode.

## Run it on your computer

```powershell
npm install
npm run dev        # development, http://localhost:5173
npm run build      # production build into dist/
npm run preview    # serve the production build, http://localhost:4173
npm test           # billing and START/STOP rule tests
```

You can test everything in Chrome on your laptop. Turn on **Test mode** in Admin → Settings to practise without touching real records.

## Put it on the Android phone

A PWA has to be served over **HTTPS** to be installable.

1. Live at **https://tube-well-hisaab.vercel.app** (Vercel project `tube-well-hisaab`, settings in `vercel.json`).
   To publish a new version: run `vercel deploy --prod` in this folder. Installed phones pick it up automatically the next time the app is opened online.
2. Open the site in **Chrome on the Android phone**.
3. Tap the orange **Install app on phone** button on the home screen (or Chrome menu ⋮ → *Install app*).
4. Open it once while online so it is cached. After that it works offline.

## Cloud backup (set up)

The live app uses a Supabase database added through Vercel (resource `tube-well-db`, Mumbai region). Vercel stores the keys
as project environment variables; only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are built into the app.
Tables and security rules come from `supabase/schema.sql` (already applied). Supabase → Authentication → URL Configuration →
Site URL must be `https://tube-well-hisaab.vercel.app` so the confirmation email link opens the app.

On the phone: Settings → Cloud backup → Create account (email + password), tap the link in the confirmation email, done.
On a new phone: install the app, Settings → Cloud backup → Sign in with the same email and password.

## Set up cloud backup yourself (alternative, without Vercel)

1. Create a free project at supabase.com.
2. In Supabase → **SQL Editor**, paste and run `supabase/schema.sql`.
3. Either:
   - put the keys in a `.env` file before building (see `.env.example`), or
   - enter the **Project URL** and **anon public key** in the app: Admin → Settings → Cloud backup.
4. In the app: Admin → Settings → Cloud backup → **Create account** (first time) or **Sign in**.
   Optionally turn off "Confirm email" in Supabase → Authentication → Providers → Email, so sign-up works immediately.
5. On a new phone, sign in with the same account and all records come back.

## Project layout

```
src/
  lib/
    billing.ts     pure billing / balance / monthly statement maths
    db.ts          Dexie (IndexedDB) database
    actions.ts     all writes: customers, START/STOP, payments, price
    sync.ts        cloud sync (outbox + pull, latest change wins)
    backup.ts      CSV export, JSON backup/restore
    i18n.ts        English + Urdu text
    router.ts      screens as browser history (Android back button works)
    device.ts      vibration, keep-screen-on, install prompt
  components/      big buttons, dialogs, PIN pad, running banner
  screens/         Home, Customer (timer/payments/history), Admin, Reports, Settings
supabase/schema.sql
scripts/make-icons.mjs
```
