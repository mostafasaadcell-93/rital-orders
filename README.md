# Rital Orders

Order tracking app for **Rital Furniture** (Aramoun, Damour) and **Zaatar Beirut**.
One app, two roles:

| | Owner 👑 | Worker 🔧 |
|---|---|---|
| Logs in with | email + password | username + 6-digit PIN (made by the owner) |
| Sees | one branch at a time (Rital Aramoun / Rital Damour / Zaatar Beirut) | all 3 branches together, each order tagged with its branch |
| Does | creates orders (client, items, photos, custom size/color, prices), watches status live, makes the client PDF, fixes mistakes | takes an order (locks it), marks **Received**, then **Delivered** |
| Prices, client phone/address | yes | **never**, blocked in the database, not just hidden |

## Order life cycle

| Status | Means | Who moves it |
|---|---|---|
| 🟡 Pending | waiting for the factory | created by the owner; a worker **takes** it (locked to him) |
| 🔵 In Stock | the factory delivered it to the stock | the worker who took it taps **Received from factory** |
| 🟢 Delivered | packaged and on the truck to the client | the same worker taps **Packaged & on the truck** |

Two workers tapping **Take** at the same moment: exactly one gets it, the other sees
"Already taken by *name*". Tested with 20 simultaneous taps (`supabase/tests`).

The owner can override any of this (urgent changes): set any status, free an order from a worker, edit or delete it.

## In-app notifications (no push needed)

* A live banner slides down when something happens: the owner hears when a worker takes, receives or delivers an order;
  workers hear about new orders and when the owner changes or frees an order that was theirs.
* Owner: 🔔 **Activity** page (all branches) with an unread count.

## Owners (up to 3)

* An owner makes an **invite code** in *My account* and gives it to the other owners.
* They tap **New owner? Create an account** on the owner login. Wrong code or 3 owners already → refused.
* Needs the `owner-signup` Edge Function deployed with **Verify JWT off** (the caller isn't logged in yet).

## Payments

* Deposit is set on the order; later payments are recorded with **Record payment** / **Paid in full** (owner only).
* Orders list shows **💰 Owes $X** / **✓ Paid**, and the **💰 Owed** filter totals what's still owed in the branch.
* The client PDF shows later payments and the real balance.

## Offline

* Owner: **Save** writes the order to the phone instantly (photos too). It uploads by itself when the internet is back.
  Half-typed orders are autosaved too, so an app crash or dead battery loses nothing.
* Taking an order and changing status need internet (that's what makes the lock fair).

## Stack

Expo SDK 58 + Expo Router + TypeScript · Supabase (Postgres, Auth, Realtime, Storage, Edge Function) ·
`expo-print` + `expo-sharing` for the PDF.

```
src/app/            screens (welcome, login, (owner)/..., (worker)/...)
src/components/     UI pieces, OrderForm
src/lib/            supabase client, auth, api, offline outbox, photos, pdf
supabase/migrations/0001_init.sql        tables, security rules, lock functions
supabase/functions/manage-workers/       owner creates/disables workers
supabase/setup_owner.sql                 makes the owner account an owner
supabase/tests/                          local tests of the rules
```

## Setup (one time)

| # | Step | Where |
|---|---|---|
| 1 | Create a free project | supabase.com → New project |
| 2 | Run `supabase/migrations/0001_init.sql`, then `0003_payments_and_activity.sql` and `0004_owner_signup.sql` (0002 is already inside 0001 for new projects) | Dashboard → SQL Editor |
| 3 | Create the owner login (email + password, tick *Auto Confirm*) | Dashboard → Authentication → Users → Add user |
| 4 | Edit + run `supabase/setup_owner.sql` (owner email + name) | SQL Editor |
| 5 | Deploy the worker function: `npx supabase login`, `npx supabase link --project-ref <ref>`, `npx supabase functions deploy manage-workers` | your PC terminal |
| 6 | Copy `.env.example` to `.env`, paste URL + publishable key | Dashboard → Project Settings → API Keys |
| 7 | `npm install`, then `npx expo start`, scan the QR with the iPhone camera (Expo Go app) | your PC |

Branch phone numbers (shown to workers so they know who to call) live in the `branches` table: edit them in Dashboard → Table Editor.

## Checks

```bash
npx tsc --noEmit      # types
npx eslint .          # lint
```

Database rules test (needs a local Postgres):
`psql -f supabase/tests/stub_supabase.sql && psql -f supabase/migrations/0001_init.sql && psql -f supabase/tests/test_rules.sql`

## Next

* Desktop for the office PC (web build as an installable app)
* App Store / Google Play builds with EAS (`npx eas-cli@latest build`), no Mac needed
* Push notifications (owner: "Ali took RA-0007"; workers: "new order")
