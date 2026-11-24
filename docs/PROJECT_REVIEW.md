# TRF Portal — Full Project Review

**Date:** 2026-11-04 · **Scope:** whole repository (`C:\TRF-Portal`, branch `main` @ `ce4452f`) · **Production:** rowingevents.tn
**Method:** full read-only review by four reviewers (lead + backend, frontend, repo/ops specialists); every claim below was verified against the working tree, git history, or the live GitHub API. No source file was modified. Detailed per-area briefs were produced during the review and consolidated here.

---

## 1. Executive summary

TRF Portal is a **real, working, feature-rich federation management system** — athlete licences and medical certificates, clubs, transfers, competition setup, entries, lanes, rankings, qualification, official results, beach sprint, PDF/Excel exports, a public results site and an event/team-info section. The domain logic is unusually complete for a project of this age and was clearly built by someone who knows rowing.

The engineering *around* that functionality is where the risk is. In one sentence: **the application is production-running but not production-safe** — four independent security issues allow full administrative takeover or exposure of athletes' identity documents, and the codebase has no test, lint, CI, backup or review safety net.

| Area | Grade | One-line verdict |
|---|---|---|
| Domain functionality | **B** | Rich, correct-looking rules; race/ranking logic genuinely implemented |
| Security & privacy | **D–** | Privilege escalation, forgeable JWT secret, PII in public git history |
| Data integrity | **D+** | No transactions or cascade deletes; duplicate entries possible |
| Frontend maintainability | **C+** | Good routing/splitting, but 55k LOC in 10 untested mega-pages |
| Backend maintainability | **C–** | Route matrix is good; 3.9k-line controllers and 4 ranking engines |
| Repo/ops hygiene | **D** | 91% of tracked bytes are junk, no tests/CI/lint, no backups |
| **Overall** | **D+ (4.5/10)** | Ships features fast; would not survive an incident or a security audit |

### The six things that matter most

1. **Anyone can become an admin.** `/api/users` is mounted with `protect` only and its GET/PUT/DELETE routes have no role check. Public self-registration exists, `password` lacks `select:false`, and `updateUser` passes `req.body` to `findByIdAndUpdate` — so: register → `PUT /api/users/<own id>` with `{"role":"admin"}` → admin. (`backend/server.js:138`, `backend/Routes/userRoutes.js:15-20`, `backend/Controllers/userController.js:13-21,289-293`, `backend/Routes/authRoutes.js:12`)
2. **The JWT signing key is published in this repository.** `backend/.env`'s `JWT_SECRET` is *byte-identical* to the demo value printed in `README.md:52`, `QUICK_START.md:160` and `scripts/test-import.mjs:5` — a script that mints `{role:"admin"}` tokens. If the server `.env` mirrors this checkout, tokens are forgeable by anyone who can read the repo.
3. **Real MongoDB Atlas credentials are committed** in two tracked scripts: `fix_db_data.js:6` and `backend/createTestUser.js:54` (`soltaninasro:…@cluster0.9zejq23.mongodb.net`). Rotate the database password today; deleting the files is not enough.
4. **Athletes' identity documents are in public git history.** The public GitHub repo (`nasreddinesoltani/TRF-Portal`, `private:false`) still contains an initial commit with a real CIN scan, birth certificate, medical certificate and photo (`3730358`, reachable from `origin/main`). That is a data-protection incident, not just a hygiene issue.
5. **All 536 MB of athlete documents are anonymously downloadable.** `/uploads` is unauthenticated `express.static`, and uploads have no file-type filter, so `.html`/`.svg` can be stored and served from the site's own origin (stored XSS against the localStorage JWT). (`backend/server.js:40`, `backend/config/upload.js:86-91`)
6. **A race-day UI bug can lose or duplicate entries.** No error boundary, no unsaved-changes guard, and "Save entries" writes row by row and can half-commit; a retry re-POSTs rows against a database with no uniqueness guard. (`frontend/src/pages/CompetitionRaces.jsx:6030-6180`)

