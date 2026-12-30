# acheva-partner-WEB-UI — the partner console

Angular 20 · standalone · zoneless · signals · OnPush · Angular Material 20 ·
Tailwind 4 · npm (never pnpm)

```
npm start                 # dev server → http://localhost:4500 (writes the payload key first)
npm run build             # production build; prebuild writes the key and checks the CSP
npm run serve:dist -- --port 4501 --api http://localhost:3000   # the build, with vercel.json's headers
npm run typecheck
```

API base URL: `src/environments/environment.ts` → `http://localhost:3000`;
production in `environment.production.ts`, which **must match the API origin
in `vercel.json`'s Content-Security-Policy** (`check-csp.mjs` refuses a
build otherwise).

## What it is (the user, 2026-12-21)

White-label, Level 1: resellers ("partners") sell Acheva to universities as
their own. This console is where a **partner's team** runs their side:

| Page | What it does |
|---|---|
| `/dashboard` | The partner's standing ("Getting ready" while Acheva sets it up), universities, team, recent activity |
| `/branding` | Name, colours, logos and icon, support email, terms and privacy links, with a live preview |
| `/universities`, `/universities/:id` | Each university and its feature switches, inside what Acheva allows |
| `/billing` | **Billing** (2026-12-22/23): what a student pays, the partner's charge per student and Acheva's (date-range periods), the partner's Paystack, who was counted, every change to the charges, and (2026-12-24) where dues and school fees go. See "Billing and Payments" below |
| `/payments` | **Payments**: what was paid into the partner's Paystack, one kind at a time (Service charge, Departmental dues, School fees; `?kind=`), with Paystack's reference, the shares, filters (a date range, university, session, status) and Download CSV |
| `/invoices`, `/invoices/:id` | **Invoices** (2026-12-23): Acheva's monthly invoice to the partner for Acheva's charge on the students counted, and each invoice's page (Pay online, bank transfer, Tell Acheva you paid, the PDF and CSV). See "Invoices" below |
| `/team` | Members and invites (owners invite, withdraw and switch people off) |
| `/activity` | The partner's audit trail, including anything Acheva did for them. Its lines name the partner in the third person ("Acheva gave Brightpath …"), never "you": Acheva's admin page shows the same lines (`audit-wording.ts` in the API) |
| `/account` | The member's details, password and Devices |
| `/login`, `/register` | Sign-in (with the new-device code) and joining from an invite |
| `/forgot-password`, `/reset-password` | A reset link by email, and choosing a new password from it (2026-12-22) |

The user asked for **another repo** "because the features there can grow
geometrically", which supersedes the design doc's "same admin app" (§5 of
`acheva-nestjs/docs/technical-design/white-label.md`). Acheva's side
(creating partners, their ceiling, domains, universities, pausing them) is
the admin console's **Partners** page (`acheva-admin-WEB-UI`,
`features/partners/`), on the API's `/partners/admin…` routes.

**The rules every page follows**: the root `CLAUDE.md` (brand blue only,
`fw-500` at most, every button bordered with 14 px / 400 labels, every
dropdown a `mat-select`, every money box `appMoneyInput`). A partner's OWN
colours appear only inside `app-brand-preview`.

## The API it talks to

`acheva-nestjs/src/partners/`. Accounts are `AccountType.PARTNER` in the
`partnerusers` collection; sign-in is `/auth/partners/login|register|invite|
refresh-token|me`, logout the shared `/auth/logout`.

- **`/partners/me…` never takes a partner id.** The partner is the caller's,
  read from the database on every request (`AuthGuard.applyLivePartner`), so
  there is no id in any path to swap. A university, member or invite that is
  not the caller's partner's answers 404.
- **Owners write, members read.** The owner flag is re-read per request;
  what the browser stores only decides what the pages offer.
- **A paused partner (`SUSPENDED`) is out at once**: an open session gets
  401 `PARTNER_SUSPENDED` on its next request, sign-in 403. Both carry
  Acheva's reason as the admin typed it ("…Acheva's reason: Invoice 7 is
  overdue. Write to Acheva for help."); the console signs out and shows it.
