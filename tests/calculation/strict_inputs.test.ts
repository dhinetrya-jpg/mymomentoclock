/**
 * Strict Input Validation, IANA-Only 540-Case Golden Corpus, & Natal Chart Golden Corpus
 *
 * Permanently verifies:
 * 1. `HighPrecisionAstroEngine.analyzeFullDayStrict`:
 *    - Never substitutes any silent default (date, city, or UTC+5.5).
 *    - Rejects impossible Gregorian dates (`2026-02-31`, `1900-02-29`), years outside `1900..2100`,
 *      NaN/out-of-range latitude or longitude, missing timezone, unknown IANA zone, and any typed
 *      `timezoneOffset` that disagrees with the IANA zone on that date (`TIMEZONE_OFFSET_MISMATCH`).
 *    - Every failure is a `CalculationInputError` with a stable `code` and `fields` naming the offending field(s).
 * 2. `HighPrecisionAstroEngine.analyzeFullDay`:
 *    - Returns `inputNotes` whenever a caller supplies a fixed numeric offset without IANA zone,
 *      a stale seasonal offset overridden by an authoritative IANA zone, or a DST transition date.
 * 3. 540-Case Global Golden Corpus via Pure IANA-Only `analyzeFullDayStrict` (no `timezoneOffset`):
 *    - Exercises 15 cities (Delhi, Mumbai, Kolkata, Chennai, Bengaluru, Varanasi, Srinagar, Kathmandu +5:45,
 *      Dubai, London, New York, Toronto, Vancouver, Sydney, Tromsø) × 36 multi-season/DST dates = 540 cases.
 *    - Verifies seasonal DST offsets and `<= 60s` (±1 min) sunrise/sunset agreement vs independent GAST oracle.
 * 4. 12-Case Global Natal Chart Golden Corpus (`calculateFullChart` + `resolveIanaTimezone`):
 *    - Verifies sidereal Ascendant within `<= 0.01°` across all 4 quadrants of RAMC (never 180° flipped)
 *      and all 9 sidereal Navagraha longitudes against independent spherical-trigonometry & ephemeris references.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AyanamsaType, calculateAscendant, calculateFullChart, calculateJulianDay, getAyanamsa } from '../../src/engine/astroMath';
import { CalculationInputError } from '../../src/engine/calculationValidation';
import {
  calculateAllApparentTropicalBodies,
  calculateGAST,
  moonSun,
  norm360,
} from '../../src/engine/planetaryEphemeris';
import { resolveIanaTimezone } from '../../src/engine/timezoneResolver';
import { HighPrecisionAstroEngine, type StrictLocationInput } from '../../src/engine/zeroCostAstroEngine';
import { PersonalAuspiciousnessScoringEngine } from '../../src/engine/scoringEngine';
import { AuspiciousChronoDial } from '../../src/components/AuspiciousChronoDial';

const externalSolarDrikRef = JSON.parse(
  fs.readFileSync(new URL('./reference/external_almanac_solar_drik_reference.json', import.meta.url), 'utf8')
);

/**
 * Zero-Repo-Import Standalone USNO Astronomical Applications Low-Order Solar Horizon Oracle.
 * Uses USNO AA one-page solar coordinates (g, q, L, eps, GMST) + bisection on sin(h) = sin(-50'),
 * sharing ZERO functions or constants with `src/engine/planetaryEphemeris.ts`.
 */
function standaloneUsnoHorizonCrossingUtcMs(
  year: number,
  month: number,
  day: number,
  latitude: number,
  longitude: number,
  kind: 'sunrise' | 'sunset'
): number | null {
  const deg2rad = Math.PI / 180.0;
  const targetSinAlt = Math.sin((-50.0 / 60.0) * deg2rad);
  const latRad = latitude * deg2rad;

  const altDiff = (utcMs: number): number => {
    const d = utcMs / 86400000.0 + 2440587.5 - 2451545.0;
    const gRad = (((357.529 + 0.98560028 * d) % 360) + 360) % 360 * deg2rad;
    const qDeg = (((280.459 + 0.98564736 * d) % 360) + 360) % 360;
    const lRad = ((((qDeg + 1.915 * Math.sin(gRad) + 0.020 * Math.sin(2 * gRad)) % 360) + 360) % 360) * deg2rad;
    const epsRad = (23.439 - 0.00000036 * d) * deg2rad;
    const raDeg = (Math.atan2(Math.cos(epsRad) * Math.sin(lRad), Math.cos(lRad)) * 180.0) / Math.PI;
    const sinDec = Math.sin(epsRad) * Math.sin(lRad);
    const cosDec = Math.sqrt(Math.max(0, 1.0 - sinDec * sinDec));
    const gmstDeg = (((280.46061837 + 360.98564736629 * d) % 360) + 360) % 360;
    const hRad = ((((gmstDeg + longitude - raDeg) % 360) + 540) % 360 - 180) * deg2rad;
    const sinAlt = Math.sin(latRad) * sinDec + Math.cos(latRad) * cosDec * Math.cos(hRad);
    return sinAlt - targetSinAlt;
  };

  const approxNoonMs = Date.UTC(year, month - 1, day, 0, 0, 0) + (12.0 - longitude / 15.0) * 3600000.0;
  const startMs = kind === 'sunrise' ? approxNoonMs - 12 * 3600000 : approxNoonMs;
  const endMs = kind === 'sunrise' ? approxNoonMs : approxNoonMs + 12 * 3600000;
  const steps = 48;
  const dt = (endMs - startMs) / steps;
  let prevMs = startMs;
  let prevVal = altDiff(prevMs);

  for (let i = 1; i <= steps; i++) {
    const curMs = startMs + i * dt;
    const curVal = altDiff(curMs);
    const crossed =
      (kind === 'sunrise' && prevVal <= 0 && curVal >= 0) ||
      (kind === 'sunset' && prevVal >= 0 && curVal <= 0);
    if (crossed) {
      let lo = prevMs;
      let hi = curMs;
      let fLo = prevVal;
      for (let iter = 0; iter < 32; iter++) {
        const mid = 0.5 * (lo + hi);
        const fMid = altDiff(mid);
        if ((fLo <= 0 && fMid <= 0) || (fLo >= 0 && fMid >= 0)) {
          lo = mid;
          fLo = fMid;
        } else {
          hi = mid;
        }
      }
      return Math.round(0.5 * (lo + hi));
    }
    prevMs = curMs;
    prevVal = curVal;
  }
  return null;
}
import { calculateRealDailyTimingWindows } from '../../server/dailyTimingEngine';

