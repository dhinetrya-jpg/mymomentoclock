// Run with node --import tsx tests/timing/pilot-form-browser.mjs.
// The test entry owns the synthetic provider and browser; neither is reachable from the app entry.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import express from 'express';
import {chromium} from 'playwright-core';
import {admitLocationTimingRequest} from '../../server/timingBoundary.ts';
import {LOCATION_TIMING_PATH} from '../../src/engine/locationTiming.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const selection = {schema_version: 1, city: 'Kolkata', date: '2026-03-19', activity: 'general'};
const fixture = {
  timezone: 'Asia/Kolkata',
  ruleVersion: 'synthetic-pilot-v1',
  provenance: 'Synthetic pilot fixture only',
  windows: [
    {start: '2026-03-19T01:00:00Z', end: '2026-03-19T02:00:00Z', classification: 'AUSPICIOUS',
      reasons: ['Synthetic positive criterion matched.']},
    {start: '2026-03-19T02:00:00Z', end: '2026-03-19T03:00:00Z', classification: 'NON_AUSPICIOUS',
      reasons: ['Synthetic exclusion criterion matched.']},
    {start: '2026-03-19T03:00:00Z', end: '2026-03-19T04:00:00Z', classification: 'NEUTRAL',
      reasons: ['Synthetic criteria did not establish a classification.']},
  ],
};

const {outputFiles} = await build({
  stdin: {
    contents: `
      import { createRoot } from 'react-dom/client';
      import { LocationTimingForm } from './src/components/LocationTiming';
      import { LocationTimingWindows } from './src/components/LocationTimingWindows';
      async function submitTiming(request, signal) {
        const response = await fetch(${JSON.stringify(LOCATION_TIMING_PATH)}, {
          method: 'POST', headers: {'Content-Type':'application/json'},
          cache: 'no-store', body: JSON.stringify(request), signal,
        });
        if (!response.ok) throw new Error('No synthetic fixture for this selection.');
        const result = await response.json();
        if (result.status !== 'SYNTHETIC_PILOT_ONLY' ||
            Object.entries(request).some(([key,value]) => result[key] !== value)) {
          throw new Error('Synthetic fixture does not match the selection.');
        }
        return result;
      }
      createRoot(document.querySelector('main')).render(
        <LocationTimingForm submitTiming={submitTiming} renderResult={result =>
          <LocationTimingWindows timezone={result.timezone} windows={result.windows}
            ruleVersion={result.ruleVersion} provenance={result.provenance} />} />
      );
    `,
    loader: 'tsx',
    resolveDir: root,
  },
  bundle: true, jsx: 'automatic', write: false,
  define: {'process.env.NODE_ENV': '"production"'},
});

const app = express();
let fixtureCalls = 0;
app.disable('x-powered-by');
app.use(express.json({limit: '64kb'}));
app.get('/', (_request, response) => {
  response.type('html').send('<!doctype html><html lang="en"><meta charset="utf-8"><title>Synthetic timing pilot</title><main></main><script src="/pilot.js"></script></html>');
});
app.get('/pilot.js', (_request, response) => response.type('js').send(outputFiles[0].text));
app.all(LOCATION_TIMING_PATH, (request, response) => {
  response.set('Cache-Control', 'no-store');
  const admission = admitLocationTimingRequest(request);
  if ('status' in admission) return response.status(admission.status).json({code: admission.code});
  if (admission.timezone !== fixture.timezone ||
      Object.entries(selection).some(([key, value]) => admission.request[key] !== value)) {
    return response.status(503).json({status: 'UNAVAILABLE', windows: []});
  }
  fixtureCalls++;
  return response.json({...admission.request, ...fixture, status: 'SYNTHETIC_PILOT_ONLY'});
});
const server = app.listen(0, '127.0.0.1');
let browser;

try {
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const endpoint = origin + LOCATION_TIMING_PATH;
  const post = (payload, target = endpoint) => fetch(target, {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload),
  });
  assert.equal((await post({...selection, birth: 'synthetic canary'})).status, 422);
  assert.equal((await post(selection, endpoint + '?variant=test')).status, 422);
  assert.equal((await post({...selection, date: '2026-02-30'})).status, 422);
  assert.equal((await post({...selection, date: '2026-03-20'})).status, 503);
  assert.equal(fixtureCalls, 0);

  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    headless: true, args: ['--no-sandbox'],
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.origin === origin ? route.continue() : route.abort();
  });
  const requests = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname === LOCATION_TIMING_PATH) requests.push(request);
  });
  await page.goto(origin);
  await page.getByRole('heading', {name: 'Daily timing by location'}).waitFor();
  assert.deepEqual(await page.locator('main input, main select').evaluateAll(fields => fields.map(field => field.name)),
    ['city-search', 'city', 'date', 'activity']);
  await page.getByLabel('City', {exact: true}).selectOption(selection.city);
  await page.getByLabel('Local date', {exact: true}).fill(selection.date);

  const region = page.getByRole('region', {name: 'Timing windows'});
  async function submit(buttonName) {
    const [response] = await Promise.all([
      page.waitForResponse(response => response.url() === endpoint),
      page.getByRole('button', {name: buttonName, exact: true}).press('Enter'),
    ]);
    assert.equal(response.status(), 200);
    assert.equal(response.headers()['cache-control'], 'no-store');
    await region.getByText(/Synthetic pilot fixture only/).waitFor();
    assert.deepEqual(await region.getByRole('heading', {level: 4}).allTextContents(),
      ['Auspicious', 'Non-auspicious', 'Neutral']);
    for (const window of fixture.windows) {
      await region.getByText(window.reasons[0], {exact: true}).waitFor();
    }
    return region.innerText();
  }

  const direct = await submit('Check availability');
  await page.getByRole('button', {name: 'Guided chat', exact: true}).press('Enter');
  await page.getByLabel('Describe the activity (optional)').fill('synthetic raw input that must stay local');
  await page.getByLabel('Activity', {exact: true}).selectOption(selection.activity);
  const next = page.getByRole('button', {name: 'Next', exact: true});
  await next.press('Enter');
  await next.press('Enter');
  assert.equal(requests.length, 1);
  assert.equal(await region.count(), 0);
  assert.equal(await submit('Send selections'), direct);

  const date = page.getByLabel('Local date', {exact: true});
  await date.fill('2026-03-20');
  assert.equal(await region.count(), 0);
  await page.getByRole('button', {name: 'Send selections', exact: true}).press('Enter');
  await page.getByRole('alert').waitFor();
  assert.equal(await region.count(), 0);
  assert.equal(fixtureCalls, 2);
  assert.deepEqual(requests.map(request => request.postDataJSON()),
    [selection, selection, {...selection, date: '2026-03-20'}]);
  assert.ok(requests.every(request => request.url() === endpoint && request.method() === 'POST'));
  assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);
  console.log('Synthetic pilot: strict request rejection, direct/guided result parity, unchanged canonical payload, stale clear and fallback passed.');
} finally {
  if (browser) await browser.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
