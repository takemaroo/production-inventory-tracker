# Project status: Production & Inventory Tracker API

Kept current by the delivery manager. Last updated: 2026-11-28

**Idea as the owner gave it:**

> A backend API that tracks raw materials and finished products through production and flags discrepancies, to reduce waste. (From `README.md`; refined in the owner interview of 2026-11-11.)

**Mode:** approvals on

## Phases

| # | Phase | Status | Output | Notes |
|---|-------|--------|--------|-------|
| 1 | Discovery | done | `docs/01-prd.md` | Approved by owner 2026-11-11. |
| 2 | Design | done | `docs/02-design.md` | API spec: 48 endpoints, ProblemDetails errors, flows. Owner settled 2 questions (decisions #17, #18). |
| 3 | Architecture | done | `docs/03-architecture.md`, `docs/04-tasks.md` | Skeleton builds (0 warnings), 4 of 4 tests pass (re-run by delivery manager). 21 tasks. |
| 4 | Build | done | code | tasks done: 22 of 22 (T-001 to T-021, T-008a) |
| 5 | QA | done | `docs/05-test-plan.md` | Verdict PASS. |
| 6 | Security | done | `docs/06-security-review.md` | Clear to release, with 9 conditions for phase 7 (report 7.2). |
| 7 | Release | done | `docs/07-release.md`, `README.md` | Approved by owner 2026-11-22 and pushed. |

Status values: `not started`, `in progress`, `waiting on owner`, `done`.

## Version 1.1: sales orders

| # | Phase | Status | Output |
|---|-------|--------|--------|
| 1 | Discovery | done | `docs/01-prd.md` (Version 1.1 part) |
| 2 | Design | done | `docs/02-design.md` |
| 3 | Architecture | done | `docs/03-architecture.md`, `docs/04-tasks.md` |
| 4 | Build | done | code (tasks done: 12 of 12, T-022 to T-033, plus the T-031 fix and the BUG-002 fix) |
| 5 | QA | done | `docs/05-test-plan.md` (Part 2: verdict PASS; BUG-002 fixed and closed) |
| 6 | Security | done | `docs/06-security-review.md` (Part 2: clear to release localhost-only, 5 phase 7 conditions; SEC-24/25/26/29 settled, #175-#178; SEC-26 log line done in T-033) |
| 7 | Release | done | `docs/09-release-notes.md`, README |

## Version 1.2: web front end

| # | Phase | Status | Output |
|---|-------|--------|--------|
| 1 | Discovery | done | `docs/01-prd.md` (Version 1.2 part, sections 14-20) |
| 2 | Design | done | `docs/02-design.md` (sections 11-22), `design/mockups/` |
| 3 | Architecture | done | `docs/03-architecture.md` (Version 1.2 part), `docs/04-tasks.md` (T-036 to T-066), front-end skeleton in `src/InventoryTracker.Web/`; approved by owner 2026-11-28 |
| 4 | Build | in progress | code (T-035 to T-051 done, logo wired in; T-052 to T-066 to do) |
| 5 | QA | not started | |
| 6 | Security | not started | |
| 7 | Release | not started | |

## Waiting on the owner

- nothing

## Next step

v1.2 phase 4: T-052 (new production order), then `code-reviewer`.

## Log

- 2026-11-11 Owner interview (grilling session) settled the design.
- 2026-11-11 `product-manager` wrote the PRD draft: 23 user stories and 4 questions for the owner.
- 2026-11-11 Owner confirmed the defaults for all 4 questions. Decisions logged in `docs/decisions.md`.
- 2026-11-11 Owner approved the PRD. Phase 2 started with `ux-designer`.
- 2026-11-11 `ux-designer` finished `docs/02-design.md`. Owner answered its 2 questions. Phase 3 started with `tech-lead`.
- 2026-11-11 `tech-lead` finished phase 3. Delivery manager re-ran build (0 warnings, 0 errors) and tests (4 of 4 passed).
- 2026-11-11 Owner approved phase 3. Committed setup (39ac0c6) and phases 1-3 (684d5f2). Started T-001 and T-002.
- 2026-11-11 T-002 approved by `code-reviewer` (after one fix round), committed and pushed.
- 2026-11-11 T-001 approved by `code-reviewer` (after one fix round), committed and pushed. Started T-003 and T-004 in parallel.
- 2026-11-11 T-004 approved by `code-reviewer` (after one fix round plus owner decision #49), committed and pushed. T-003 in review.
- 2026-11-11 T-005 approved by `code-reviewer` (after one fix round), committed and pushed. T-003 being reworked after review (lock-out race).
- 2026-11-11 Docs brought in line with build decisions: architecture and task board (tech-lead, decisions #63-#65), design notes for #49/#57/#58 (ux-designer), PRD row 19.
- 2026-11-11 T-003 approved by `code-reviewer` after three rounds (lock-out race fixed, timing leak closed), committed and pushed. Started T-006 and T-014 in parallel.
- 2026-11-12 Laptop restart: nothing lost. T-006 and T-014 finished by fresh developers from the files on disk.
- 2026-11-12 T-006 approved by `code-reviewer` (after one fix round), committed and pushed. T-014 fixes in progress; owner Q43/Q44 open.
- 2026-11-12 T-014 approved by `code-reviewer` after three rounds (password hashing moved out of the write lock, owner decisions #71/#72), committed and pushed. Next: shared test-helper chore, then T-007 and T-013.
- 2026-11-12 Chore: shared test helpers moved to tests/.../Infrastructure (ApiAssert, ApiJson, ExpectedMessages, Seed, BeforeSaveInterceptor) and clock-test race fixed; approved by `code-reviewer`, committed and pushed. Started T-007 and T-008 in parallel.
- 2026-11-13 T-007 approved by `code-reviewer` (after one fix round), committed and pushed. Owner set quantity limits (#80); design, PRD, architecture and board updated (T-008a added before T-009; #81-#84). T-008 in review.
- 2026-11-13 T-008 approved by `code-reviewer` after three rounds (stray-movement guard, link rules, snapshot reads), committed and pushed. Started T-008a and T-013 in parallel.
- 2026-11-13 T-008a (quantity limits, #80) approved by `code-reviewer`, committed and pushed. Started T-009. T-013 in progress.
- 2026-11-14 T-013 approved by `code-reviewer` (after one fix round), committed and pushed. T-009 in progress. Owner: switch to one agent at a time after the next usage-limit stop.
- 2026-11-14 T-009 approved by `code-reviewer` after two rounds (single-snapshot estimate, shared DisplayPercent, unsaved-changes guard), committed and pushed. Started T-010.
- 2026-11-14 T-010 approved by `code-reviewer` after two rounds (shared waiting-order queue #97, body-order errors, log after commit), committed and pushed. Started T-011.
- 2026-11-14 Usage limit reached again; from now on one agent at a time (owner).
- 2026-11-14 T-011 approved by `code-reviewer` after two rounds (worked examples A-D recomputed; shared StoredPercent #99 and OrderLineMatcher #100), committed and pushed. Core flow order -> send -> complete -> compare is in place. Next: order-flow test-helper chore, then T-012.
- 2026-11-14 Chore: shared order-flow test helpers (OrderFlow, #101) approved by `code-reviewer` after one round, committed and pushed. Started T-012.
- 2026-11-14 T-012 approved by `code-reviewer` after two rounds (one-statement read-all, testable tie-order), committed and pushed. Started T-015.
- 2026-11-19 T-015 approved by `code-reviewer` (all five race orderings forced and exact), committed and pushed. Started T-016.
- 2026-11-19 T-016 approved by `code-reviewer` after two rounds (four forced race orderings; shared UnsentComplementaryOrders), committed and pushed. Started T-017.
- 2026-11-19 T-017 approved by `code-reviewer` after two rounds (state machine and races forced; OrderLineMatcher rules option), committed and pushed. Started T-018.
- 2026-11-20 T-018 approved by `code-reviewer` (ledger complementary-parent check #106e; examples A and B through real endpoints), committed and pushed. Started T-019.
- 2026-11-20 T-019 approved by `code-reviewer` after two rounds (all races forced; shared MaterialInUse code), committed and pushed. All PRD features built. Next: T-020.
- 2026-11-20 T-020 approved by `code-reviewer` after two rounds (examples A-D HTTP-only from empty DB; 48-endpoint role matrix; performance tests isolated), committed and pushed. No product bugs found. Started T-021.
- 2026-11-21 T-021 approved by `code-reviewer` after two rounds (48 endpoints documented, accurate required fields, .http walk-through with $dotenv), committed and pushed. Build phase complete.
- 2026-11-21 Docs cleaned up before QA (architecture, design, PRD wording; decisions #112-#115).
- 2026-11-21 Phase 5 QA (focused, #111): 130 ACs traced, 33 acceptance cases added, BUG-001 (minor, emoji length counting) fixed (#116), password length fixed (#118), re-tested and closed. Verdict PASS. Started phase 6.
- 2026-11-21 `security-reviewer`: go with conditions (SEC-01..SEC-17). Owner settled Q47-Q49 (#119-#121: localhost-only v1, no rate limit, deactivate-to-remove runbook).
- 2026-11-21 SEC-01 and SEC-02 fixed (1 MB body cap, 500-line and 10-role caps before the write lock, 100-message cap, unreadable bodies 413/408/400 at Information; #122-#126). Approved by `code-reviewer` after two rounds; 1,721 tests pass. Committed and pushed.
- 2026-11-21 Design, architecture and PRD updated for the request limits (#127); comment tidy approved by `code-reviewer`, committed and pushed. Next: security re-check of SEC-01/SEC-02.
- 2026-11-21 `security-reviewer` re-check: SEC-01 and SEC-02 fixed and verified live; verdict clear to release with 9 phase 7 conditions; SEC-18 (info) added to Later. Phase 6 done. Started phase 7 with `devops-engineer`.
- 2026-11-22 `devops-engineer` finished scripts, CI, `docs/07-release.md` and `docs/07a-cloud-guide.md` (Azure; #128-#133). Approved by `code-reviewer` after two rounds (backup/restore refuse while the API runs; relative publish folder). Committed locally; phase 7 is not pushed until the owner approves the release.
- 2026-11-22 `tech-lead` updated architecture for phase 7 (SEC-12 placeholder, Production configuration #128, hosting). Committed locally. Next: `technical-writer`.
- 2026-11-22 `technical-writer`: README rewritten, user guide (08) and release notes (09) (#134); .http sample passwords moved to .env (#135). Final security check: release approved for localhost-only v1, all nine conditions met; SEC-19 and SEC-20 fixed and re-checked. Committed locally; waiting on owner approval to push.
- 2026-11-22 Owner approved the release; design-taste-frontend skill untracked (#136). Pushed to main.
- 2026-11-22 First CI run on GitHub passed (about 7 min). Owner merged Dependabot PRs #1 (checkout 7.0.1) and #2 (setup-dotnet 6.1.0); both passed CI. v1 complete.
- 2026-11-22 Owner's first real start done (first password changed, first backup made). Owner installed SDK 10.0.404 with runtime 10.0.15: SEC-06 met on this machine. CD added to the PRD Later list (#137).
- 2026-11-22 Small fixes from the first start: run.ps1 explains a saved-but-not-loaded key; new-signing-key.ps1 -SaveForUser replaces the unsafe capture form (it could save PowerShell's banner as the key); keys with spaces refused; sign-in and change-password snippets show the API's message. Approved by `code-reviewer` after two rounds; security re-check OK (SEC-22 Later, SEC-23 done). Committed and pushed.
- 2026-11-23 Owner walked through the production cycle (user guide sections 3-10). Owner chose the Later-list order: sales orders (v1.1), then a web front end, then the cloud path. Started v1.1 phase 1 with `product-manager`.
- 2026-11-23 Owner answered Q50-Q57 (#138-#145) and settled the rest in a grilling session (Q58-Q81, #146-#151). Owner approved the v1.1 PRD. Started v1.1 phase 2 with `ux-designer`.
- 2026-11-23 `ux-designer` finished the v1.1 design (62 endpoints, role-based reads, flows, messages; #152-#153). Started v1.1 phase 3 with `tech-lead`.
- 2026-11-24 `tech-lead` finished v1.1 architecture and tasks T-022 to T-032 (#154-#164), checked against a prototype (migration on a 100,000-movement v1 database in 180 ms, one transaction; reports 1-90 ms at PRD volume). Existing suite 1,721/1,721. Waiting on owner approval.
- 2026-11-24 Owner approved v1.1 phase 3. Started T-022.
- 2026-11-24 T-022 approved by `code-reviewer` (hand-edited one-transaction migration verified; comment fixes), committed and pushed. Architecture 3.1 corrected (rolled-back inserts reuse a number on SQLite). Started T-023.
- 2026-11-24 T-023 approved by `code-reviewer` (Seller role, role-based reads on nine v1 endpoints, six-caller role matrix; review tidy-ups), committed and pushed. Started T-024.
- 2026-11-24 T-024 approved by `code-reviewer` (customers; race test verified by mutation; review tidy-ups), committed and pushed. Design 7.2 note corrected for #152. Started T-025.
- 2026-11-24 T-025 approved by `code-reviewer` (create, list and view sales orders; customer race forced both ways; comment fixes), committed and pushed. Started T-026.
- 2026-11-24 T-026 approved by `code-reviewer` (ShippedToCustomer ledger rules, salesOrderNumber on movements and filter, DayRange), committed and pushed. Started T-027.
- 2026-11-24 T-027 approved by `code-reviewer` (ship: all-lines stock check, Warehouse only, both races forced, one clock read), committed and pushed. Started T-028.
- 2026-11-24 T-028 approved by `code-reviewer` after two rounds (cancel; ship-vs-cancel race forced both ways; shared sales test helpers #166; #165), committed and pushed. Started T-029.
- 2026-11-24 T-029 approved by `code-reviewer` (open demand in the stock snapshot; mutation-checked), committed and pushed. Started T-030.
- 2026-11-24 T-030 approved by `code-reviewer` after two rounds (shipped-totals reports; expression-tree helper reverted to plain copies, #167), committed and pushed. Started T-031.
- 2026-11-24 T-031 approved by `code-reviewer` (HTTP-only sales chain, Seller's day, 7 races, performance at v1.1 volume: slowest p95 ~0.1 s; #168), committed and pushed. Review confirmed a performance issue: the sales order detail and ship loads scan every sales order line (fix before release, AsSplitQuery). Started that fix.
- 2026-11-24 Fix approved by `code-reviewer`: sales order detail and ship loads use AsSplitQuery and the index; GET in a read transaction (#169); query-plan regression tests. p95 detail 37→2 ms, ship 92→23 ms. Committed and pushed. Started T-032.
- 2026-11-25 T-032 approved by `code-reviewer` (OpenAPI 62 operations pinned; v1.1 .http walk-through replayed, 83 requests as expected), committed and pushed. v1.1 build phase complete. Disk was full: cleared the git-ignored TestResults build output (7.3 GB). Started v1.1 QA.
- 2026-11-25 Phase 5 QA (v1.1): verdict PASS; 2 acceptance files added (item race, open-demand zero form). BUG-002 (minor, look-alike Unicode names) settled with the owner in a grilling session (Q82-Q86, #170-#172): NFC names, invisible-only names refused, no data migration, fix before release. Fixed for customers, units and items in a shared NameRules helper (#173-#174, U+FFFE refused with 400), approved by `code-reviewer` after two rounds; design and architecture updated; QA re-tested (287 live checks) and closed it. 2,503 tests pass. Next: phase 6.
- 2026-11-25 `security-reviewer` (v1.1): clear to release localhost-only; no critical/high/medium findings; SEC-24..SEC-31 (low/info); 5 phase 7 conditions (report 13.2). Owner questions put in a grilling session.
- 2026-11-25 Owner settled the security questions in a grilling session (Q87-Q90, #175-#178): SEC-24/25 and the stricter SEC-26/29 rules to the Later list; customer change log lines now. T-033 (log who changed a customer, #179) approved by `code-reviewer`, committed and pushed. Phase 6 done. Next: phase 7.
- 2026-11-25 `devops-engineer` (v1.1 release): upgrade and way-back steps in 07-release.md section 6, rehearsed end to end on scratch copies (#180); v1 starts silently on a v1.1 database, so a refuse-unknown-migrations check went on the Later list. Approved by `code-reviewer` after two rounds (the way back swaps the publish folders so the daily start runs v1). Committed locally.
- 2026-11-25 `technical-writer` (v1.1): README, user guide (sales chain sections 15-21, Seller column) and release notes v1.1; every guide PowerShell block run against a throwaway instance. Final security check: release approved for localhost-only v1.1, all five conditions met (F1-F4 wording fixed). Committed locally; waiting on the owner to approve the push.
- 2026-11-26 Owner approved the v1.1 release; release notes dated 2026-11-26. Pushed to main. v1.1 complete.
- 2026-11-26 T-034 (tighter name rules, SEC-25, #176/#181/#182) approved by `code-reviewer` (Default_Ignorable table checked against Unicode 16.0.0; 2,720 tests pass), committed and pushed. Next: user guide and release-notes lines for the new name rules (technical-writer).
- 2026-11-26 `technical-writer`: user guide section 3 and v1.1 release notes describe the T-034 name rules (as part of v1.1, since the owner has not installed it yet). Committed and pushed.
- 2026-11-26 Going-public preparation: `security-reviewer` full-history scan (docs/10-public-readiness.md: no secrets; personal email in old commits kept, #185); owner settled Q91-Q97 (#183-#186); fixes PR-02/03/04/05/07, LICENSE (all rights reserved) and README "About this project" approved by `code-reviewer`, committed and pushed. Waiting on the owner's GitHub steps (review tabs, switch visibility, secret scanning).
- 2026-11-26 Owner upgraded the real instance to v1.1.
- 2026-11-26 Owner turned on GitHub Secret Protection and push protection (#186). Going-public preparation complete.
- 2026-11-27 v1.2 (web front end) phase 1: `product-manager` wrote PRD sections 14-20; owner settled Q98-Q109 in a grilling session (#187-#192) and approved the PRD. Started v1.2 phase 2 with `ux-designer` (with the design-taste-frontend skill).
- 2026-11-27 `ux-designer` finished the v1.2 design (docs/02-design.md sections 11-22, 34 screens, design system, #193-#214) and 8 static mockups in design/mockups/ (no external resources; not browser-checked by the designer, no shell). Owner question Q110 (idle sign-out warning) open.
- 2026-11-27 Owner reviewed the mockups ("looks good"); Q110 idle warning added (#221, AC-34.7a). Designer fixed the id truncation, sidebar height, desktop Menu button and narrow-width overflow (#215-#220); delivery manager confirmed with headless Edge screenshots at 360 and 1280 px. v1.2 phase 2 done. Next: SEC-24 batching task, then phase 3.
- 2026-11-28 T-035 (batch a shipment's movements, SEC-24/US-55) done: StockLedger.AddRangeAsync, covering index IX_Movements_StockSums (migration StockSumsIndex) per tech-lead ruling #223; 500-line ship p95 ~0.45 s quiet, ~0.7 s under load (was ~1.7 s). Approved by `code-reviewer`; 2,733 tests pass. Owner Q111/Q112 to Later (#224). Next: v1.2 phase 3 (tech-lead).
- 2026-11-28 `tech-lead` finished v1.2 phase 3: architecture sections 11-23, tasks T-036 to T-066, React/TypeScript/Vite skeleton served by the API (#225-#245; every npm package at least 14 days old, #245). Re-verified: npm audit 0, typecheck 0, Vitest 32/32, .NET 2,739/2,739. `code-reviewer` approved the skeleton (no must-fix; 2,739/2,739, Vitest 32/32, npm audit 0). Owner approved phase 3, Q113 SaaS to Later (#246), Q114 browser tests in CI on every push (#247), Q115 monthly grouped npm updates (#248); repository now public (#249).
- 2026-11-28 T-036 (serve the front end, A-1) done: one front-end branch (rewrite to /index.html, static files with cache headers, 404 ProblemDetails for missing files), one start-up warning when not built, run.ps1 prints the front-end address, publish without .br/.gz copies (#250-#252). Approved by `code-reviewer` after one fix round; 2,800 tests pass, Vitest 32/32. Handbook now says the repository is public (owner). Started T-037.
- 2026-11-28 T-037 (security headers, CSP with Trusted Types, no CORS; A-2, A-3) done: UseSecurityHeaders first in the pipeline via Response.OnStarting, no Server header, no-store under /api only; Edge renders the app under the CSP and blocks a planted inline script. Tech lead ruled the "ICorsService not registered" check impossible (AddControllers registers it) and replaced it with configuration checks plus a CORS source guard (#253-#256). Approved by `code-reviewer`; 2,822 tests pass, Vitest 32/32. Started T-038.
- 2026-11-28 T-038 (escape HTML characters in JSON output, A-5) done: one shared JavaScriptEncoder.Create(UnicodeRanges.All) on the controllers' and minimal-API JSON options; published run shows the AC-37.1 name with no raw < > & '. UsersTests hash check hardened (base64 + is now escaped). T-037 review nits fixed. Approved by `code-reviewer` after one comment round (#257); 2,828 tests pass, Vitest 32/32. Back-end v1.2 tasks complete. Started T-039.
- 2026-11-28 T-039 (front-end API client: requests, four failure kinds, paging, stock lookup) done; ExactDecimal can now only hold checked digits (phase 3 should-fix). Smoke-tested against a real API on a spare port. Approved by `code-reviewer` (#258, #259); Vitest 107/107, .NET 2,828/2,828. Review nits folded into T-040. Started T-040.
- 2026-11-28 T-040 (formatting and safe text) done: exact-digit number formatting, times in injected zones, SafeText/NameWithId/Quantity with <bdi> and direction-character markers (12 Bidi_Control code points), source guard widened with self-tests; T-039 review nits folded in. Approved by `code-reviewer` after one fix round (#260, #261); Vitest 261/261, .NET 2,828/2,828. Started T-041.
- 2026-11-28 T-041 (session: sign in, sign out, end of a session) done: token in memory only and RFC 6750 characters only; every end drops the token, blanks the page, then replaces the location; safe return-path rule (no other origin, no sign-in, no dot segments); pageshow guard; 401 hook connected at start-up. Smoke-tested in headless Edge against a scratch published API (sign-in, refusal, sign-out, empty storage, no CSP violations). Delivery manager ruled a signed-in arrival at /sign-in goes to /stock (design 12.3). Approved by `code-reviewer` after one fix round (#262, #263); Vitest 360/360, .NET 2,828/2,828. Started T-042.
- 2026-11-29 T-042 (design system, page frame, menu, route table) done: app.css ported from the mockup (panel made scrollable), all 33 routes with roles, menus, titles and parameter checks, frame with skip link, menu panel, footer, Not allowed and Not found, RecordLink, useScreenParams for checked address values. Owner shown Edge screenshots at 1280 and 360 px. Approved by `code-reviewer` after one fix round (#264-#266); Vitest 569/569, .NET 2,828/2,828. Started T-043.
- 2026-11-29 T-043 (list toolkit and the Stock screen) done; thin slice complete: sign-in then Stock against the real API, in the dev server and the published build in headless Edge (AC-38.3 figures, Seller sees the order as text, no CSP violations, no sideways scroll at 1280/768/360). Shared DataTable, FilterBar, CountLine, Pager, PagedList, LoadState, useApiRead. Delivery manager authorised two app.css rules (phone label spoken once, bold lead cell) and src/app test edits (#270); focus goes to the main area after a successful Try again (#271). Owner shown screenshots. Approved by `code-reviewer` after one fix round (#267-#271); Vitest 649/649, .NET 2,828/2,828. Started T-044.
- 2026-11-29 T-044 (end-to-end and accessibility harness) done: Playwright in installed Edge and Chrome (no browser download), axe at four sizes, CSP, console, other-origin and sideways-scroll listeners with self-tests, a test API with a clean environment, temporary database and folders and a generated key (never the owner's data); in test.ps1 and CI. It caught a real F-15 defect (hidden "none" text widened the Stock page at 768 and 640 px), fixed with one authorised app.css rule (#276). Packages @playwright/test 1.65.1, @axe-core/playwright 4.14.0, @types/node 24.19.2 (tech lead #277, Dependabot major ignore). Approved by `code-reviewer` after one fix round (must-fix: a self-test used the owner's data folder as its foreign folder; nothing was ever written there). Vitest 650/650, e2e 32/32, .NET 2,828/2,828. Owner approved logo and brand work (Q116-Q123, #278-#284); skills installed, brand-designer agent created.
- 2026-11-29 CI had been red on every push since T-035 (the delivery manager had not checked runs after pushing; owner installed the GitHub CLI, Q124). Three causes fixed: a real focus race in the phone menu on Back (useLayoutEffect, #286) plus a racy SignInScreen focus check; RequestBodyLimitTests counted start-up logs depending on test order (#287); AC-55 timing on the runner's slow disk (WAL checkpoint), tech-lead ruling to run an untimed checkpoint before each timed ship when GITHUB_ACTIONS=true, same 1 s limit, unchanged on the owner's machine (#288). Approved by `code-reviewer`. Locally: Vitest 650/650, e2e 32/32, .NET 2,828/2,828.
- 2026-11-29 CI green again: run 46232323128 for faf19f1 passed every step in 8 min 24 s (front-end tests 19 s, end-to-end 60 s, .NET 5 min 33 s). The T-044 end-to-end step measured 56-60 s on CI. Brand work (#278) started with `brand-designer`.
- 2026-11-29 Brand work: `brand-designer` wrote docs/brand.md and two rounds of logo concepts. Concept A dropped after a WIPO knockout search found a live same-market mark (#293); round 2's F (Half-lap) chosen after the owner's own WIPO search found only a mark cancelled in 1996 (#294); refined and kit built in design/brand/; owner approved it as the official logo (#296). Registration deferred until sales (#295).
- 2026-11-29 Logo wired in (#297): BrandMark (symbol-small.svg at 20 px) in the header and on sign-in, gradient .mark removed with a no-gradient guard, favicon.ico/svg served from public/ (byte copies guarded by a Vitest test), README lockup with a dark-theme source; favicon allowance #272 removed. Approved by `code-reviewer` after one follow-up round. Vitest 657/657, e2e 42/42, .NET 2,828/2,828. Started T-045.
- 2026-12-05 Ponytail reviewed (owner request): plugin and hooks not installed (#304); ponytail-review (preloaded by code-reviewer) and ponytail-audit installed (#305); developer agents gain the smallest-complete-change order and the shortcut: convention (#306). T-045 re-review resumed after the weekly usage limit.
- 2026-12-05 T-045 (form toolkit and Change password) done: Field, MessageArea, Banner (flash), BusyButton, useSubmit (one request per click or Enter), formChecks (F-7); Change password per design 16.2 ending at sign-in; sign-in switched to the shared pieces; shared e2e helper expectRefusalLogged (#303). Approved by `code-reviewer` after one fix round (#298-#303). Vitest 698/698, e2e 48/48, .NET 2,828/2,828. Started T-046.
- 2026-12-05 T-046 (dialogs, idle warning and idle sign-out) done: native <dialog> with showModal (F-5, busy hold, focus rules, refusal copied on close), wall-clock idle watcher (warning at 14 min, sign-out at 15, visibilitychange gaps), warning drawn by the frame above any dialog. The review caught a real bug: a tap or click on "Stay signed in" fell through to the page behind; fixed by swallowing the press after a pointer close (#310). Playwright fixed at 2 workers like CI (#311). Approved by `code-reviewer` after one fix round (#307-#311). Vitest 745/745, e2e 62/62, .NET 2,828/2,828. Started T-047.
- 2026-12-05 CI red on 5aa3c3b: AC-55 p95 over 1 s from two runner-wide stalls (23 of 25 rounds normal). Tech-lead ruling #312: on GitHub Actions the test asserts p90 (18th of 20) instead of p95; the owner's machine keeps p95. Playwright step ruled out. Approved by `code-reviewer`.
- 2026-12-06 T-047 (picker and Record a receipt) done: shared combobox Picker (F-13 narrowing by name or id, fixed id suffix, only a chosen record sent, direction markers in a chosen name), read-only items/customers/units API files, Record a receipt per design 16.4, Field gains date/multiline/unit. Authorised app.css fix: the listbox scrolls, not its wrapper (axe scrollable-region-focusable, #314). Review caught a chosen bidi name shown reordered (AC-37.3), fixed. Picker in Edge with 501 records: open 33 ms, narrow 24 ms, widen 15 ms. Approved by `code-reviewer` after one fix round (#313, #314). Vitest 784/784, e2e 64/64, .NET 2,828/2,828. Started T-048.
- 2026-12-06 T-048 (Units) done: list with Add unit for Managers, detail with rename (hidden-direction line from the stored name) and delete through the red Dialog; refusals word for word. Review caught a refusal outliving Refresh, fixed with a test. Approved by `code-reviewer` (#315). Vitest 809/809, e2e 66/66, .NET 2,828/2,828. Started T-049.
- 2026-12-06 T-049 (Items) done: list with type filter, shared Add/Edit form (full replacement, unit picker, empty-units sentence, refusal keeps input), detail with delete through the Dialog, hidden-direction lines on name and description; a .back flex spacing bug found in Edge and fixed (other back links checked clean). Approved by `code-reviewer`, no must-fix (#316). Vitest 837/837, e2e 68/68, .NET 2,828/2,828. Started T-050.
- 2026-12-06 T-050 (Recipes) done: recipe panel on a finished product's detail (no request for Seller-only users), Edit recipe with Add line/Remove, refusals under the right line through stable keys, exact amounts; AC-58.6 proven through the API. Line table deferred to T-053 (#318). T-049 follow-ups done. Approved by `code-reviewer`, nits only (#317, #318). Vitest 857/857, e2e 72/72, .NET 2,828/2,828. Started T-051.
- 2026-12-06 T-051 (production orders: list, detail, cancel) done: list with status filter, detail with facts, line blocks (Plan, Estimate, Sent, Result), Above tolerance and n/a, complementary orders, history; F-11 actions via canOpen on the route table; cancel dialog; src/api/productionOrders.ts holds every production-order call for T-052 to T-055. AC-40.5 examples A and B exact from the API's figures. Shared StatusBadge built in src/components (authorised, #320). Approved by `code-reviewer` after one fix round (#319, #320). Vitest 919/919, e2e 74/74, .NET 2,828/2,828. Started T-052.

## Follow-ups to route

- security-reviewer (phase 6): from T-003, 5 wrong passwords can lock any account (a denial of service inherent in AC-01.4; owner may want to revisit). The timing signal and the lost failure counts were fixed in T-003 (decisions #61, #62); re-verify them.
- security-reviewer (phase 6): sign-in has no rate limit; each request costs about 45 ms of CPU. Belongs with the lock-out denial-of-service note.
- Common/ owner (low priority): a JSON number too large for decimal (e.g. 1e30) is reported by the T-001 framework handler as "{path} has the wrong type.", which is slightly misleading; could say it is too large (T-010 review).
- Optional comment (next owner of AdjustmentService.cs): explain why AC-12.6's 400 before AC-12.5's 409 never conflicts with design 2.2 (a finished product can never be an order line).
- T-021 (optional): non-numeric id filters (?itemId=abc on returns, movements, complementary orders) get the framework's "The value 'abc' is not valid."; design-style wording everywhere would need a shared fix (see the earlier PascalCase binding note).
- Optional test chore (later): the suite takes ~1.5-2 min on this machine; ~175 per-test factories each migrate a fresh database (~450 ms). Starting from a pre-migrated database copy in TestApiFactory (~230 ms) would cut that, with an opt-out for start-up/migration tests (T-020 measurement).
- backend-developer (later tidy, not v1): UserService and PasswordService log inside the write transaction just before commit (other services log after commit); a failed commit could leave a log line for an unsaved change. Recorded in architecture 6 (tech-lead clean-up).
- security-reviewer (phase 6): from QA, item names accept a tab and a NUL character; HTML-like text is returned unescaped in JSON (application/json). PRD forbids neither; judge the risk. Also: writes under many parallel clients at full volume were not load-tested (SQLite serialises writers, architecture risk 3).
- Cosmetic (later): GET /production-orders/99999999999 (beyond int range) returns 404 "No endpoint matches this path." instead of "Order #... not found." (QA note).
- Optional comment nits (later, from the comment-tidy review): CheckLineCount remarks also cite #123; RequestTimeoutMessage and UnreadableBodyMessage cite #124; RequestBodyLimitTests comment says TestOutputHelper (not TestContext.Current) is null outside a test; TooManyRolesMessage points to design 7.2.
- Optional script nits (later): Test-FileInUse description says the lock check fails "exactly when the API is running" (not true when idle); 07-release section 10 row could mention a running build of the API project matching the process check.
- backend-developer (Later, SEC-22): move the signing-key rule into the API's start-up checks (StartupChecks.CheckSettings): characters A-Z a-z 0-9 + / = - _, at least 43 characters, at least 10 different; keep run.ps1's check in step; tests for the banner, a repeated letter and a generated key.
- technical-writer / T-032 (v1.1): docs/08-user-guide.md:158 and InventoryTracker.Api.http:154 still use the v1 item-in-use wording; the message now includes "sales order lines".
- After v1.1 (owner, 2026-11-24): prepare the repo for going public: full-history secret scan (security-reviewer), LICENSE (owner to choose; suggested "all rights reserved", view for evaluation only), README "About this project" (AI-team approach, stated honestly), and GitHub's private-email setting. The owner changes visibility.
- Later tidy (T-027 review nit): the stem "Not enough stock: {item} in {location} has {n} {unit}" exists in both StockLedger.InsufficientStockMessage and ShipSalesOrderService; a shared stem helper in StockLedger would give one source.
- Test chore (later): the performance timing loop exists in four test files (MovementsTests, StockTests, Acceptance/PerformanceAcceptanceTests, SalesPerformanceTests); one shared Infrastructure helper (#101).
- Later sweep: the v1 write-path loads with Include chains (ComplementaryOrderService, ComplementarySendService, RequestComplementaryOrderService, CancelOrderService, CompleteOrderService, SendOrderService) have the same single-query shape as the sales order detail; add AsSplitQuery (lower impact: small line tables).
- technical-writer (v1.1 release): README's .env section lists five names; add SAMPLE_SELLER_PASSWORD and the Seller walk-through (sections 12-17).
- Test tidy (later, not v1): third copy of the 100,000-movement volume seed in Acceptance/PerformanceAcceptanceTests; private AdjustAsync in StockZeroForms/NotificationEvents acceptance tests duplicates ScenarioApi.AdjustAsync; fold into OrderFlow/Seed (BUG-001 review).
- technical-writer (v1.1 release, #172): release notes must say names stored before v1.1 are not rewritten; a name stored in decomposed form can gain one look-alike twin (QA, BUG-002 re-test).
- Optional comment nit (later, BUG-002 review): NameNormalizer.Normalize remarks could say it throws ArgumentException on U+FFFE (#174), so request input must go through NameRules first.
- security-reviewer (v1.1 phase 6): names made only of U+3164 (Hangul filler), U+2800, U+FFFF or U+FDD0 are accepted and can look blank (#173/#174 allow them); judge the risk.
- Optional comment nit (later, T-033 review): CustomerService DeactivateAsync, ReactivateAsync and DeleteAsync could document userId with <param> tags, as UpdateAsync does.
- security-reviewer (next review): SEC-26 in docs/06-security-review.md is still marked open; its log-line part was done in T-033 (#177, #179), the "last changed by" columns are on the Later list.
- Practice note for every agent doing scratch runs: redirecting LOCALAPPDATA does not isolate ASP.NET Core DataProtection; the API still reads the owner's %LOCALAPPDATA%\ASP.NET\DataProtection-Keys (read only so far, no product use of the keys). Until the key-folder setting on the Later list exists, accept it; never write or delete there.
- tech-lead (when the web front end or cloud path is planned): add explicit DataProtection configuration to the requirements (final v1.1 security check; PRD Later list).
- security-reviewer (next review): mark SEC-25 fixed by T-034 (#176, #181, #182) in docs/06-security-review.md; spacing marks (Mc) at the start of a name are still accepted, look-alikes from other scripts are left to the front end (SEC-27).
- tech-lead (v1.2 phase 3), from the design: live stock per line (avoid one GET /stock/{id} per line on 500-line forms); build quantity JSON from the typed digits (no JS number rounding); stacked phone tables need ARIA table roles or a list rendering.
- product-manager (optional): review the few front-end-owned messages in design section 18 (e.g. "Materials can be sent only while the order is Created.").
- qa-engineer (v1.2): identity and Sign out move into the menu below 1024 px (#196).
- qa-engineer (v1.2): docs/05-test-plan.md still says eight movement indexes and 11 UpgradeTests; now nine and 12 (T-035). Watch the first CI run after T-035 for the AC-55 timing test on the 2-core runner (#223 (f)).
- technical-writer (v1.2 release): the first v1.2 start applies the StockSumsIndex migration; repeat "back up before the first start".
- technical-writer (v1.2 release): the repository is public, so `docs/07-release.md` section 4 "Minutes" (Windows minutes count double, 2,000 free private minutes) is outdated: standard runners are free for public repositories (#249). README still quotes 2,720 tests.
- frontend-developer (T-039): `ExactDecimal.fromCheckedDigits` in `src/api/json.ts` is public, so unchecked text can become an ExactDecimal; its comment claims it is used only by parseTypedDecimal. Make it module-private or have it check the digits (phase 3 review, should-fix 2).
- frontend-developer (T-040 or T-041): the source guard `src/guards.test.ts` misses `setHTMLUnsafe`, `parseHTMLUnsafe`, `Function(` without `new`, and string `setTimeout`/`setInterval`; add a self-test that each pattern matches a sample (phase 3 review, should-fix 1; #241).
- T-036 owner: in FrontEndSetup check `IsScreenAddress` before the disk lookup; consider serving the page through the static-file step (rewrite to /index.html) for Content-Length and ETag; decide how to handle ASP.NET Core's own "WebRootPath was not found" warning next to the planned one.
- technical-writer (v1.2 release): `ci.yml` comment and architecture risk 10 still say the repository is private (#249); `publish.ps1` never clears old `assets/` files from the output folder, worth one sentence in 07-release.
- Dependabot (owner, optional later): the npm group also takes major updates, so a breaking major could hold back a month's patches; `update-types: [minor, patch]` would split majors out at the cost of more pull requests (#248).
- qa-engineer (v1.2, architecture risk 23.5): UnknownPathAcceptanceTests changed on purpose in T-036: GET / and GET /nope answer the page when the front end is built; the with-token contrast row is now /api/v1/nope; with a front end built, a missing file outside the API paths (/favicon.ico, /assets/missing.js) is 404 without a token. If wwwroot is absent at start-up, a later build is served only after a restart.
- tech-lead (wording): T-036's Touches list left out InventoryTracker.Api.csproj (CompressionEnabled, #252).
- product-manager (v1.2, not urgent): AC-37.6 says the security headers are on "every response"; answers Kestrel sends before the app runs (a malformed request's bare 400) cannot carry them (#255, architecture 14 "Known limit of A-2"). A short PRD note would stop QA reading it as a failure. Not a scope change.
- backend-developer (T-038, which touches the pipeline): T-037 review nits: Program.cs comment cites #227 for "the very first step" (should be architecture 14 / #228); SecurityHeadersTests `/health` assertion `NotEqual("no-store")` would pass with no cache header at all, assert the actual `no-store, no-cache`.
- tech-lead (wording): decision #256 says an inline UseCors for another origin passes every other test; the preflight test catches it when UseCors sits before authentication (its usual place). A hand-written Access-Control-* header passes all but the guard, so the guard stays.
- security-reviewer (v1.2 phase 6): on .NET 10 the JSON encoder writes format and direction characters (U+202E, U+200E, U+061C, U+2066, U+200B) raw; only space separators, line separators, BOM, private-use, unassigned and controls are escaped (#257). AC-37.9 does not ask for them; names refuse them only at the start or end (T-034). Judge whether mid-text direction controls in names or notes matter for the web front end.
- tech-lead (wording): architecture 14 / #230 say no existing test compares raw text with the escaped characters; UsersTests' hash-absence check was silently weakened by the + escape (fixed in T-038).
- next owner of Common/Json/JsonEscaping.cs (cosmetic): rejoin the early line break at lines 29-30.
- tech-lead (wording): architecture 16 says AbortSignal.timeout(30000); the code uses AbortController plus setTimeout so fake timers can test it (#258a). Update the text.
- frontend-developer (T-041): register the session hook at start-up (until then a 401 not-authenticated becomes session-ended with nothing ending the session); the onNotAuthenticated handler must be safe to repeat and must never throw (an exception would escape apiRequest).
- tech-lead (wording): T-040 in docs/04-tasks.md says "13 code points"; AC-37.3, design 12.8 and architecture 18 list 12 (Unicode Bidi_Control), confirmed by `code-reviewer` (#260(a)). Correct it before T-066.
- frontend-developer (T-042, adds src/styles/app.css; delivery manager widens T-042's Touches to include vite.config.ts for this line): in the same change add `test: { css: { include: [/\.css/] } }` to the `test` block of `vite.config.ts` (not `/\.css$/`, which misses the ?raw query); otherwise the guard's every-file-has-text check fails by design and CSS is not scanned for direction characters (#261(b)).
- next owner of session/signInAddress.ts (comment wording): line 89 and #263(b) say "/..//evil.example" becomes another site; a browser keeps the host (http://localhost:<port>//evil.example), it would only become another site if reused as an address.
- frontend-developer (T-042): keep the startSession() call before the first draw in main.tsx (main.test.tsx pins it); T-042 owns document titles from now (app/documentTitle.ts).
- delivery manager (T-046 brief): T-046's dialog needs app.css changes (the mockup's `.backdrop:target` rules; native <dialog> resets and ::backdrop); widen T-046's Touches to src/styles/app.css when briefing it.
- ux-designer (v1.2, small): from T-042: tr.row:hover uses #faf9f6 rather than a token (--surface-sunk?); .close:hover uses an rgba ink tint; the mark uses linear-gradient fills (design 17.1 says no gradients); seven titles that need the record's name show address-based words until it loads (#264 a); after moving between screens focus stays on the clicked link, so screen-reader users are not told the screen changed (accessibility follow-up).
- frontend-developer (next task touching src/app/, nits from the T-042 re-review): screenGate.test.tsx:64,75 waits 50 ms of real time needlessly; Menu.tsx:41 one over-long comment line.
- frontend-developer (T-064/T-065, screens/users/UserScreen.tsx): the comment's "012" example does not fit a user id (a GUID).
- owner of src/api/http.ts (later, optional): apiRequest takes no cancel signal, so an outdated read runs to the end and its answer is ignored (harmless for GET).
- tech-lead (dev setup, small): the vite dev proxy is fixed to port 5133, the owner's real API port; developers checking `npm run dev` against a scratch API need a scratch config. Consider an environment variable for the proxy target.
- product-manager (v1.2 scope, owner-approved #278-#283): add the official logo and brand file to the PRD v1.2 part, and "choose a real brand name" to the Later list (#282).
- delivery manager: after T-044, run `brand-designer` (concepts, owner checkpoint, kit), then a frontend task to wire the logo into header, favicon, sign-in and README (#283); the favicon allowance #272 then goes.
- tech-lead or backend-developer (from the T-044 review): with `scripts\test.ps1 -ArtifactsPath` outside the repository, 11 .NET tests fail because they find the repository root by walking up from the test assembly (SecretsConfigurationAcceptanceTests, SecurityHeadersTests, OpenApiTests, CalculationsPurityTests). Inside the repository (the documented TestResults\my-art) it works. Fix the root lookup or document the limit in test.ps1's help.
- frontend-developer (next task touching src/app, comment wording from the CI-fix review): Frame.tsx:61-62 say "after React has put the change into the page (panel displayed, header no longer inert)"; Frame.test.tsx:214-215 say the MutationObserver callback is a microtask that runs after React's commit and layout effects and before any later task, which is why the test is deterministic.
- ux-designer (small, from the brand work): design 12.2 and 16.1 name the logo file (symbol-small.svg at 20 px); design 17 notes the logo's green exception (#291); correct the 17.1 contrast figures (--muted 6.42/5.88/5.48:1, --done-ink 6.95:1).
- tech-lead (from the logo review): architecture 12 should list src/InventoryTracker.Web/public/ (tab icons only, byte copies of design/brand/web/, guarded by a test); architecture 13's table still uses /favicon.ico as its example of a missing file.
- technical-writer (v1.2 release): README heading and the "Version 1.1 is an API only" text are out of date now that there is a front end.
- delivery manager (before v1.2 phase 5 QA): run the ponytail-audit skill once over the whole repository (#305); route findings like a review.
- frontend-developer (next owner of src/app/, low priority, maybe T-066): drop any banner flash not handed to the new path (e.g. an effect in ScreenGate), closing the Not allowed/Not found stale-banner gap (#300).
- code-reviewer (T-047 onward): check every screen that shows a banner calls useBanner in its top component, unconditionally, before any early return (#300).
- ux-designer (small): design 19's "Tab and Shift+Tab stay on it" for the idle warning conflicts with AC-34.7a and design 12.3 (any key closes it); reword design 19 (#308 c).
- qa-engineer (v1.2, T-048 onward): show once in Edge that Escape and the browser's own dialog close request are held while a dialog's request runs (jsdom cannot fire cancel).
- frontend-developer (next task touching e2e/idle.spec.ts, nit): make the tap test pause about 100 ms between touch start and end (CDP Input.dispatchTouchEvent) so it catches the click-through bug on its own.
- backend-developer or tech-lead (cosmetic): SalesPerformanceTests.cs lines 136 and 183 were appended to rather than re-wrapped (about 152 characters); re-wrap to about 120.
- owner (information, given 2026-12-05): from a UTC+09:00 machine, receipts recorded between local midnight and 09:00 default to a date the API refuses as later than UTC today (PRD row 85, accepted); US/Mexico users are unaffected. Raise as a question only if the owner wants it changed.
- ux-designer or qa-engineer (design question, low priority): inside an edit field the browser obeys a direction character ("Milk"+U+202E+"gnp" draws as "Milkpng"); design 12.8 relies on the warning line under the field. Consider whether a stronger cue is wanted.
- frontend-developer (later, src/components/useApiRead): a reload requested while a read is still running is ignored (shortcut: in UnitsScreen.tsx); fix in useApiRead when that file is next touched.
- frontend-developer or tech-lead (T-066): ItemsScreen repeats StockScreen's private type words, filter options and type check; make one shared helper.
- frontend-developer (T-053, decision #318): add Picker labelledBy (no visible label) and a stylesheet rule so an open picker list escapes a line table's frame; build Send materials' lines as the design 20.3 table; switch Edit recipe (RecipeForm.tsx) to the same table; T-062 reuses it.
- frontend-developer (T-066 or next touch of screens/items, nits from the T-050 review): test that the item detail's Refresh stays busy while the recipe reloads; optionally test lines added during an in-flight recipe save.
- frontend-developer (T-053 or T-066): src/api/http.ts fieldErrors comment says the position map is used by every form but one; RecipeForm is a second caller using it for stable keys. Update the comment.
- delivery manager (T-053 and T-054 briefs): their e2e specs must send an order, and only one order may be in production (AC-15.10) while Edge and Chrome run at the same time against one API; plan serial running or one browser project for that pair.
- frontend-developer (T-056): import the ComplementaryOrder type from src/api/productionOrders.ts (#319 a) rather than declaring it again; use the shared StatusBadge.
- ux-designer or owner of app.css (small): .line__name (an h3 on the order detail) renders at the browser default 18.72 px, above the 18 px h2; add font-size: inherit. At 768 px the 7-column orders list scrolls inside its frame (design 20.6 says it fits).