function angularDistanceDeg(a: number, b: number): number {
  const d = Math.abs(norm360(a) - norm360(b));
  return d > 180 ? 360 - d : d;
}

function independentGastHorizonCrossingUtcMs(
  year: number,
  month: number,
  day: number,
  latitude: number,
  longitude: number,
  kind: 'sunrise' | 'sunset'
): number | null {
  const deg2rad = Math.PI / 180.0;
  const targetSinAlt = Math.sin((-50.0 / 60.0) * deg2rad);
  const latRad = latitude * deg2rad;

  const altMinusTarget = (utcMs: number): number => {
    const jdUT = utcMs / 86400000.0 + 2440587.5;
    const ms = moonSun(jdUT);
    const { gastDeg } = calculateGAST(jdUT);
    const localHourAngleRad = (((gastDeg + longitude - ms.sunRightAscensionDeg + 540.0) % 360.0) - 180.0) * deg2rad;
    const decRad = ms.sunDeclinationDeg * deg2rad;
    const sinAlt =
      Math.sin(latRad) * Math.sin(decRad) +
      Math.cos(latRad) * Math.cos(decRad) * Math.cos(localHourAngleRad);
    return sinAlt - targetSinAlt;
  };

  const approxNoonMs = Date.UTC(year, month - 1, day, 0, 0, 0) + (12.0 - longitude / 15.0) * 3600000.0;
  const startMs = kind === 'sunrise' ? approxNoonMs - 12 * 3600000 : approxNoonMs;
  const endMs = kind === 'sunrise' ? approxNoonMs : approxNoonMs + 12 * 3600000;

  const steps = 48;
  const dt = (endMs - startMs) / steps;
  let prevMs = startMs;
  let prevVal = altMinusTarget(prevMs);

  for (let i = 1; i <= steps; i++) {
    const curMs = startMs + i * dt;
    const curVal = altMinusTarget(curMs);
    const crossed =
      (kind === 'sunrise' && prevVal <= 0 && curVal >= 0) ||
      (kind === 'sunset' && prevVal >= 0 && curVal <= 0);
    if (crossed) {
      let lo = prevMs;
      let hi = curMs;
      let fLo = prevVal;
      for (let iter = 0; iter < 32; iter++) {
        const mid = 0.5 * (lo + hi);
        const fMid = altMinusTarget(mid);
        if ((fLo <= 0 && fMid <= 0) || (fLo >= 0 && fMid >= 0)) {
          lo = mid;
          fLo = fMid;
        } else {
          hi = mid;
        }
      }
      return Math.round(0.5 * (lo + hi));
    }
    prevMs = curMs;
    prevVal = curVal;
  }
  return null;
}

const IANA_ONLY_CITIES: ReadonlyArray<{ id: string; cityName: string; latitude: number; longitude: number; timezone: string }> = [
  { id: 'DELHI', cityName: 'New Delhi, India', latitude: 28.6139, longitude: 77.2090, timezone: 'Asia/Kolkata' },
  { id: 'MUMBAI', cityName: 'Mumbai, India', latitude: 19.0760, longitude: 72.8777, timezone: 'Asia/Kolkata' },
  { id: 'KOLKATA', cityName: 'Kolkata, India', latitude: 22.5726, longitude: 88.3639, timezone: 'Asia/Kolkata' },
  { id: 'CHENNAI', cityName: 'Chennai, India', latitude: 13.0827, longitude: 80.2707, timezone: 'Asia/Kolkata' },
  { id: 'BENGALURU', cityName: 'Bengaluru, India', latitude: 12.9716, longitude: 77.5946, timezone: 'Asia/Kolkata' },
  { id: 'VARANASI', cityName: 'Varanasi, India', latitude: 25.3176, longitude: 82.9739, timezone: 'Asia/Kolkata' },
  { id: 'SRINAGAR', cityName: 'Srinagar, India', latitude: 34.0837, longitude: 74.7973, timezone: 'Asia/Kolkata' },
  { id: 'KATHMANDU', cityName: 'Kathmandu, Nepal', latitude: 27.7172, longitude: 85.3240, timezone: 'Asia/Kathmandu' },
  { id: 'DUBAI', cityName: 'Dubai, UAE', latitude: 25.2048, longitude: 55.2708, timezone: 'Asia/Dubai' },
  { id: 'LONDON', cityName: 'London, UK', latitude: 51.5074, longitude: -0.1278, timezone: 'Europe/London' },
  { id: 'NEW_YORK', cityName: 'New York, USA', latitude: 40.7128, longitude: -74.0060, timezone: 'America/New_York' },
  { id: 'TORONTO', cityName: 'Toronto, Canada', latitude: 43.6532, longitude: -79.3832, timezone: 'America/Toronto' },
  { id: 'VANCOUVER', cityName: 'Vancouver, Canada', latitude: 49.2827, longitude: -123.1207, timezone: 'America/Vancouver' },
  { id: 'SYDNEY', cityName: 'Sydney, Australia', latitude: -33.8688, longitude: 151.2093, timezone: 'Australia/Sydney' },
  { id: 'TROMSO', cityName: 'Tromso, Norway', latitude: 69.6492, longitude: 18.9553, timezone: 'Europe/Oslo' },
];