- Brand images are served publicly from `/branding/assets/:slug/:asset`
  (exempt from payload encryption), so the apps and emails can show them
  before anyone signs in.

## Security — build as if someone is always trying

The user, 2026-12-21: "build with the fact that people are and will always
be trying to hack us." Each item below is checked by the harness.

- **The token goes to the API and nowhere else.** `isApiUrl` (`core/api-url.ts`)
  is a prefix match on the API's origin followed by `/`, so a look-alike
  host never qualifies. `auth.interceptor` adds the token only there;
  `payload.interceptor` seals only there.
- **Bodies are sealed** (AES-256-GCM, `X-Acheva-Payload: v1`) like every
  app. The key comes from `ACHEVA_PAYLOAD_KEY` (`.env` locally, Vercel's
  environment when deployed); `scripts/payload-key.mjs` writes the
  git-ignored `src/environments/payload-key.ts` before start, build and
  test. A Vercel build without it fails on purpose. **It ships to the
  browser**: tamper-resistance and log hygiene, not secrecy beyond TLS.
- **An invite's token is in the URL fragment** (`#token=…&email=…`), which no
  server receives. `/register` reads it, clears it from the address at once,
  keeps it in memory only, and looks the invite up with a POST.
- **A password reset works the same way.** `/forgot-password` repeats the
  API's one answer whether or not the address has an account, so the page
  never confirms who does. The emailed link carries its token in the
  fragment; `/reset-password` clears it from the address, keeps it in
  memory, checks the link first (`POST
  /auth/partners/reset-password/check`: used, expired or replaced by a
  newer one each read differently) and holds the new password to the
  console's rules. The link works for 30 minutes, once, and only the
  newest; 3 an hour. A reset ends every session of the account, so the
  page sends them to sign in afresh.
- **The session**:
  - 30 minutes without a click or a key signs the console out
    (`IDLE_LIMIT_MS`, shared by every tab through `acheva-partner-active-at`).
  - Signing out clears this browser first, then tells the API, and every
    other tab follows (the storage event). The device key is kept
    (`clearStorageKeepingDevice`), so a remembered browser stays known.
  - A 401 renews once (one renewal at a time); a refused renewal signs out.
    Auth steps pass straight through (`NO_RETRY`), so a refused refresh
    never waits on itself.
  - A 403 on `/partners/me…` re-reads the account: the owner flag or the
    status may have changed under the page.
  - Tokens live in `localStorage`. That is a known trade: the CSP and
    Trusted Types below are what keep script out of the page.
- **The new-device code**, as in every app (`core/security/device-sign-in.ts`):
  a browser the account has not seen gets an emailed code; Devices on
  `/account` lists and removes browsers, and Remove signs one out on its
  next request.