Everything else in this report is important but secondary to those six.

---

## 2. What the project is

- **Domain:** Tunisian Rowing Federation (Fédération Tunisienne d'Aviron) — national federation operations: athletes, licences, clubs and dual memberships, transfers, competition calendar, categories/boat classes, entries and lanes, rankings and qualification, official results, beach sprint, documents/medical compliance, statistics, public results.
- **Production topology:** Ubuntu VPS → Nginx → Express on `:5000` (also serves the built SPA) → MongoDB Atlas; uploads on local disk; PM2 process `trf-portal`; deploy via `scripts/deploy-rowingevents.sh`.
- **Team:** one author, 60 commits on `main` (Jan–Oct 2026), heavy AI-tooling usage (`.zcode/` plans, `NUL_OUT/` artifacts, ~30 tool refs).
- **Current work-in-progress (uncommitted):** a new "export current-season athletes to Excel" endpoint + button (~167 lines across `athleteController.js`, `athleteRoutes.js`, `CreateAthlete.jsx`). It matches the surrounding style and looks fine.

### Stack

| Layer | Technology | Notes |
|---|---|---|
| Backend | Node ESM, **Express 5.1**, Mongoose 8.15, MongoDB Atlas | JWT (jsonwebtoken 9), bcryptjs, multer 2, exceljs, archiver, csv-parse, nodemailer 9 |
| Frontend | **React 18.3**, Vite 5.4, React Router 7, **Tailwind 3.4**, **Syncfusion EJ2 Grids 31** | jsPDF + autotable, ExcelJS, recharts, react-toastify, lucide |
| Exports | Client-side jsPDF (PDF) + ExcelJS, server-side ExcelJS/archiver | Two parallel PDF stacks, one of them dead |
| Ops | Nginx, PM2, `npm ci`, shell deploy script, `/api/health` | No CI, no tests, no lint, no staging |

### Measured size

| Metric | Value |
|---|---|
| Backend source | 69 `.js` files · **21,966 LOC** (15 controllers, 16 models, 11 services, 16 route files, 124 route handlers) |
| Frontend source | 64 `.js/.jsx` · **51,574 LOC** + 4 CSS files · **3,700 LOC** (23 pages + 5 team pages, 17 components, 13 lib modules, 1 hook, 1 context) |
| Tracked in git | 254 files · **116.1 MB** (110.4 MB / 43 files are junk — 91%) |
| Working tree | **~1.3 GB / 53.5k files** (of which 536 MB athlete uploads, in 2,011 files, untracked) |
| Dependency advisories | **52** (`npm audit`, verified): root 3 (2 critical), backend 16 (2 critical), frontend 33 (1 critical) |
| Tests / lint / CI / TS | **0 / 0 / 0 / 0** |
| Root loose Markdown "reports" | **29** |

---

## 3. Repository structure — as it is today

```
C:\TRF-Portal\                       ~1.3 GB, 53.5k files
├─ .git\                             26.7 MB (6.7k objects; 30 refs incl. 26 AI-tool refs)
├─ .zcode\  .vs\  .vscode\  .kilo\    AI/IDE tool state — .zcode is TRACKED
├─ backend\
│  ├─ server.js (190)                Express bootstrap: CORS, JSON, /uploads static, 16 routers
│  ├─ config\ (db.js, upload.js)     Mongo connect + multer disk storage
│  ├─ Controllers\ (15, 12.6k LOC)   athlete 3.9k · race 3.3k · registration 2.4k · club 1.0k …
│  ├─ Services\ (11, 6.1k LOC)       ranking 2.1k · beachSprint 1.0k · qualification 500 · presets 430 …
│  ├─ Models\ (16)                   athlete, club, competition, race, entry, officialResult, rankingSystem …
│  ├─ Routes\ (16)                   explicit per-route role matrix (protect + allowRoles)
│  ├─ Middleware\ (auth)             protect / admin / allowRoles
│  ├─ scripts\ (23 one-off .mjs)     migrations, seeds, password resets — no npm entry points
│  ├─ uploads\ (536 MB, ignored)     athletes\ (379 MB) · photos_organized\ (143 MB) · photos_import\
│  ├─ debug_*.js · createTestUser.js · fix_db_data.js   leftovers; two contain DB credentials
│  └─ .env (ignored)                 DB URIs, JWT_SECRET (= published placeholder)
├─ frontend\
│  ├─ src\pages\ (32 files)          CompetitionRaces.jsx ≈15.5k · ClubDetail 4.3k · CreateAthlete 3.4k …
│  ├─ src\components\ (17)           DataGrid wrapper, Navbar, dialogs, forms
│  ├─ src\lib\ (13)                  format, PDF builders (entriesReportsPdf 1.7k, publicResultsPdf 1.3k) …
│  ├─ src\contexts\  src\hooks\       AuthContext (localStorage token) · useCountries (only hook)
│  ├─ src\styles\ (4 CSS, 3.7k)      index.css, public.css 64 KB/430 rules, datagrid.css
│  ├─ public\ 31.6 MB               temp-view.pdf 29.2 MB (TRACKED), header1/2.png, fonts, xlsx forms
│  ├─ NUL_OUT\ (TRACKED)             botched shell redirect: stale copies of lib/ + pages/ files
│  ├─ src\pages\archive\ (TRACKED)   ClubDetail.backup 4.8k + ClubDetail.corrupt 6.2k
│  └─ _tmp_token.txt · build_log*.txt · dist\ (gitignored, 38 MB incl. the temp PDF)
├─ docs\ (6 files)                   one real plan + 5 database-repair JSON backups
├─ scripts\ (2)                      deploy-rowingevents.sh · test-import.mjs (contains the JWT demo secret)
├─ 29 × *.md at root                 COMPLETION_REPORT, FINAL_COMPLETION_REPORT, FINAL_STATUS, INDEX, …
├─ 19 loose files at root            temp-j1.b64 38.9 MB, temp-j1.pdf 29.2 MB, header.ai 5.4 MB,
│                                    sponsors.ai, "header - Copy.jpg", pasted-image-*.png, gude-*.log, …
├─ package.json                      root orchestrator only (concurrently + @react-pdf/renderer)
└─ .env (488 B, ignored)             PORT, URL_DB, MONGO_URI, JWT_SECRET, ADMIN_EMAIL/PASS
```

**What the structure tells you:** the *feature* code is reasonably organised (MVC-ish, `lib/` helpers, reusable `DataGrid`), but the *project* has no boundary between source, generated artifacts, database backups, design assets and AI-tool state. Documentation is 29 partially-contradictory "completion" reports instead of one honest README; images and a 30 MB PDF live in the repository root and in `public/`; debug scripts with credentials sit next to production models.

Notably, `frontend/dist/` is **not** tracked (correctly ignored) — it exists on disk at 38 MB because it includes a copy of `public/temp-view.pdf`.

---

## 4. Architecture

### Backend request lifecycle

```
HTTP → Express (cors, json, urlencoded)                     server.js:35-37
     → /uploads static (NO auth)                            server.js:40
     → frontend/dist static (SPA)                           server.js:43
     → router mount + protect (only on some mounts)         server.js:135-154
       → route: protect + allowRoles(...)                   Routes/*.js
         → asyncHandler controller                           Controllers/*.js (15)
           → domain Service (optional)                        Services/*.js (11)
             → Mongoose model                                  Models/*.js (16)
     → terminal error middleware                              server.js:157-173
```

- **Auth** is stateless JWT (`Authorization: Bearer`), 7-day expiry, role/club baked into the token, no DB re-check, no revocation, logout is a no-op. `cookie-parser` is installed but unused.
- **Layering is inconsistent:** 11 services exist, but most business logic lives inline in controllers; `athleteController` alone mixes HTTP, CSV import (460 lines), Excel/ZIP export, licence allocation and a filesystem batch job.
- **Authorization** is a route-level role matrix (`allowRoles`), applied diligently in most files — but `userRoutes.js` bypasses the pattern, and **there is no horizontal (per-club) authorization** on athletes, unlike transfers/deletions which do it correctly.
- **Persistence:** 16 models, heavy embedding (race lanes, athlete documents/memberships/category assignments, 9 sub-schemas inside `competitionModel`). Good indexes on lookup fields; `.lean()` used 115×. **Zero transactions and zero cascade deletes** in the entire backend.

### Frontend data flow

```
main.jsx → BrowserRouter → AuthProvider (localStorage {token,user})
         → Navbar → Suspense → 28 lazy routes (10 public, 18 role-guarded)
         → page component: useEffect → raw fetch(url, Bearer) → response.ok/401 → useState
```

- Route-level code splitting is complete and correct.
- **No data layer:** 177 raw `fetch()` calls in 30 files, 18 separate `API_BASE_URL` constants, no cache/query library, no global 401 handling, no error boundary.
- PDFs/Excel are generated **in the browser** (jsPDF, ExcelJS) — ~11.9k lines across 7 files, with six copies of the same image/font loaders and 14 Amiri font registrations.
- Permissions are cosmetic client-side (`ProtectedRoute` reads the localStorage role) — acceptable only because the backend *should* enforce the same matrix (it does, except `userRoutes`).

### Data model (16 collections)

`User`, `Club`, `Athlete` (documents ×6, memberships, categoryAssignments), `Category`, `BoatClass`, `Country`, `Competition` (windows, categories, boat classes, stages), `CompetitionRace` (embedded lanes/results), `CompetitionEntry`, `RankingSystem` (point tables, presets), `OfficialResult`, `CompetitionPenalty`, `TransferRequest`, `AthleteDeletionRequest`, `LicenseCounter`, `BeachSprint*` (3 schemas).
Embedded lanes + entries + results is a good choice for this domain; the missing piece is transactional consistency and a uniqueness guarantee on `(competition, athlete)` — the compound index is deliberately commented out (`competitionEntryModel.js:119-123`).

---

## 5. What is genuinely good (don't refactor these away)

- **Domain rules are implemented, not stubbed:** boat-class crew sizes, mixed-crew gender composition, up-category-only rule, medical-certificate expiry before licence approval, category assignment by age cutoff, ranking point tables with tie-breakers, qualification and final journeys, beach-sprint brackets.
- **Complete lazy loading** of all 28 routes with a Suspense fallback (`App.jsx:14-89`).
- **A real, declarative role matrix** per route plus a single guard that also forces password change.
- **Fail-closed auth bootstrap:** the server refuses to verify/sign when `JWT_SECRET` is missing.
- **Field whitelisting where it matters:** competition payloads are rebuilt field by field with date/number coercion; lane results are validated against enums and ranges.
- **Genuine concurrency care in two places:** the atomic licence counter (`$inc` + duplicate-key retry) and official-result revision locking (`locked`/`revision` + unique compound index).
- **Club-scope checks done correctly** in transfers, deletion requests and club detail — the pattern to copy for athletes.
- **Good comments and consistent style:** asyncHandler, route/controller header comments, and domain services written with unusual clarity.
- **Real deploy automation:** `set -euo pipefail`, PM2 reboot-safe restart with fallback, `nginx -t`, retrying health check with diagnostics, and a genuinely good `DEPLOYMENT.md`.
- **Public surface is appropriately small:** anonymous access is limited to published/completed competitions, results, programme and live; no `dangerouslySetInnerHTML`/`eval` anywhere; every `<img>` has `alt`; `prefers-reduced-motion` is honoured.
- **Lockfiles committed for all three installs**, deploy uses `npm ci`, and uploads/`node_modules`/`.env` are correctly ignored going forward.

---

## 6. Findings

Severity is impact-based: **P0** = exploitable now / data breach · **P1** = will cause data loss, privacy breach or broken ops within weeks · **P2** = compounding maintainability/perf cost · **P3** = polish.

### P0 — act this week

| # | Finding | Evidence | Fix | Effort |
|---|---|---|---|---|
| P0-1 | **Privilege escalation to admin via `/api/users`** — router mounted with `protect` only; GET/PUT/DELETE have no role gate; public self-registration; full user documents (bcrypt hash, CIN, phone) returned; raw-body `findByIdAndUpdate` accepts `{"role":"admin"}`. Also enables wiping any user. | `server.js:138`, `Routes/userRoutes.js:15-20`, `userController.js:13-21,289-293`, `userModel.js:64-67`, `authRoutes.js:12` | Admin-only guard on `/api/users` CRUD; `select:false` on password; explicit field whitelist for updates; disable public self-registration (admin creates accounts) | S (1 day) |
| P0-2 | **JWT secret equals the placeholder published in the repo** (README, QUICK_START, `scripts/test-import.mjs`, which forges admin tokens). | verified byte-identical; `README.md:52`, `QUICK_START.md:160`, `scripts/test-import.mjs:5` | Rotate `JWT_SECRET` on the server now; replace published values with `change-me`; fail startup if weak/placeholder; scan GitHub secrets | S (hours) |
| P0-3 | **Live Atlas credentials committed** in tracked scripts. | `fix_db_data.js:6`, `backend/createTestUser.js:54` | Rotate the DB password; delete the scripts; move to env-only; treat old credential as compromised | S (hours) |
| P0-4 | **Athlete identity documents in public git history** (CIN, birth certificate, medical certificate, photo), repo is public. | commit `3730358`, ancestor of `origin/main`; GitHub API `private:false` | Make repo private; `git filter-repo` purge; GitHub Support blob purge; assess INPDP notification | M |
| P0-5 | **All athlete documents anonymously downloadable + untyped uploads** (stored-XSS chain: upload `.html`, served same-origin, JWT in localStorage is stealable). | `server.js:40`, `config/upload.js:86-91`, uploads: 2,011 files / 536 MB | Authenticated download endpoint with role/ownership checks; MIME+extension allowlist; `Content-Disposition: attachment`; `X-Content-Type-Options: nosniff` + CSP | M |

### P1 — next 30 days

| # | Finding | Evidence | Fix | Effort |
|---|---|---|---|---|
| P1-1 | **No horizontal authorization on athletes:** any `club_manager` can search all athletes (full docs incl. CIN/passport/storage paths), edit any athlete, and self-approve licences. Only `getAthleteStatistics` pins the club. | `athleteRoutes.js:64-69,121`, `athleteController.js:233-343,1354-1374,1435-1457` | One `assertClubScope(req, athlete)` helper on every athlete route; filter lists by `req.user.clubId`; cap `limit` | M |
| P1-2 | **Client-controlled eligibility bypass:** `bypassEligibility` / `bypassMultipleEntries` honoured for every role, including club managers. | `competitionRegistrationController.js:1735,1850,1881` | Gate behind management privileges; log usage | S |
| P1-3 | **No transactions, no cascade deletes:** deleting a competition orphans races/entries/results/penalties; athlete deletion leaves results and files; withdrawal hard-deletes the audit trail. | `competitionController.js:712-725`, `athleteController.js:213-220`, `competitionRegistrationController.js:2061-2075` | `withTransaction` on the three multi-document paths; soft-delete/archive for results and withdrawals; orphan purge | L |
| P1-4 | **Duplicate entries possible:** uniqueness index commented out, in-memory duplicate checks, all entries inserted via `Promise.all`. | `competitionEntryModel.js:119-123`, `competitionRegistrationController.js:1571-1592,1962-1972` | Partial unique index on `(competition, athlete)` + unordered `bulkWrite` | S |
| P1-5 | **Tokens cannot be revoked:** 7-day JWT, no-op logout, `passwordChangedAt` written but never read — password reset and role changes don't invalidate sessions. | `userController.js:146-155,191-194,248` | `tokenVersion` claim checked in `protect` (or short access token + refresh) | M |
| P1-6 | **No hardening:** no helmet/CSP/rate limiting, wide-open CORS, brute-forceable login, 52 dependency advisories (2 critical in express chain, 1 critical via jsPDF→dompurify). | `server.js:35`, `package.json` audits | helmet + CSP, `express-rate-limit` on `/api/auth/*`, CORS allowlist, `npm audit fix` + targeted bumps | M |
| P1-7 | **PII and secrets in logs/responses:** login email, first CSV row, temp passwords logged; temp password returned in create-club response. | `userController.js:49,102`, `athleteController.js:2667`, `emailService.js:24-28`, `clubController.js:190-193` | Structured logging with redaction; remove temp password from responses | S |
| P1-8 | **Race-day data loss in the UI:** no ErrorBoundary (any render error blanks the app), no unsaved-changes guard, `handleSaveEntries` can half-commit and re-POST on retry. | `CompetitionRaces.jsx:6030-6180`; zero `ErrorBoundary`/`beforeunload` in repo | Route ErrorBoundary; dirty-flag + router blocker; reconcile per-row save | M |
| P1-9 | **No backups:** Atlas has no dump job, 536 MB of uploads exist only on the VPS. | `DEPLOYMENT.md` covers PM2 only | Nightly `mongodump` + uploads sync off-host, retention, documented restore drill | M |

### P2 — next quarter

- **Ten mega-files hold all the complexity, none of it testable:** `CompetitionRaces.jsx` ≈15.5k lines (63 `useState`, 55 `useCallback`, ~6,069 lines of PDF exporters), `ClubDetail` 4.3k, `CreateAthlete` 3.4k, `CompetitionManagement` 3.1k, `RaceDetail` 2.7k, `CompetitionRegistration` 2.4k, `CompetitionRankings` 2.2k; backend `athleteController` 3.9k, `competitionRaceController` 3.3k, `competitionRegistrationController` 2.4k. Decomposition plans exist per file in the review briefs; the target is pages ≈200 lines with hooks + components + `lib` builders.
- **Four ranking implementations that can disagree** (client points, podiums, legacy rankings, beach sprint); the legacy `computeCompetitionRankings` silently skips crew boats because it only reads `lane.athlete`. Consolidate behind golden tests.
- **No API layer:** 177 fetch sites, 18 `API_BASE_URL` copies, 401 handling in 2 files, expired sessions dead-end on blank pages. One `src/api/client.js` is the highest-leverage frontend change.
- **~11.9k lines of duplicated PDF code** across 7 files (6 copies of `loadImage`/`loadFont`, 14 font registrations) — public and admin PDFs will drift.
- **No pagination anywhere:** 0 `.skip()` in controllers, 5 `.limit()`; list endpoints return whole collections. Client-side paging over full arrays.
- **Read endpoints that write** (`searchAthletes` triggers per-athlete `updateOne`), N+1 lookups in registration and final generation, unauthenticated ranking recomputation with four `populate`s and no cache.
- **Frontend ship weight:** 2.4 MB Syncfusion grid chunk + 899 KB CSS loaded globally; no table virtualization; Syncfusion CSS imported in `main.jsx` instead of `DataGrid.jsx`. `dist` is 38 MB, 30 MB of which is the temp PDF.
- **No tests, lint, formatting, types, CI or staging:** deploys are `git pull` + build + restart with no gate; `npm run test:championship` points at a missing file; no graceful shutdown.
- **Toolchain unpinned:** no `engines`/`.nvmrc`, README says Node 14+, local is Node 26; `npm start` runs `nodemon`; no `.env.example`.
- **Background sync** runs in every process via `setInterval` and only scans competitions whose top-level registration window is set, missing stage-driven windows.
- **Health check doesn't touch MongoDB**, so a dead database still reports `ok`.

### P3 — polish

- No i18n: English-only UI over French/Arabic/English data, `lang="en"` hard-coded, ad-hoc `dir="rtl"` — for a Tunisian federation portal this is a product gap, not just code noise.
- Public semantics/SEO: buttons instead of links, clickable `<div>` result cards, no per-route titles/meta/OG, no table semantics for results.
- Styling fragmentation: Tailwind + 64 KB `public.css` + `App.css` + `datagrid.css` (imported twice) + inline styles.
- Dead code/files: `NUL_OUT/` (tracked), `pages/archive/*.backup|.corrupt` (tracked), `StartListDocument.jsx` (imported nowhere, needs a root-only dependency and fetches a font from GitHub raw), `html2canvas`, `date-fns`, `@syncfusion/ej2-react-buttons` unused, `react-is@19` beside React 18.
- Debug leftovers: `/api/test`, `/api/debug/registration-status/:id` (unauth), `/api/public/__debug`, `debug_*.js`, 130 backend + 167 frontend `console.*`, artificial progress `sleep`s.
- Role vocabulary drift: routes allow `"federation"`/`"coach"` but the model defines neither; `isAdmin` is a second admin flag nothing checks.
- Git hygiene: 60 repetitive commits, no tags; 26 AI-tool refs (`refs/cline`, `refs/agents`, `refs/t3`, `refs/copilot`) and a stale branch; 29 root Markdown "reports"; `docs/` holds DB-repair JSON instead of documentation; README describes a generic "user management" app on Node 14 with `d:\TRF-Portal` paths.

---

## 7. Recommended roadmap

### Week 1 — stop the bleeding (security + repo)

| Day | Action |
|---|---|
| D1 | Rotate Atlas password and `JWT_SECRET`; replace the published demo secret everywhere; make GitHub repo private; enable secret scanning. |
| D2 | Lock down `/api/users` (admin guard, `select:false`, field whitelist, no public registration); disable debug routes; add helmet + auth rate limiting. |
| D3 | Authenticated uploads/downloads + MIME allowlist; stop serving `/uploads` statically; `nosniff`/CSP. |
| D4 | `git rm --cached` the 110 MB of junk; extend `.gitignore` (`*.b64`, `*.ai`, `pasted-image-*`, `NUL_OUT/`, `*.backup`, `*.corrupt`, `build_log*`, `temp-*`); delete `NUL_OUT`, `archive`, logs, `_tmp_token.txt`. |
| D5 | History rewrite (`git filter-repo`: `backend/uploads`, temp files, `.zcode`, `docs/*.json`), force-push, GitHub Support blob purge, verify fresh clone < 10 MB and PII unreachable. |
| D6 | One real README + one `docs/` tree (architecture/api/deployment/operations); archive the 29 reports; add `LICENSE` (it is public with no licence), `.env.example`, `.nvmrc`/`engines`; fix `start`/`dev` split. |
| D7 | `npm audit fix` + patch bumps (express 5.3, multer 2.5, nodemailer, cors, bcryptjs, jspdf-autotable); add backup script + restore drill doc. |

### Weeks 2–4 — correctness and safety net

1. `src/api/client.js` (token, JSON, error normalisation, 401 → logout/redirect, abort) and adopt it in the five hottest pages; delete the 18 `API_BASE_URL` copies.
2. Club-scope authorization helper on every athlete route + cap `limit`; gate `bypassEligibility`/`bypassMultipleEntries`.
3. Partial unique index on entries + `bulkWrite`; transactions and cascade/soft delete for competition/athlete/club; stop hard-deleting withdrawn entries.
4. Token revocation (`tokenVersion`), real logout, short-lived tokens.
5. ErrorBoundary + unsaved-changes guard + per-row save reconciliation in `CompetitionRaces`.
6. Test scaffold: Vitest + Supertest for domain services (ranking points, category assignment, qualification), Playwright smoke on `/login` and public pages; GitHub Actions running lint + tests + build + `npm audit --audit-level=high`; deploy only from green tag.
7. Nightly MongoDB dump + uploads sync off-host, with a restore drill.

### Months 2–3 — pay down the structural debt

- Backend: extract `services/registration`, `services/results`, `services/athleteImport`, `services/exports`; controllers become request/response only; consolidate the four ranking engines behind golden tests; cache public ranking computations; add pagination to list endpoints; structured logging (pino) + error tracking + uptime monitor.
- Frontend: decompose the six mega-pages per the plans (hooks + components + `lib/pdf`); one PDF module with shared letterhead/assets/fonts; scoped Syncfusion CSS + grid virtualization; per-route titles/meta; real links on public pages; i18n (FR/AR at minimum) and RTL.
- Platform: dependency upgrades in a branch behind tests (React 19, Vite 8, Tailwind 4, Syncfusion 35, Mongoose 9); bundle budget in CI; PM2 log rotation; graceful shutdown; disk alerts; staging environment.

Rule of thumb: **security and data-loss fixes this week, safety net this month, refactors next quarter — and no new feature work on top of `CompetitionRaces.jsx` until it is decomposed.**

---

## 8. Target structure

```
TRF-Portal/
├─ README.md  LICENSE  CONTRIBUTING.md  .gitignore  .editorconfig  .nvmrc
├─ package.json                  # npm workspaces: backend, frontend (orchestration only)
├─ .github/workflows/            # ci.yml (lint · test · build · audit) · deploy.yml (tag-gated)
├─ docs/                         # architecture.md api.md deployment.md operations.md
│  ├─ archive/                   # old completion reports
│  └─ backups/                   # gitignored DB-repair JSON
├─ assets/design/                # .ai / source art via Git LFS only
├─ scripts/                      # deploy/, ops/ (backup, restore-drill), dev/
├─ backend/
│  ├─ src/{controllers,routes,models,middleware,services,config,utils}/
│  ├─ tests/                     # vitest + supertest
│  ├─ scripts/                   # migrations with explicit entry points
│  └─ .env.example               # placeholders only
└─ frontend/
   ├─ src/{pages,components,lib,hooks,contexts,styles,api}/
   ├─ tests/                     # vitest + playwright
   └─ public/                    # only assets referenced by the app
```

Result: ~250 tracked files, < 10 MB clone, no PII/secrets in history, one docs tree, and every change gated by CI.

---

## 9. Appendix — method and limits

- **Reviewed:** all 254 tracked files' names, sizes, git metadata; full reads of bootstrap, auth, routing, models, upload config, public controller, deploy script, README/docs; targeted reads of the largest controllers/services and frontend pages; grep-based metrics across both codebases; git history and refs; GitHub API metadata; `npm audit` in all three installs.
- **Verified independently:** `/api/users` escalation chain, JWT placeholder equality, committed Atlas credentials, PII commit reachability and public repo status, tracked-vs-disk sizes, audit counts, duplicate temp PDF hashes, competition `dist` not tracked.
- **Limits:** no runtime testing against the production database or deployment (by design); `npm run build` could not execute in this sandbox (Vite's esbuild config loader hits a sandbox pipe restriction) — build success is inferred from the committed build log (`frontend/build_log_2.txt`: 3.5k modules, 39 s) and the existing `dist/`; frontend line counts include blank lines where stated, backend figures are non-blank LOC.
- **Runtime note:** during the review the shell initially failed with a Windows folder-permission error on `C:\TRF-Portal`; a bundled diagnostic verified and repaired the missing folder right (backup + recovery command in `C:\TRF-Portal-acl-recovery`). No project file was touched by that step.