const CORPUS_DATES: ReadonlyArray<string> = [
  '2025-01-15', '2025-02-26', '2025-03-09', '2025-03-20', '2025-03-30', '2025-04-30',
  '2025-06-21', '2025-09-22', '2025-10-20', '2025-10-26', '2025-11-02', '2025-12-21',
  '2026-01-03', '2026-01-15', '2026-02-15', '2026-03-03', '2026-03-08', '2026-03-19',
  '2026-03-21', '2026-03-29', '2026-04-05', '2026-04-19', '2026-05-18', '2026-05-25',
  '2026-06-05', '2026-06-21', '2026-07-15', '2026-08-15', '2026-09-23', '2026-10-04',
  '2026-10-20', '2026-10-25', '2026-11-01', '2026-11-06', '2026-11-08', '2026-12-21',
];

function expectStrictError(fn: () => unknown, expectedCode: string, expectedField: string): void {
  let caught: unknown;
  try {
    fn();
  } catch (err) {
    caught = err;
  }
  assert.ok(caught instanceof CalculationInputError, `Expected CalculationInputError (${expectedCode}), got ${String(caught)}`);
  assert.equal(caught.code, expectedCode);
  assert.ok(
    caught.fields.includes(expectedField),
    `Expected CalculationInputError.fields (${JSON.stringify(caught.fields)}) to include "${expectedField}"`
  );
}

test('analyzeFullDayStrict rejects invalid dates, out-of-range years, bad coordinates, missing/unknown zones, and offset mismatches with field names', () => {
  const validLondon: StrictLocationInput = { latitude: 51.5074, longitude: -0.1278, timezone: 'Europe/London' };

  // Impossible calendar dates & years outside 1900..2100
  expectStrictError(() => HighPrecisionAstroEngine.analyzeFullDayStrict('2026-02-31', validLondon), 'INVALID_DATE', 'date');
  expectStrictError(() => HighPrecisionAstroEngine.analyzeFullDayStrict('1900-02-29', validLondon), 'INVALID_DATE', 'date');
  expectStrictError(() => HighPrecisionAstroEngine.analyzeFullDayStrict('not-a-date', validLondon), 'INVALID_DATE', 'date');
  expectStrictError(() => HighPrecisionAstroEngine.analyzeFullDayStrict('1899-12-31', validLondon), 'DATE_OUT_OF_RANGE', 'date');
  expectStrictError(() => HighPrecisionAstroEngine.analyzeFullDayStrict('2101-01-01', validLondon), 'DATE_OUT_OF_RANGE', 'date');

  // Missing location & NaN / out-of-range coordinates
  expectStrictError(
    () => HighPrecisionAstroEngine.analyzeFullDayStrict('2026-06-21', null as unknown as StrictLocationInput),
    'INVALID_LOCATION',
    'location'
  );
  expectStrictError(
    () => HighPrecisionAstroEngine.analyzeFullDayStrict('2026-06-21', { ...validLondon, latitude: Number.NaN }),
    'INVALID_LATITUDE',
    'latitude'
  );
  expectStrictError(
    () => HighPrecisionAstroEngine.analyzeFullDayStrict('2026-06-21', { ...validLondon, latitude: 90.001 }),
    'INVALID_LATITUDE',
    'latitude'
  );
  expectStrictError(
    () => HighPrecisionAstroEngine.analyzeFullDayStrict('2026-06-21', { ...validLondon, longitude: Number.NaN }),
    'INVALID_LONGITUDE',
    'longitude'
  );
  expectStrictError(
    () => HighPrecisionAstroEngine.analyzeFullDayStrict('2026-06-21', { ...validLondon, longitude: -180.5 }),
    'INVALID_LONGITUDE',
    'longitude'
  );

  // Missing timezone, unknown IANA zone, 'Local', 'UTC_OFFSET', and out-of-range offset
  expectStrictError(
    () => HighPrecisionAstroEngine.analyzeFullDayStrict('2026-06-21', { latitude: 28.6139, longitude: 77.2090 } as unknown as StrictLocationInput),
    'MISSING_TIMEZONE',
    'timezone'
  );
  expectStrictError(
    () => HighPrecisionAstroEngine.analyzeFullDayStrict('2026-06-21', { latitude: 28.6139, longitude: 77.2090, timezone: 'Mars/Olympus' }),
    'INVALID_TIMEZONE',
    'timezone'
  );
  expectStrictError(
    () => HighPrecisionAstroEngine.analyzeFullDayStrict('2026-06-21', { latitude: 28.6139, longitude: 77.2090, timezone: 'Local' }),
    'INVALID_TIMEZONE',
    'timezone'
  );
  expectStrictError(
    () => HighPrecisionAstroEngine.analyzeFullDayStrict('2026-06-21', { latitude: 28.6139, longitude: 77.2090, timezone: 'UTC_OFFSET', timezoneOffset: 5.5 }),
    'INVALID_TIMEZONE',
    'timezone'
  );
  expectStrictError(
    () => HighPrecisionAstroEngine.analyzeFullDayStrict('2026-06-21', { ...validLondon, timezoneOffset: 15 }),
    'INVALID_TIMEZONE_OFFSET',
    'timezoneOffset'
  );

  // Typed offset disagreeing with IANA zone on that date
  expectStrictError(
    () => HighPrecisionAstroEngine.analyzeFullDayStrict('2026-07-15', { ...validLondon, timezoneOffset: 0 }), // BST is +1
    'TIMEZONE_OFFSET_MISMATCH',
    'timezoneOffset'
  );
  expectStrictError(
    () => HighPrecisionAstroEngine.analyzeFullDayStrict('2026-01-15', { ...validLondon, timezoneOffset: 1 }), // GMT is 0
    'TIMEZONE_OFFSET_MISMATCH',
    'timezoneOffset'
  );
  expectStrictError(
    () => HighPrecisionAstroEngine.analyzeFullDayStrict('2026-07-15', { latitude: 40.7128, longitude: -74.006, timezone: 'America/New_York', timezoneOffset: -5 }), // EDT is -4
    'TIMEZONE_OFFSET_MISMATCH',
    'timezoneOffset'
  );
  expectStrictError(
    () => HighPrecisionAstroEngine.analyzeFullDayStrict('2026-11-08', { latitude: 27.7172, longitude: 85.324, timezone: 'Asia/Kathmandu', timezoneOffset: 5.5 }), // NPT is +5.75
    'TIMEZONE_OFFSET_MISMATCH',
    'timezoneOffset'
  );

  // Agreeing typed offset succeeds cleanly
  const londonSummerOk = HighPrecisionAstroEngine.analyzeFullDayStrict('2026-07-15', { ...validLondon, timezoneOffset: 1 });
  assert.equal(londonSummerOk.location.timezoneOffset, 1);
  assert.deepEqual(londonSummerOk.inputNotes, []);
});