- **What may be typed**: `core/security/input-policy.ts` is copy six of the
  API's rule (the API, staff, student, management, admin, partner: **change
  one, change all six**). `installInputGuard()` drops refused characters as
  they are typed. Brand colours are exactly `#RRGGBB` (`core/brand-colours.ts`,
  a hand-kept copy of the API's), because they are written into every
  app's CSS. Links are `https://` only.
- **Ids are checked before they go in a path** (a 24-hex ObjectId), so a
  crafted route never reaches the API as a path segment.
- **Uploads**: PNG, JPEG or WebP, 2 MB, the icon square, checked here for a
  quick answer and again by the API, which reads the bytes.
- **Two owners editing the brand at once**: each save carries the version it
  was made from; a stale one is refused (409) and the page offers Reload.
- **Headers** (`vercel.json`, every response):
  - `Content-Security-Policy`: `default-src 'none'`, `script-src 'self'`
    alone (no inline script, no eval), `connect-src` and `img-src` naming
    the API, `frame-ancestors 'none'`, `form-action 'none'`,
    `object-src 'none'`, `base-uri 'self'`, and **Trusted Types**
    (`require-trusted-types-for 'script'`, policies `angular`,
    `angular#bundler`, `angular#components`);
  - HSTS, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`,
    COOP and CORP same-origin, a Permissions-Policy that turns everything off;
  - `Cache-Control: no-store` on pages; long-lived on hashed assets.
  `scripts/check-csp.mjs` (prebuild) fails the build if any of these is
  weakened or the API origin is missing.
- **Nothing outside the console and the API is ever contacted.** Fonts are
  self-hosted (`@fontsource-variable/rubik`); there is no analytics, CDN
  or third-party script. `robots.txt` and `noindex` keep it out of search.

## Live updates (the user, 2026-12-29)

Whatever is created, changed or deleted shows at once on the page that is
open, with no reload.

- `core/live-data.ts` + `core/interceptors/live.interceptor.ts`: every save
  that goes through is announced, and each open page reads its own data
  again. Coming back to the tab does the same, at most every 10 seconds.
- Someone else's change arrives as `data:changed` on `core/services/live-stream.ts`.
  It carries nothing; the open page reads again, after a short random wait.
- A refresh that fails is tried again. If a save made here would stay unseen,
  one message says it was saved and the page needs a reload.
- When the stream is refused with a 401, an ordinary request renews the
  session (or signs out) and the stream connects again.
- **A new page calls `keepFresh(() => this.load(true))` in its constructor.**
  Its quiet load shows no skeleton and no error message, and leaves what is
  on screen when it fails. The newest request wins: cancel the one before.
- **Don't call `load()` after a save.** The announcement does it, and only
  after the server said yes: nothing is guessed on screen.
- **What is being typed is never written over.** The brand form and a
  university's switches are left alone while they differ from what is saved.
- A write that changes nothing a page shows (signing in, a renewed session)
  belongs in the interceptor's skip list. A dry run is skipped already.
- Nothing is stored, so sign-out has nothing to clear.
- It is a hand-kept copy per portal. **Change one, change all.**

## Testing

The browser harness lives in the staff repo with the others:

```
cd ../Acheva-WEB-UI
PC_API=http://localhost:3100 PC_API_LOG=<that API's log> \
PC_APP=http://localhost:4500 npm run test:partner-console-ui
```

- 148 checks (151 with the production-policy pass below). It refuses
  `:3000` and any database without "e2e" or "test" in its name. The API needs `EMAIL_DELIVERY=log` (invite links and codes
  are read from its log), `STORAGE_DRIVER=local` and `DEVICE_CHECK=off`.
- It lends the newest university of the test database to a partner it
  creates, and gives it back with its features as they were.
- It covers: bad invites; joining (token cleared, never stored); branding
  (markup dropped, a poor colour refused, `https` only, uploads served from
  the API, bad files refused, two tabs → 409 and Reload); feature switches
  (named, locked, the cascade dialog, saved in the database); another
  partner's university; the team; a member read-only with a forged owner
  flag put right and the API refusing; switching a member off ending their
  session; activity filters; phones (no sideways scroll, tap targets,
  More, the back arrow); the account page; sign-out across tabs; the idle
  sign-out; pausing the partner; forgot password (the emailed link, the
  new password signing in and the old one refused, a phone, an incomplete
  link); and where every request went (only the console and the API; the
  token only to the API; no referer).
- **The production policy**: `npm run build`, then
  `npm run serve:dist -- --port 4501 --api http://localhost:3000` here,
  and add `PC_CSP_APP=http://localhost:4501` to the harness. Every page is
  then opened under the CSP and Trusted Types (the signed-out forgot and
  reset pages too), and any violation fails the run. `serve-dist.mjs`
  swaps the production API origin for the one given
  (in the scripts and the CSP) and drops `upgrade-insecure-requests`;
  it listens on 127.0.0.1 and serves GET and HEAD only.
- Screenshots go to `Acheva-WEB-UI/screenshots/partner-console/`.

API checks: `npm run test:partners` in `acheva-nestjs`.

## Billing and Payments (white-label §8, 2026-12-22/23)

The partner charges its students per student; Acheva charges per student
too, as agreed with the partner; each student pays both together, as one
"Service charge" that never names Acheva, into the partner's own Paystack.
The rules are in the root `CLAUDE.md` ("White-label partners" →
Payments) and the API's in `acheva-nestjs/CLAUDE.md` ("Partner billing").
In the menu, Billing and Payments come after Universities.

- **`features/billing/`** (`/billing`, `GET /partners/me/billing`):
  - **What a student pays**: today's partner charge + Acheva's charge, and
    the line a student reads;
  - **two `app-charge-card`s**: the partner's charge, which owners change,
    and Acheva's, shown as Acheva set it. Each lists its periods (a
    running one marked, a gap named);
  - **`app-paystack-card`**: connect or replace the secret key. It is sent
    once, over the sealed channel, and never shown again: only a hint.
    The card shows the webhook address to paste into Paystack, the mode
    and whether Acheva's share checks out. When the checkouts are stopped
    it says why (Acheva's words). **Keys on record** (`paystack-keys.ts`,
    2026-12-24) lists every key connected, newest first: its hint, live or
    test, who connected and replaced it and when, its state ("In use",
    "Kept until DD/MM/YYYY", "Refused by Paystack", "Deleted DD/MM/YYYY"),
    whether it was on the same Paystack account as the key before it, and
    what it took ("3 paid, ₦6,090.00 · 1 waiting · 1 not confirmed"), with
    a link to its payments (`/payments?key=…`). Payments from before keys
    were recorded have their own line. The key box says the key it
    replaces is kept for `keptDays` days, and the toast after a
    replacement says the old key stays on record;
  - **`app-counts-card`**: per university and session, students counted,
    paid and unpaid, and what is owed to Acheva; it opens the list of
    names (paid / unpaid);
  - **Changes to the charges**: every change, by whom, when, and why;
  - **`app-payouts-card`** (`payouts-card.ts`, 2026-12-24): **Dues and
    school fees**. Once the partner is live and its Paystack connected,
    its universities' dues and school fees are paid on it, each whole to
    the department's or the university's bank account through a
    subaccount Acheva sets up there. The card says which ("On your
    Paystack" / "Through Acheva’s Paystack", with the reason or Acheva's
    words when stopped), lists each university's payout accounts (holder,
    bank and `…1234`, never a whole number), each one's state ("Set up",
    "Set up at its first payment", "Needs attention") and when it was
    checked, and links to **Dues payments** and **School-fee payments**.
    **No buttons**: only Acheva stops and resumes them (the admin
    console). Refreshed when the key changes.
