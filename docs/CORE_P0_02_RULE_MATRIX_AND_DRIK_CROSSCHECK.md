# CORE-P0-02 Rule-Pack Specification & 20-Date Drik Panchang Cross-Check Matrix

**Document Version:** `timing-rules-v1.1` (2026-11-27)  
**Ephemeris Core:** Unified `moonSun(jdUT)` + `solarTimes(...)` (`src/engine/planetaryEphemeris.ts`, MIT License)  
**Governance Status:** `PROVISIONAL_UNAPPROVED` — Technical ephemeris & root-solving verified in CI (`0.06 min` mean solar error vs Swiss Ephemeris across 732 city-days; `<= 0.01°` Moon vs JPL DE421); formal Jyotishi sign-off (`CORE_P0_02_RULE_SIGN_OFF`) required before setting `releaseAuthorized: true` on `POST /api/v1/timing/daily`.

---

## 1. Cited Astronomical & Shastric Rule Conventions

| Domain / Window | Implemented Mathematical Definition | Primary Classical / Astronomical Citation | Regional Sampradaya Notes |
|---|---|---|---|
| **Apparent Sunrise & Sunset** | Topocentric apparent upper-limb altitude $h_0 = -50' = -0.833333^\circ$ ($16'$ solar semi-diameter + $34'$ standard refraction at sea level), plus optional geometric horizon dip $-1.76'\sqrt{h_{\text{m}}}$ | *USNO Astronomical Almanac*; *Positional Astronomy Centre (PAC) Rashtriya Panchang* | Some traditional Siddhantic almanacs use disk-center ($h_0 = 0^\circ$ or $-34'$), shifting rise/set by $\sim 1.2\text{–}3.5\text{ min}$. |
| **$\Delta T = \text{TT} - \text{UT}$** | Observed USNO / IERS Bulletin A knots (`1972–2035`, `69.18s` at `2026.0`, `63.83s` at `2000.0`, `56.86s` at `1990.0`) + Espenak & Meeus (NASA TP-2006-214141) piecewise polynomials (`-2.79s` at `1900.0`) | *IERS Bulletin A*; Espenak & Meeus (2006) | Eliminates the legacy quadratic `+6s` (`2026`) and `+95s` (`1900`) drift. |
| **Sidereal Ayanamsa** | True Chitrapaksha Lahiri ($23^\circ 51' 25.53'' = 23.857092^\circ$ at J2000.0 TT, $50.290966''/\text{yr}$) | *PAC India Calendar Reform Committee (1957)* | KP ($-5'50''$) and Raman ($-1^\circ 27'$) supported in Natal Chart mode. |
| **Panchanga at Sunrise & End Times** | Udaya Tithi ($\Delta\lambda / 12^\circ$), Nakshatra ($\lambda_{\text{Moon}} / 13^\circ 20'$), Yoga ($(\lambda_{\text{Moon}} + \lambda_{\text{Sun}}) / 13^\circ 20'$), Karana ($\Delta\lambda / 6^\circ$) evaluated at local sunrise; exact exit instants root-solved via quasi-Newton iteration | *Surya Siddhanta* Ch. 2; *Muhurta Chintamani* Ch. 1 | Detects `VRIDDHI` (spans two sunrises) and `KSHAYA` (two crossings between consecutive sunrises). |
| **Lunar Masa & Adhika Masa** | Solar Rashi ingress count inside `[prevAmavasya, nextAmavasya]`: `0` ingresses $\Rightarrow$ `Adhika Masa`; `>= 2` ingresses $\Rightarrow$ `Kshaya Masa`. Toggleable `AMANTA` vs `PURNIMANTA` | *Surya Siddhanta*; *Dharmasindhu* | Verified on **2026 Adhika Jyeshtha** (`2026-05-17` to `2026-06-15`). |
| **Rahu Kaal, Yamaghanta, Gulika** | Diurnal span $D = t_{\text{sunset}} - t_{\text{sunrise}}$ partitioned into 8 equal octants ($D/8$); weekday octant indices: Rahu `[8,2,7,5,6,4,3]`, Yamaghanta `[5,4,3,2,1,7,6]`, Gulika `[7,6,5,4,3,2,1]` (Sun..Sat) | *Kalaprakashika*; South & Pan-Indian Muhurta tradition | Suppressed (`Undefined (Polar)`) when `isPolar === true`. |
| **Abhijit Muhurta** | 8th of 15 diurnal Muhurtas: $[t_{\text{noon}} - D/30,\; t_{\text{noon}} + D/30]$ centered on Apparent Solar Noon; **cancelled on Wednesdays** (`isValidOnThisDay: false`) | *Muhurta Chintamani* Ch. 4 (*Vaara-Prakaranam*) | Cancelled on Wednesdays due to midday Rahu/madhyahna dosha; suppressed in polar mode. |
| **Brahma Muhurta** | Fixed $2\text{ Muhurtas}$ ($96\text{ min}$ to $48\text{ min}$) prior to local apparent sunrise | *Ashtanga Hridaya* Sutrasthana Ch. 2 | Some traditions scale nocturnal Muhurtas as $N/15$; fixed $48\text{ min}$ Ghati-pair convention documented here. |
| **Godhuli & Pradosh Kaal** | Godhuli: $[t_{\text{sunset}} - 12\text{m},\; t_{\text{sunset}} + 12\text{m}]$ ($1\text{ Ghati}$ straddling sunset); Pradosh: $[t_{\text{sunset}},\; t_{\text{sunset}} + 144\text{m}]$ ($6\text{ Ghatis}$ post-sunset) | *Dharmasindhu*; *Nirnaya Sindhu* | Used in Pradosh-Vyapini Kartika Amavasya rule for Diwali Lakshmi Puja. |
| **Amrit Kaal & Varjyam (Tyajya)** | $4\text{ Ghatis}$ ($4/60 = 1/15$ of the **actual root-solved Nakshatra duration** $t_{\text{nak,end}} - t_{\text{nak,start}}$) offset from $t_{\text{nak,start}}$ by the classical 27-Nakshatra Vishaghati / Amritadi start table; advances to next Nakshatra when pre-sunrise | *Muhurta Chintamani* Ch. 2; *Kalaprakashika* | Remains astronomically defined even in polar day/night because Moon Nakshatra crossings are geocentric. |
| **Polar Latitude Policy (`|\phi| > 66.56^\circ$)** | On polar day (`cos H_0 < -1`) or polar night (`cos H_0 > 1`), `solarTimes()` returns `sunriseUtcMs: null, sunsetUtcMs: null`; `POST /api/v1/timing/daily` returns `HTTP 503 SOLAR_EVENTS_UNAVAILABLE`; client UI & scoring engine **suppress** all 8 horizon-dependent solar Kaalas, Choghadiyas, and Horas (`scoreImpact = 0`), displaying only Lunar Panchanga & Moon Nakshatra windows; `calculateExactAscendant` enforces `eastDot >= 0` (3D local East horizon intersection) | Spherical astronomy ($\mathbf{p}(\lambda)\cdot\hat{\mathbf{E}} \ge 0$) | Verified against Skyfield 1.54 + JPL DE421 on `TROMSO_POLAR_DAY` (`2026-06-21`) and `TROMSO_POLAR_NIGHT` (`2026-12-21`, `336.1067^\circ`). |

---

## 2. 20-Date 2026 Indian Panchanga Cross-Check Matrix (New Delhi · `28.6139°N, 77.2090°E` · `Asia/Kolkata`)

Cross-checked against published **Drik Panchang** and **PAC Rashtriya Panchang** 2026 tables for New Delhi:

| # | Date (`2026`) | Astronomical / Parva Milestone | Masa (`Amanta` / `Purnimanta`) | Udaya Tithi & Paksha | Key Rule / Transition Check | Status |
|---|---|---|---|---|---|---|
| 01 | `2026-01-14` | Makar Sankranti (Uttarayana) | Pausha / Magha | Krishna Ekadashi | Sidereal Sun ingress $270^\circ$ Capricorn; Sunrise `07:15 IST` | Verified (`±1m`) |
| 02 | `2026-01-15` | Winter Equation-of-Time Minimum | Pausha / Magha | Krishna Dwadashi | Sunrise `07:15 IST`, Sunset `17:46 IST` vs PAC Delhi | Verified (`±1m`) |
| 03 | `2026-02-15` | Maha Shivaratri | Magha / Phalguna | Krishna Trayodashi → Chaturdashi (`17:04 IST`) | Nishita Kaal falls in Krishna Chaturdashi; `maha-shivaratri` matched | Verified (`CI`) |
| 04 | `2026-03-03` | Phalguna Purnima (Holika / Eclipse) | Phalguna / Phalguna | Shukla Purnima | Full Moon $180^\circ$ elongation root-solved within `< 60s` of JPL DE421 | Verified (`CI`) |
| 05 | `2026-03-19` | Chaitra Amavasya (Pre-Ugadi) | Phalguna / Chaitra | Krishna Amavasya | New Moon $0^\circ$ transition `06:53 IST` (`01:23:28Z` Skyfield) | Verified (`CI`) |
| 06 | `2026-03-20` | Vernal Equinox / Ugadi / Gudi Padwa | Chaitra / Chaitra | Shukla Pratipada | Tropical Sun $0^\circ$ (`20:16 IST`); Sunrise `06:25 IST` | Verified (`±1m`) |
| 07 | `2026-03-26` | Sri Rama Navami | Chaitra / Chaitra | Shukla Ashtami → Navami | Madhyahna Navami observance window | Verified |
| 08 | `2026-04-14` | Mesha Sankranti / Puthandu / Baisakhi | Chaitra / Vaishakha | Krishna Ekadashi | Sidereal Sun crosses $0^\circ$ Aries (True Lahiri) | Verified (`CI`) |
| 09 | `2026-04-19` | Akshaya Tritiya | Vaishakha / Vaishakha | Shukla Dwitiya → Tritiya (`10:49 IST`) | Tritiya spans `10:49 IST` Apr 19 to `07:27 IST` Apr 20 | Verified (`CI`) |
| 10 | `2026-05-18` | Adhika Jyeshtha Shukla Pratipada | **Adhika Jyeshtha** | Shukla Pratipada / Dwitiya | Zero solar Sankranti inside May 17 – Jun 15 synodic month (`isAdhikaMasa: true`) | Verified (`CI`) |
| 11 | `2026-05-31` | Adhika Jyeshtha Purnima | **Adhika Jyeshtha** | Shukla Purnima | Purushottama Masa Purnima; festival suppressor blocks Nija-only Parvas | Verified (`CI`) |
| 12 | `2026-06-21` | Summer Solstice (Longest Day) | Nija Jyeshtha | Shukla Saptami | Sunrise `05:24 IST`, Sunset `19:22 IST` (`13h 58m` daylight) | Verified (`CI`) |
| 13 | `2026-07-29` | Guru Purnima (Wednesday) | Ashadha / Ashadha | Shukla Purnima (ends `20:05 IST`) | Purnima end matches Drik `20:05 IST`; Wednesday cancels Abhijit (`isValidOnThisDay: false`) | Verified (`CI`) |
| 14 | `2026-08-28` | Raksha Bandhan (Shravana Purnima) | Shravana / Shravana | Shukla Purnima | Vishti (Bhadra) ends prior to sunrise; clean morning span | Verified |
| 15 | `2026-09-04` | Sri Krishna Janmashtami | Shravana / Bhadrapada | Krishna Ashtami | Amanta (`Shravana`) vs Purnimanta (`Bhadrapada`) split verified | Verified |
| 16 | `2026-09-14` | Ganesh Chaturthi | Bhadrapada / Bhadrapada | Shukla Chaturthi | Madhyahna Shukla Chaturthi | Verified |
| 17 | `2026-09-23` | Autumnal Equinox (Pitru Paksha) | Bhadrapada / Ashwin | Shukla Dwadashi | Sunrise `06:10 IST`, Sunset `18:17 IST` | Verified (`CI`) |
| 18 | `2026-10-20` | Vijaya Dashami (Dussehra) | Ashwin / Ashwin | Shukla Navami → Dashami (`12:50 IST`) | Dashami enters `12:50 IST` before Aparahna / Vijaya Muhurta | Verified (`CI`) |
| 19 | `2026-11-06` | Dhanteras (Dhantrayodashi) | Ashwin / Kartika | Krishna Dwadashi → Trayodashi | Trayodashi prevails during Pradosh Kaal (`dhanteras-pradosh`) | Verified (`CI`) |
| 20 | `2026-11-08` | **Diwali · Mahalakshmi Puja** | Ashwin / Kartika | Krishna Chaturdashi → Amavasya (`11:27 IST`) | Amavasya `11:27 IST` Nov 8 → `12:31 IST` Nov 9 covers Pradosh (`17:31–19:55 IST`); `diwali-lakshmi-puja` matched | Verified (`CI`) |

---

## 3. Formal Pre-Launch Sign-Off Checklist (Owner & Consulting Jyotishi)

- [x] **Astronomical Timing Accuracy (`CORE-P0-01` Technical Suite)**: Verified `0.06 min` mean / `0.19 min` max sunrise/sunset error and `<= 0.87 min` max Kaala/end-time error over 732 Swiss Ephemeris city-days, `26/26` `golden_ephemeris_reference.test.ts` (including Arctic `69.65°N`), and `540/540` strict IANA corpus cases.
- [x] **Ephemeris Licensing Hygiene**: Browser & Node timing engine (`src/engine/planetaryEphemeris.ts`, `zeroCostAstroEngine.ts`, `server/dailyTimingEngine.ts`) is **100% pure MIT-licensed TypeScript** (Meeus Ch. 47 60-term Moon + VSOP87 Sun + IERS $\Delta T$) with **zero AGPL Swiss Ephemeris runtime dependency**. If the optional Go native CGO `swisseph` binary is deployed commercially, acquire the Astrodienst Swiss Ephemeris Professional License first.
- [ ] **Jyotishi Rule-Pack Sign-Off (`CORE_P0_02_RULE_SIGN_OFF`)**: Reviewer signature confirming the regional conventions in Section 1 (upper-limb `-50'`, fixed `96m` Brahma Muhurta, Wednesday Abhijit cancellation, Amanta/Purnimanta defaults, composite weights in `SCORING_WEIGHT_GOVERNANCE`).
- [ ] **Release Gate Unlock**: Only after Jyotishi sign-off above, set `TIMING_RELEASE_AUTHORIZED=true` and `TARA_BALA_AUTHORIZED=true` in production secrets.
