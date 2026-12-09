# Rital Orders

Order tracking app for **Rital Furniture** (Aramoun, Damour) and **Zaatar Beirut**.
One app, two roles:

| | Owner 👑 | Employee 🧾 | Worker 🔧 |
|---|---|---|---|
| Logs in with | email + password | username + 6-digit PIN | username + 6-digit PIN |
| Branches | all 3 (switches) | **only his branch** (set by the owner) | all 3 together |
| Orders | create, edit, PDF, payments | same, in his branch | switch each product ON → delivered |
| Prices, client phone, payments | yes | yes, his branch only | **never** |
| Change status / free from worker | yes | yes, his branch | — |
| Delete orders, manage team | yes | no | no |

## Order life cycle

Every product has a **source factory** (required when creating the order). The worker sees it (read only).

| Status | Means | Who moves it |
|---|---|---|
| 🟡 Pending | waiting for the factories | created by the owner/employee |
| 🔵 In Stock | **every** product arrived | the worker switches each product **ON** as it arrives; when all are ON the order becomes In Stock by itself (switching one OFF puts it back) |
| 🟢 Delivered | packaged and on the truck to the client | the worker taps **Packaged & on the truck** |

* No "take" step (there is one worker).
* ⚠️ The worker can **report a problem** on any product (e.g. "wrong color"); the owner gets it live and marks it fixed.
* Adding a product to an In Stock order puts it back to Pending until that product arrives.

The owner can override any of this (urgent changes): set any status (In Stock / Delivered also switch every product ON), edit or delete it.

## Languages

* **Arabic by default** (right-to-left), **EN | ع** button on the welcome page, login, branch picker, orders list and the worker's list.
* All app texts live in `src/lib/i18n-ar.ts` (English → Arabic). To change a word, edit the Arabic there.
* Client and factory PDFs stay in English (factory names also show in Arabic).
* Android: the layout direction fully settles the next time the app is opened (Expo Go resets it; the APK keeps it).

## In-app notifications (no push needed)

* A live banner slides down when something happens: the owner hears every product the worker switches ON (with "2/4 received"),
  every problem report, and when an order is all in stock / delivered; the worker hears about new orders, edits and fixed problems.
* Owner: 🔔 **Activity** page (all branches) with an unread count.

## Factories

* Order page → **🏭 PDF factory**: choose products (already-sent ones show "Sent to …"), choose a factory → PDF with **no prices, no client contact**.
* **🏭 Factories** tab: each factory's history of PDFs, with re-print. The owner adds / renames / removes factories. Workers never see this.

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
| 2 | Run `supabase/migrations/0001_init.sql`, then `0003_payments_and_activity.sql` and `0005_employees.sql`, `0006_factories.sql`, `0007_factory_list.sql`, `0008_item_tracking.sql` (0002 is already inside 0001 for new projects) | Dashboard → SQL Editor |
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
* Push notifications (owner: "RA-0007: sofa arrived"; workers: "new order")
