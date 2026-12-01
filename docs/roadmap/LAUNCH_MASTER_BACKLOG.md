# 🚀 Launch Master Backlog & Governance Matrix

**Repository**: `AstroEngine` (MyMomentOclock) | **Branch**: `astra`  
**Last Updated**: `2026-12-01`  
**Authoritative Gate**: [`docs/remediation/PHASE1_FINAL_RELEASE_GATE.md`](../remediation/PHASE1_FINAL_RELEASE_GATE.md) (`release_authorized: false` for public personalized API unlock)

---

## 🎯 Launch Surface Status Matrix

| Feature ID | Capability | Actual Implementation | Code Reference | Release Status |
|---|---|---|---|---|
| **FEATURE-1** | **Universal Panchang & Daily Timing Windows (Day, Week, Month, Year)** | Pure MIT TypeScript ephemeris (`VSOP87` Sun + `60-term Meeus Ch. 47` Moon + IERS $\Delta T$), `-50'` refraction, elevation dip, polar window suppression | `src/engine/planetaryEphemeris.ts`, `src/engine/zeroCostAstroEngine.ts`, `src/components/AuspiciousMasterHub.tsx` | **Validated in CI** (Rulebook provisional pending Jyotishi sign-off) |
| **FEATURE-2** | **Universal City Mode (Zero Birth Details Required)** | Macrocosmic Panchang, Kaala, Choghadiya & Hora evaluation in target city's IANA timezone | `src/engine/scoringEngine.ts`, `src/components/AuspiciousMasterHub.tsx` | **Ready (Client Preview)** |
| **FEATURE-3** | **Authoritative Personalized Timing API (`POST /api/v1/timing/daily`)** | Real Panchang + Hora + Choghadiya + Natal Tara Bala intersection behind fail-closed two-stage gate | `server/dailyTimingEngine.ts`, `server/timingBoundary.ts` | **HELD (`HTTP 503`, `release_authorized: false`)** |
| **FEATURE-4** | **Deterministic Activity Scanner & Shastric Mitigations** | Client-side deterministic Muhurat scanner & classical Upaya reference (no external LLM calls; `/api/astro/stream-reading` returns `503`) | `src/engine/aiNarrativeEngine.ts`, `src/engine/remedialLifestyleEngine.ts` | **Ready (Client Preview)** |
| **FEATURE-5** | **Payments, BTR/Dasha, Graph Hydration & Cloud Profiles** | Fail-closed boundaries returning `HTTP 503` without fabricating scores or entitlements | `server.ts`, `server/paymentBoundary.ts` | **Safely Disabled (`503`)** |

---

## ⚠️ Remaining Non-Code Pre-Launch Actions (Owner Sign-Off)

1. **Human Jyotishi Rulebook Sign-Off (`CORE_P0_02_RULE_SIGN_OFF`)**: Review and sign off [`docs/CORE_P0_02_RULE_MATRIX_AND_DRIK_CROSSCHECK.md`](../CORE_P0_02_RULE_MATRIX_AND_DRIK_CROSSCHECK.md) before unlocking personalized scoring (`TIMING_RELEASE_AUTHORIZED=true`).
2. **Ephemeris Distribution Choice**: Keep the MIT-only Node/React engine for zero licensing cost, **or** purchase a Swiss Ephemeris commercial license before deploying the optional Go CFFI container.
3. **Production Hosting & External Providers**: Free-tier containers (`render.yaml` `plan: free`) spin down when idle; upgrade to a paid instance for 24/7 zero-cold-start uptime, and supply real payment/identity credentials before enabling checkout.
