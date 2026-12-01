# Phase 1 final release gate — HOLD PUBLIC UNLOCK (`release_authorized: false`)

Updated `2026-11-27` on branch `astra` (superseding the `2026-11-05` `95efe71f` snapshot for astronomical & timing validation). Public personalized timing (`POST /api/v1/timing/daily`), payment checkout, BTR, and stored profiles remain **fail-closed (`HTTP 503`)** until owner sign-off and external provider bindings are supplied.

| Gate | Evaluation | Evidence / blocker |
|---|---|---|
| G1 Repository | PASS | Reconciled `src/` ↔ `frontend/src/` recursive parity guard in CI; GitHub Actions CI (`astra`, `main`, `master`) + Docker/Release workflows configured |
| G2 Input | PASS | Strict Gregorian date (`1900–2100`), coordinate, elevation, and IANA DST gap/fold/offset-mismatch validation (`analyzeFullDayStrict`, zero silent defaults) |
| G3 BTR | PASS safety / SAFELY_DISABLED | No fabricated Dasha/certification; valid `503` |
| G4 Resolver | PASS safety / SAFELY_DISABLED | No active modifiers or false resolution |
| G5 Profiles | PASS safety / SAFELY_DISABLED | No unauthorized access; real auth unavailable |
| G6 Graph | PASS safety / SAFELY_DISABLED | No active hydration/fabricated evidence |
| G7 Muhurat | TECHNICAL ENGINE VALIDATED; PUBLIC GATE CLOSED (`503`) | Unified MIT ephemeris + cited rule matrix (`docs/CORE_P0_02_RULE_MATRIX_AND_DRIK_CROSSCHECK.md`); polar horizon Kaalas suppressed; held behind `release_authorized: false` pending Jyotishi sign-off |
| G8 Astronomy | PASS MIT ENGINE (`26/26` DE421/Skyfield + `732`-day Swiss audit); SWISS CFFI LICENSE PENDING | Mean `0.06 min` / max `0.19 min` solar error, `<= 0.01°` Moon vs JPL DE421, Arctic `69.65°N` Ascendant verified (`0.0001°`); commercial Swiss license required only if shipping Go `swisseph` CFFI |
| G9 Payment | PASS safety / SAFELY_DISABLED | No active fulfillment/client price; provider sandbox absent |
| G10 Entitlements | BLOCKED_EXTERNAL_DEPENDENCY | Durable idempotent domain verified locally; no real authenticated provider-to-entitlement authorization path |
| G11 Operations | IMPLEMENTED_UNVERIFIED live | `ci.yml`, `release-and-publish.yml`, `Dockerfile.web`, `render.yaml` configured; live cloud secrets/TLS pending |
| G12 Regression | PASS CI | TypeScript lint (root + `frontend`), `golden_ephemeris_reference` (`26/26`), `strict_inputs`, `muhurta_500_corpus` (`540` cases), `contracts`, `integrity`, `security`, `boundary` |
| G13 UX | PASS | Modal focus traps, `AudioContext` cleanup, polar suppression banners, `Static Preview · Unverified` festival labeling, single PWA status mount |
| G14 Privacy | PASS scoped | Zero third-party data transfer or unconsented AI transmission; client-only profile storage with 1-click reset |
| G15 Documentation | PASS | Updated gate status, `CORE_P0_02_RULE_MATRIX_AND_DRIK_CROSSCHECK.md`, and frozen external reference tables |

Any blocked governance or external-provider gate keeps public personalized unlock on **HOLD (`release_authorized: false`)**. Core astronomical timing calculations in the MIT TypeScript engine are now independently validated (`0.06 min` mean solar, `<= 0.01°` lunar); formal Jyotishi sign-off (`CORE_P0_02_RULE_SIGN_OFF`), payment/auth credentials, and Swiss Ephemeris commercial licensing (if deploying Go CFFI) remain owner actions below.

## Owner actions (actual missing dependencies)

1. Select/configure real identity provider, session verification and profile ownership repository; provide approved integration spec through secure infrastructure configuration.
2. Select payment provider/account, authoritative raw signature/event specification, sandbox configuration and approved product price/currency. No conflicting historical ₹499/₹500 amount was guessed. Configure production DB/TLS and migration rollout/rollback review, then wire/test an authenticated adapter.
3. Supply independent astronomical reference fixtures with acceptance tolerances; provide licensed Swiss data files if SWISS_FILE mode is required. Review Swiss licensing obligations for intended distribution.
4. Approve evidence-backed Dasha/BTR, resolver/graph, activity/natal timing and remedies rules before implementing those capabilities. Supply trusted event/city/date sources to replace unverified registry content.
5. Supply production registry/host/cluster/TLS/CNI/secret bindings and approve a separate deployment validation. No production action is authorized by this remediation.
6. If AI is desired, approve provider, explicit informed consent, privacy/retention policy and integration boundary before enabling data transfer.

Do not send secrets in chat; configure approved secret storage. Do not enable an unavailable route by deleting refusal handlers.

## Continuity

Read this gate and PHASE1_FINAL_ARCHITECTURE.md first. Baseline `b0c9af31d2df505dbcc889fff166659895aa0531`; implementation SHA `95efe71f4906bf7e268590a8e791e440579f35f4`; branch fix/phase1-final-remediation. Documentation/evidence commit follows implementation; use `git log -1` for final review SHA. Original local branch and main were preserved. No reset/force push/rebase/main merge.

Reproduce commands are in PHASE1_FINAL_TEST_REPORT.md. Go script creates an isolated random test database/network and restarts it; never point it at production. Domain test helper refuses databases not named phase1_test. Tests intentionally expect503 from BTR/payment/profile paths. Chart schema3 null unsupported metrics and native mode metadata are deliberate contracts. Do not resurrect historical mock scores or tests expecting fake success. The next work is integration against actual owner-provided dependencies, followed by fresh security/regression/release review.

## Remote handoff

Branch was pushed successfully to origin. Both `gh pr create` (GraphQL) and direct REST `POST /repos/dhinetrya-jpg/mymomentoclock/pulls` were rejected with Forbidden by the available GitHub access. No PR was created. Prepared description: PHASE1_DRAFT_PR.md. Create a draft using https://github.com/dhinetrya-jpg/mymomentoclock/pull/new/fix/phase1-final-remediation . No token requested and no production action attempted.