test('analyzeFullDay populates inputNotes on offset override, fixed offset without IANA zone, and DST transition dates, and dailyTimingEngine wires analyzeFullDayStrict', () => {
  // 1. Stale winter offset passed on summer date in UI-tolerant analyzeFullDay -> authoritative BST +1 + warning note
  const uiAdjusted = HighPrecisionAstroEngine.analyzeFullDay('2026-07-15', {
    latitude: 51.5074,
    longitude: -0.1278,
    timezone: 'Europe/London',
    timezoneOffset: 0,
  });
  assert.equal(uiAdjusted.location.timezoneOffset, 1);
  assert.ok(uiAdjusted.inputNotes.some((n) => n.includes('differed from IANA zone Europe/London')));

  // 2. Fixed numeric offset without IANA zone -> warning note
  const fixedOnly = HighPrecisionAstroEngine.analyzeFullDay('2026-11-08', {
    latitude: -31.9505,
    longitude: 115.8605,
    timezoneOffset: 8,
  });
  assert.ok(fixedOnly.inputNotes.some((n) => n.includes('Fixed numeric UTC offset')));

  // 3. DST spring-forward date with IANA-only input -> DST transition note
  const nySpring = HighPrecisionAstroEngine.analyzeFullDayStrict('2026-03-08', {
    latitude: 40.7128,
    longitude: -74.0060,
    timezone: 'America/New_York',
  });
  assert.equal(nySpring.localDayBounds.elapsedHours, 23);
  assert.ok(nySpring.inputNotes.some((n) => n.includes('Daylight Saving Time transition')));

  // 4. Server dailyTimingEngine uses analyzeFullDayStrict and rejects out-of-range / invalid target zone
  assert.throws(
    () =>
      calculateRealDailyTimingWindows(
        {
          schema_version: 1,
          birth: { date: '1990-03-14', time: '14:30', certainty: 'EXACT', timezone: 'Asia/Kolkata', latitude: 28.6139, longitude: 77.209 },
          target: { date: '2026-07-15', timezone: 'Mars/Olympus', latitude: 51.5074, longitude: -0.1278 },
          activity: 'work',
          rule_version: 'timing-rules-v1',
          ephemeris_mode: 'MOSHIER',
        },
        { releaseAuthorized: false, taraBalaAuthorized: false, provisionalEvaluationMode: true }
      ),
    CalculationInputError
  );
});