- **`period-dialog.ts`**: add or change a period with a
  `mat-date-range-input` (or no end), the amount (`appMoneyInput`) and a
  reason. Each draft is checked by the API as you go (`dryRun`), so a
  past start, an overlap or a gap is said before saving. A change made
  from a stale page is refused (409) and the dialog offers **Reload the
  charges**. At most ₦500,000 (the API's `CHARGE_MAX_KOBO`).
- **`features/payments/payments.ts`** (`/payments`): tabs **Service
  charge** (the default), **Departmental dues** and **School fees**
  (2026-12-24), the kind kept in the address (`?kind=DUES`, none for the
  service charge, `replaceUrl`; an unknown kind shows the service
  charge). Each payment carries Paystack's reference so it matches the
  partner's own Paystack dashboard. The dues and school-fees tabs say
  each payment went whole to its account ("You keep none of these
  payments, and neither does Acheva"), list the department, what it was
  toward and what reached the account, and show the split check's note
  (`.py__note`). **Download CSV** fetches `payments/csv` through the API
  with the same filters and kind, under the API's name
  (`dues-payments-YYYY-MM-DD.csv`…).
  **Once more than one key is on record** (2026-12-24) the page shows a
  **Paystack key** filter (a `mat-select`; "Every key", each key, and the
  payments from before keys were recorded), kept in the address
  (`?key=<id>|NONE`; anything else is ignored), and a Paystack key
  column. A pending payment no key can confirm shows its "Not confirmed:
  …" note (`.py__unconfirmed`, `data-testid="payment-unconfirmed"`). The
  CSVs end with "Paystack key" and "Note".
- **Dates are day first.** `core/day-first-date.ts` writes and reads the
  pickers as DD/MM/YYYY whatever the browser's locale (the native adapter
  read "05/06/2026" as the sixth of May on a US laptop).
  `public/styles/components/_datepicker.scss` puts the calendar in brand
  blue, and phone fields are 16 px.
- **Hand-kept copies with the admin console** (`acheva-admin-WEB-UI`,
  `features/partners/billing/`): `core/models/billing.model.ts` (the admin
  copy adds Acheva's settlement account at the end; both carry the key
  types `IPaystackKeyLine`, `IKeyPayments`), the charge card, the period
  dialog, `day-first-date.ts` and `_datepicker.scss`. `paystack-keys.ts`
  is a relative of the admin's (the admin's names the partner in the
  third person). Change one, change both.