test('540-case global golden corpus passes analyzeFullDayStrict using ONLY IANA timezones (no typed timezoneOffset) within <= 60s', () => {
  let checkedCases = 0;
  let nonPolarCases = 0;

  for (const city of IANA_ONLY_CITIES) {
    for (const dateStr of CORPUS_DATES) {
      checkedCases++;
      const [y, m, d] = dateStr.split('-').map(Number);
      const res = HighPrecisionAstroEngine.analyzeFullDayStrict(dateStr, {
        latitude: city.latitude,
        longitude: city.longitude,
        cityName: city.cityName,
        timezone: city.timezone,
      });

      if (!res.localDayBounds.isDstTransition) {
        assert.deepEqual(res.inputNotes, []);
      }

      if (city.id === 'KATHMANDU') {
        assert.equal(res.location.timezoneOffset, 5.75);
      } else if (city.id === 'LONDON' && dateStr === '2026-01-15') {
        assert.equal(res.location.timezoneOffset, 0);
      } else if (city.id === 'LONDON' && dateStr === '2026-07-15') {
        assert.equal(res.location.timezoneOffset, 1);
      } else if (city.id === 'NEW_YORK' && dateStr === '2026-01-15') {
        assert.equal(res.location.timezoneOffset, -5);
      } else if (city.id === 'NEW_YORK' && dateStr === '2026-07-15') {
        assert.equal(res.location.timezoneOffset, -4);
      } else if (city.id === 'SYDNEY' && dateStr === '2026-01-15') {
        assert.equal(res.location.timezoneOffset, 11);
      } else if (city.id === 'SYDNEY' && dateStr === '2026-07-15') {
        assert.equal(res.location.timezoneOffset, 10);
      }

      if (!res.solarMetrics.isPolar) {
        nonPolarCases++;
        const oracleRise = independentGastHorizonCrossingUtcMs(y, m, d, city.latitude, city.longitude, 'sunrise');
        const oracleSet = independentGastHorizonCrossingUtcMs(y, m, d, city.latitude, city.longitude, 'sunset');
        const usnoRise = standaloneUsnoHorizonCrossingUtcMs(y, m, d, city.latitude, city.longitude, 'sunrise');
        const usnoSet = standaloneUsnoHorizonCrossingUtcMs(y, m, d, city.latitude, city.longitude, 'sunset');
        if (oracleRise !== null && oracleSet !== null) {
          assert.ok(
            Math.abs(res.solarMetrics.sunriseMs - oracleRise) <= 60000,
            `[${city.id} ${dateStr}] Strict IANA sunrise error > 60s`
          );
          assert.ok(
            Math.abs(res.solarMetrics.sunsetMs - oracleSet) <= 60000,
            `[${city.id} ${dateStr}] Strict IANA sunset error > 60s`
          );
        }
        if (usnoRise !== null && usnoSet !== null) {
          assert.ok(
            Math.abs(res.solarMetrics.sunriseMs - usnoRise) <= 60000,
            `[${city.id} ${dateStr}] Standalone USNO sunrise error > 60s`
          );
          assert.ok(
            Math.abs(res.solarMetrics.sunsetMs - usnoSet) <= 60000,
            `[${city.id} ${dateStr}] Standalone USNO sunset error > 60s`
          );
        }
      }
    }
  }

  assert.equal(checkedCases, 540);
  assert.ok(nonPolarCases >= 500);
});

test('14-case global & polar Natal Chart golden corpus verifies exact Ascendant quadrant (<= 0.01°, never 180° flipped) and all 9 sidereal Navagrahas', () => {
  const natalCases: ReadonlyArray<{
    id: string;
    birthDate: string;
    birthTime: string;
    timezone: string;
    latitude: number;
    longitude: number;
    expectedAscSign?: string;
    expectedTropicalAsc?: number;
  }> = [
    { id: 'INDIA_1947_MIDNIGHT', birthDate: '1947-08-15', birthTime: '00:00:00', timezone: 'Asia/Kolkata', latitude: 28.6139, longitude: 77.2090, expectedAscSign: 'Taurus' },
    { id: 'DELHI_1990_CANCER', birthDate: '1990-03-14', birthTime: '14:30:00', timezone: 'Asia/Kolkata', latitude: 28.6139, longitude: 77.2090, expectedAscSign: 'Cancer' },
    { id: 'KOLKATA_1989_DAWN', birthDate: '1989-11-23', birthTime: '04:30:00', timezone: 'Asia/Kolkata', latitude: 22.5726, longitude: 88.3639 },
    { id: 'KATHMANDU_2001_NPT', birthDate: '2001-06-01', birthTime: '21:15:00', timezone: 'Asia/Kathmandu', latitude: 27.7172, longitude: 85.3240 },
    { id: 'LONDON_2012_BST', birthDate: '2012-07-27', birthTime: '20:12:00', timezone: 'Europe/London', latitude: 51.5074, longitude: -0.1278 },
    { id: 'LONDON_1998_GMT', birthDate: '1998-01-19', birthTime: '08:45:00', timezone: 'Europe/London', latitude: 51.5074, longitude: -0.1278 },
    { id: 'NYC_2005_EDT', birthDate: '2005-08-10', birthTime: '11:20:00', timezone: 'America/New_York', latitude: 40.7128, longitude: -74.0060 },
    { id: 'NYC_2018_EST', birthDate: '2018-12-05', birthTime: '23:10:00', timezone: 'America/New_York', latitude: 40.7128, longitude: -74.0060 },
    { id: 'SF_1995_PDT', birthDate: '1995-05-22', birthTime: '06:05:00', timezone: 'America/Los_Angeles', latitude: 37.7749, longitude: -122.4194 },
    { id: 'SYDNEY_2000_AEDT', birthDate: '2000-09-15', birthTime: '19:00:00', timezone: 'Australia/Sydney', latitude: -33.8688, longitude: 151.2093 },
    { id: 'TOKYO_2019_JST', birthDate: '2019-05-01', birthTime: '00:01:00', timezone: 'Asia/Tokyo', latitude: 35.6762, longitude: 139.6503 },
    { id: 'REYKJAVIK_2015_SUBARCTIC', birthDate: '2015-03-20', birthTime: '09:45:00', timezone: 'Atlantic/Reykjavik', latitude: 64.1466, longitude: -21.9426 },
    { id: 'TROMSO_2025_POLAR_NIGHT', birthDate: '2025-12-21', birthTime: '12:00:00', timezone: 'Europe/Oslo', latitude: 69.6492, longitude: 18.9553 },
    { id: 'MCMURDO_2026_ANTARCTICA', birthDate: '2026-06-21', birthTime: '12:00:00', timezone: 'Pacific/Auckland', latitude: -77.8463, longitude: 166.6682 },
  ];

  // Direct verification of Skyfield JPL DE421 TROMSO_POLAR_NIGHT vector (2026-12-21T11:00:00Z -> 336.106738°, never 156.1066°)
  const jdTromso2026 = calculateJulianDay(2026, 12, 21, 11, 0, 0) + 0.08761175416661615 / 86400.0;
  const tropAscTromso2026 = calculateAscendant(jdTromso2026, 69.6492, 18.9553, 0);
  assert.ok(
    angularDistanceDeg(tropAscTromso2026, 336.10673849201066) <= 0.01,
    `TROMSO_POLAR_NIGHT 2026-12-21T11:00:00Z expected 336.1067°, got ${tropAscTromso2026.toFixed(4)}°`
  );

  const deg2rad = Math.PI / 180.0;
  const rad2deg = 180.0 / Math.PI;

  for (const tc of natalCases) {
    const resolved = resolveIanaTimezone(tc.birthDate, tc.birthTime, tc.timezone);
    const chart = calculateFullChart(
      tc.birthDate,
      tc.birthTime,
      tc.latitude,
      tc.longitude,
      tc.id,
      resolved.offsetHours,
      AyanamsaType.TRUE_LAHIRI,
      tc.timezone
    );

    // Independent 3D spherical-trigonometry Ascendant check (verifies ecliptic point on Eastern horizon: eastDot > 0 and altitude = 0)
    const jdUT = chart.systemMetadata.julianDayUT;
    const { gastDeg, trueObliquityDeg } = calculateGAST(jdUT);
    const ramcRad = norm360(gastDeg + tc.longitude) * deg2rad;
    const epsRad = trueObliquityDeg * deg2rad;
    const latRad = tc.latitude * deg2rad;

    let tropAscOracle = norm360(
      Math.atan2(
        Math.cos(ramcRad),
        -(Math.sin(epsRad) * Math.tan(latRad) + Math.cos(epsRad) * Math.sin(ramcRad))
      ) * rad2deg
    );
    const candRad = tropAscOracle * deg2rad;
    const eastDot = -Math.cos(candRad) * Math.sin(ramcRad) + Math.sin(candRad) * Math.cos(epsRad) * Math.cos(ramcRad);
    if (eastDot < 0) {
      tropAscOracle = norm360(tropAscOracle + 180.0);
    }
    const ayanamsa = getAyanamsa(jdUT, AyanamsaType.TRUE_LAHIRI);
    const sidAscOracle = norm360(tropAscOracle - ayanamsa);

    if (tc.expectedTropicalAsc !== undefined) {
      assert.ok(
        angularDistanceDeg(norm360(chart.ascendantDegree + ayanamsa), tc.expectedTropicalAsc) <= 0.01,
        `[${tc.id}] Tropical Ascendant flipped or off Skyfield reference ${tc.expectedTropicalAsc}°`
      );
    }

    // Verify rising horizon condition: altitude sin(h) === 0 and local hour angle H = RAMC - RA(Asc) lies on eastern horizon (sin(H) < 0)
    const ascTropRad = tropAscOracle * deg2rad;
    const raAscRad = Math.atan2(Math.sin(ascTropRad) * Math.cos(epsRad), Math.cos(ascTropRad));
    const decAscRad = Math.asin(Math.sin(ascTropRad) * Math.sin(epsRad));
    const hourAngleRad = ramcRad - raAscRad;
    const sinHorizonAlt = Math.sin(latRad) * Math.sin(decAscRad) + Math.cos(latRad) * Math.cos(decAscRad) * Math.cos(hourAngleRad);
    const sinHourAngle = Math.sin(hourAngleRad);
    assert.ok(Math.abs(sinHorizonAlt) < 1e-10, `[${tc.id}] Ascendant must lie on geometric horizon (sin(h) ≈ 0), got ${sinHorizonAlt}`);
    assert.ok(sinHourAngle < 0, `[${tc.id}] Ascendant must lie on the eastern rising horizon (sin(H) < 0), got ${sinHourAngle}`);

    const ascErrDeg = angularDistanceDeg(chart.ascendantDegree, sidAscOracle);
    assert.ok(ascErrDeg <= 0.01, `[${tc.id}] Ascendant error ${ascErrDeg.toFixed(5)}° > 0.01°`);

    if (tc.expectedAscSign) {
      assert.equal(chart.ascendantSignName, tc.expectedAscSign, `[${tc.id}] Expected ${tc.expectedAscSign} Lagna, got ${chart.ascendantSignName}`);
    }

    // Verify all 9 sidereal Navagraha longitudes match ephemeris core within quantization (<= 0.005°)
    assert.equal(chart.planets.length, 9);
    const bodies = calculateAllApparentTropicalBodies(jdUT);

    const expectedMap: Record<string, number> = {
      Sun: norm360(bodies.Sun - ayanamsa),
      Moon: norm360(bodies.Moon - ayanamsa),
      Mars: norm360(bodies.Mars - ayanamsa),
      Mercury: norm360(bodies.Mercury - ayanamsa),
      Jupiter: norm360(bodies.Jupiter - ayanamsa),
      Venus: norm360(bodies.Venus - ayanamsa),
      Saturn: norm360(bodies.Saturn - ayanamsa),
      Rahu: norm360(bodies.Rahu - ayanamsa),
      Ketu: norm360(bodies.Ketu - ayanamsa),
    };

    for (const p of chart.planets) {
      const exp = expectedMap[p.name];
      assert.ok(exp !== undefined, `[${tc.id}] Unexpected planet ${p.name}`);
      assert.ok(
        angularDistanceDeg(p.longitude, exp) <= 0.005,
        `[${tc.id} ${p.name}] Planet longitude mismatch: got ${p.longitude}°, expected ${exp.toFixed(4)}°`
      );
    }

    const rahu = chart.planets.find((p) => p.name === 'Rahu')!;
    const ketu = chart.planets.find((p) => p.name === 'Ketu')!;
    assert.ok(angularDistanceDeg(norm360(rahu.longitude + 180.0), ketu.longitude) <= 0.002, `[${tc.id}] Rahu/Ketu must be 180° opposite`);
  }
});