- **Tests**: `npm run test:partner-billing-ui` in `Acheva-WEB-UI` (140
  checks; `PB_API`, `PB_APP`, and `PB_CSP_APP` for the production build
  on :4501). It needs a test API on :3100 started with
  `PARTNER_PAYSTACK_API_BASE=http://127.0.0.1:3998`; the harness runs
  that Paystack stand-in itself, so run it alone. Since 2026-12-24 it
  covers the Dues and school fees card (staged accounts, Acheva's stop
  and resume through the admin API, the Activity line) and the Payments
  tabs. It also replaces the key with one on another Paystack account:
  Keys on record, a checkout opened under the old key paid late and
  confirmed through the kept key, the new key's checkout, the key filter
  and column on Payments, the CSV's last two columns, the Activity line,
  and (with `PB_CSP_APP`) the key list and filter under the production
  CSP. It opens the console once first and reloads a page that shows
  the dev server's buffered build error (`warmUp`, `clearStaleOverlay`).

## Invoices (white-label §8, monthly, 2026-12-23)

Once a month ends, Acheva invoices the partner for Acheva's charge on the
students counted at its universities, **paid or not**, less what already
reached Acheva from the students' own payments. The rules are in the root
`CLAUDE.md` ("White-label partners" → Invoices) and the API's in
`acheva-nestjs/CLAUDE.md` ("Partner invoices"). In the menu, Invoices
comes after Payments.

- **`features/invoices/invoices.ts`** (`/invoices`, `GET
  /partners/me/invoices`):
  - tiles: what is to pay, what is overdue, the next day an invoice is
    due, and any credit taken off the next invoice; an overdue banner;
  - tabs **All · To pay · Overdue · Paid · Void**, with counts; each row
    is the invoice's link ("Open INV-0012, November 2026");
  - **who invoices are made out to** (`bill-to-card.ts`): the company
    name, address, RC number, TIN and the addresses invoices are emailed
    to beyond the owners. Owners change them (`bill-to-dialog.ts`, 5
    addresses at most, a duplicate said as typed); a member reads "Only
    an owner can change these." A change Acheva made says "by Acheva".