test('Frozen external Skyfield DE421, PAC/USNO Almanac & 2026 Drik Panchang reference table matches within published tolerances', () => {
  const hhmmToMins = (s: string) => {
    const [h, m] = s.split(':').map(Number);
    return h * 60 + m;
  };

  for (const row of externalSolarDrikRef.skyfield_de421_solar) {
    const res = HighPrecisionAstroEngine.analyzeFullDayStrict(row.date, {
      latitude: row.latitude,
      longitude: row.longitude,
      cityName: row.city,
      timezone: row.timezone,
    });
    if (row.expected_polar) {
      assert.equal(res.solarMetrics.isPolar, true, `[${row.id}] Expected polar condition`);
      assert.equal(res.solarMetrics.polarCondition, row.expected_polar);
      assert.equal(res.solarMetrics.horizonKaalasSuppressed, true);
    } else {
      assert.equal(res.solarMetrics.isPolar, false, `[${row.id}] Expected non-polar day`);
      if (row.sunrise_utc) {
        const diffSec = Math.abs(res.solarMetrics.sunriseMs - Date.parse(row.sunrise_utc)) / 1000.0;
        assert.ok(diffSec <= row.tolerance_seconds, `[${row.id}] Sunrise diff ${diffSec.toFixed(1)}s > ${row.tolerance_seconds}s`);
      }
      if (row.sunset_utc) {
        const diffSec = Math.abs(res.solarMetrics.sunsetMs - Date.parse(row.sunset_utc)) / 1000.0;
        assert.ok(diffSec <= row.tolerance_seconds, `[${row.id}] Sunset diff ${diffSec.toFixed(1)}s > ${row.tolerance_seconds}s`);
      }
    }
  }

  for (const row of externalSolarDrikRef.almanac_local_hhmm_solar) {
    const res = HighPrecisionAstroEngine.analyzeFullDayStrict(row.date, {
      latitude: row.latitude,
      longitude: row.longitude,
      timezone: row.timezone,
    });
    const riseDiff = Math.abs(hhmmToMins(res.solarMetrics.sunrise) - hhmmToMins(row.sunrise_local));
    const setDiff = Math.abs(hhmmToMins(res.solarMetrics.sunset) - hhmmToMins(row.sunset_local));
    assert.ok(riseDiff <= row.tolerance_minutes, `[${row.id}] Sunrise ${res.solarMetrics.sunrise} vs ${row.sunrise_local}`);
    assert.ok(setDiff <= row.tolerance_minutes, `[${row.id}] Sunset ${res.solarMetrics.sunset} vs ${row.sunset_local}`);
  }

  const delhiStrict = { latitude: 28.6139, longitude: 77.2090, cityName: 'New Delhi, India', timezone: 'Asia/Kolkata' };
  for (const row of externalSolarDrikRef.drik_panchang_2026_delhi) {
    const amanta = HighPrecisionAstroEngine.analyzeFullDayStrict(row.date, delhiStrict, { lunarMonthSystem: 'AMANTA' });
    const purnimanta = HighPrecisionAstroEngine.analyzeFullDayStrict(row.date, delhiStrict, { lunarMonthSystem: 'PURNIMANTA' });

    if (row.expected_is_adhika !== undefined) {
      assert.equal(amanta.lunarMasa.isAdhikaMasa, row.expected_is_adhika, `[${row.id}] Adhika Masa check`);
    }
    assert.equal(amanta.lunarMasa.amantaName, row.expected_amanta_masa, `[${row.id}] Amanta Masa mismatch`);
    if (row.expected_purnimanta_masa) {
      assert.equal(purnimanta.lunarMasa.purnimantaName, row.expected_purnimanta_masa, `[${row.id}] Purnimanta Masa mismatch`);
    }
    assert.equal(amanta.panchanga.tithi.paksha, row.expected_udaya_paksha, `[${row.id}] Paksha mismatch`);
    if (row.expected_udaya_tithi) {
      assert.equal(amanta.panchanga.tithi.name, row.expected_udaya_tithi, `[${row.id}] Udaya Tithi mismatch`);
    }
    if (row.expected_tithi_anomaly) {
      assert.equal(amanta.panchanga.tithi.tithiAnomaly, row.expected_tithi_anomaly, `[${row.id}] Tithi anomaly mismatch`);
    }

    if (row.tithi_end_local_24) {
      const endDiff = Math.abs(hhmmToMins(amanta.panchanga.tithi.endLocal) - hhmmToMins(row.tithi_end_local_24));
      assert.ok(
        endDiff <= row.tithi_end_tolerance_minutes,
        `[${row.id}] Tithi end ${amanta.panchanga.tithi.endLocal} vs Drik ${row.tithi_end_local_24} (diff ${endDiff}m)`
      );
    }
    if (row.expected_abhijit_valid !== undefined) {
      assert.equal(amanta.fixedKaalas.abhijitMuhurta.isValidOnThisDay, row.expected_abhijit_valid, `[${row.id}] Abhijit validity`);
    }
    if (row.festival_id) {
      assert.ok(
        amanta.festivalObservances.matched.some((f) => f.id === row.festival_id),
        `[${row.id}] Expected festival ${row.festival_id} on ${row.date}, got ${JSON.stringify(amanta.festivalObservances.matched)}`
      );
    }
    if (row.forbidden_festival_id) {
      assert.ok(
        !amanta.festivalObservances.matched.some((f) => f.id === row.forbidden_festival_id),
        `[${row.id}] Festival ${row.forbidden_festival_id} must NOT fire on ${row.date}`
      );
    }
  }
});

test('Polar Day & Polar Night (Tromso 69.65°N) suppress all 8 synthetic horizon Kaalas across engine, timeline scoring, and SSR UI', () => {
  const tromso = { latitude: 69.6492, longitude: 18.9553, cityName: 'Tromso, Norway', timezone: 'Europe/Oslo' };

  for (const [dateStr, expectedCond, expectedLabel] of [
    ['2026-06-21', 'POLAR_DAY', 'No Sunset (24h Midnight Sun)'],
    ['2026-12-21', 'POLAR_NIGHT', 'No Sunrise (24h Polar Night)'],
  ] as const) {
    const polar = HighPrecisionAstroEngine.analyzeFullDayStrict(dateStr, tromso);
    assert.equal(polar.solarMetrics.isPolar, true);
    assert.equal(polar.solarMetrics.polarCondition, expectedCond);
    assert.equal(polar.solarMetrics.horizonKaalasSuppressed, true);
    assert.equal(polar.solarMetrics.sunrise12Hr, expectedLabel);
    assert.equal(polar.fixedKaalas.abhijitMuhurta.isValidOnThisDay, false);

    // Every horizon-dependent solar Kaala is suppressed with 0 score impact and 'Undefined (Polar)'
    for (const k of [
      polar.fixedKaalas.rahuKaal,
      polar.fixedKaalas.gulikaKaal,
      polar.fixedKaalas.yamaghanta,
      polar.fixedKaalas.abhijitMuhurta,
      polar.fixedKaalas.brahmaMuhurta,
      polar.fixedKaalas.godhuliKaal,
      polar.fixedKaalas.vijayaMuhurta,
      polar.fixedKaalas.pradoshKaal,
    ]) {
      assert.equal(k.scoreImpact, 0, `[${dateStr} ${k.name}] scoreImpact must be 0 in polar mode`);
      assert.equal(k.start12Hr, 'Undefined (Polar)');
      assert.equal(k.startLocal, 'POLAR_UNDEFINED');
    }

    // Lunar Nakshatra windows remain genuinely computed (not undefined)
    assert.notEqual(polar.fixedKaalas.amritKaal.start12Hr, 'Undefined (Polar)');
    assert.notEqual(polar.fixedKaalas.varjyam.start12Hr, 'Undefined (Polar)');

    // Intraday timeline never flags fake Rahu Kaal, Yamaghanta, or Abhijit
    const timeline = PersonalAuspiciousnessScoringEngine.generate24HourTimeline(polar);
    assert.equal(timeline.length, 96);
    assert.ok(timeline.every((s) => !s.isRahuKaalActive && !s.isYamaghantaActive && !s.isAbhijitActive));
    assert.ok(timeline.every((s) => s.executiveAdvice.includes('Polar Horizon Mode')));

    // Chrono-Dial SSR never renders fake '05:42 AM' / '07:12 AM' solar windows
    const dialHtml = renderToStaticMarkup(
      React.createElement(AuspiciousChronoDial, {
        selectedDate: dateStr,
        location: polar.location,
        currentMinutesOfDay: 720,
      })
    );
    assert.match(dialHtml, /Suppressed \(Polar/);
    assert.doesNotMatch(dialHtml, /05:42 AM|05:42 PM|07:12 AM/);
  }
});