- **`features/invoices/invoice.ts`** (`/invoices/:id`): from Acheva, made
  out to the partner, the due day, **Pay by bank transfer** (Acheva's
  settlement account, with the invoice number as the reference), what it
  bills (per university and session, and the students who paid since),
  the totals, the payments Acheva recorded, the partner's messages and
  what has happened. Banners say when it is void, overdue, waiting on
  Acheva, or declined (with Acheva's reason). The PDF and CSV are read
  through the API.
- **Tell Acheva you paid** (`notice-dialog.ts`, owners only): the amount
  (`appMoneyInput`, never more than is left), the day it was paid (a
  datepicker, never after today) and the bank reference. One message at a
  time; Acheva confirms or declines it. The API refuses a member (403).
- **Pay online** (2026-12-23/24, owners only; white-label §8, "Paying an
  invoice online"). The page's To pay card shows **Pay online** above the
  bank details ("Or pay by bank transfer"). A member reads "An owner of
  your organisation can pay this online."; when it cannot be paid online
  now, the card says why (`online.reason`).
  - **`pay-dialog.ts`**: the amount (`appMoneyInput`, filled with what
    can be paid now), what goes on the invoice, Paystack's charge and the
    total, worked out with `core/paystack-charge.ts` from the pricing the
    API sends (`online.pricing`; a hand-kept copy of the API's
    `grossUpForPaystack`, like the student portal's). The API's limits in
    its words: ₦100 at least, never more than is left, and never the part
    of the balance that waits on Acheva's answer to a "we paid" message.
    A checkout opened in the last 15 minutes is named, and paying the
    same amount takes the owner back to it.
  - **Leaving for Paystack**: only an `https` address with no user or
    password, and in production only `checkout.paystack.com`
    (`safeCheckoutLink`); anything else is refused in the dialog. The
    form has `[formGroup]`, or `(ngSubmit)` never fires and Pay submits
    the page.
  - **Back from Paystack** (`?reference=` / `?trxref=`): the page takes
    the query out of the address (a reload asks nothing), then reads the
    payment back with `GET …/pay/:reference`, every 4 s up to 8 times
    while Paystack has not said (`returnNotice`: confirmed and on the
    invoice, refunded beyond what was left, not completed, still
    waiting). Another partner's or a made-up reference is 404 and says
    nothing.
  - **An invoice answer is shown only if it is newer than the one on the
    page** (`sent` / `shown` tickets in `invoice.ts`): a `load()` that
    was slower than the read-back used to put the unpaid invoice back
    over the paid one.
  - A checkout still open shows a banner ("A payment of … was started
    online on …"), and the trail lists online payments as "Paid online"
    with Paystack's reference.
- **Hand-kept copies with the admin console** (`acheva-admin-WEB-UI`):
  `core/models/invoice.model.ts` (the admin copy adds Acheva's side at
  the end) and `core/invoice-format.ts`. The admin's `BillToDialog` is a
  relative of `bill-to-dialog.ts`. Change one, change both.
- **Phones**: an invoice's number is a 44 px target in the list's cards.
- **Tests**: `npm run test:partner-invoices-ui` in `Acheva-WEB-UI` (229
  checks with the admin console; `PI_API`, `PI_PARTNER_APP`, and
  `PI_CSP_APP` for the production build on :4501). Run it alone, never
  beside the billing harnesses.
  `npm run test:invoice-online-ui` (111 checks with the admin console;
  `IOU_*`, `IOU_CSP_APP` for the production build) drives Pay online
  against the Paystack stand-in on 3998, which it runs itself: run it
  alone too.

## Conventions

- Selector prefix `app-`; one file per component where the template is
  short (`features/*/*.ts` with inline template and styles), split into
  `.html` / `.scss` once it grows (branding, team).
- Material quirks met here:
  - in zoneless mode a new dialog's interpolated text renders one tick
    after it opens: tests wait for the text, never for the dialog alone;
  - `mat-slide-toggle` takes `[aria-labelledby]` as an input; the
    `[attr.…]` form leaves the switch unnamed;
  - the M3 theme's generated primary shade and its tinted neutrals read as
    navy, so switches and checkboxes are overridden to brand blue and plain
    grey in `public/styles/components/_toggle.scss`;
  - `[formControlName]="x"` (a property binding) writes no attribute, so
    tests find such inputs by class.
- **A new global partial under `public/styles/components/` is not served by
  a running dev server until `src/styles.scss` is touched.**
- The design doc is `acheva-nestjs/docs/technical-design/white-label.md`.

## Not built yet

- The partner's domains and email, support and escalation to Acheva,
  and the rest of offboarding (emails to everyone, the 90-day deletion).
  Theming the other apps is built (2026-12-22), and so are Billing and
  Payments (2026-12-22/23), Invoices (2026-12-23), paying an invoice
  online (2026-12-23/24) and dues and school fees on the partner's
  Paystack (2026-12-24).
- A university's feature switches are enforced since 2026-12-22, by the API
  and the staff, student and management apps; see the root `CLAUDE.md`.
