import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const docId = '11111111-1111-4111-8111-111111111111';
const visitId = '22222222-2222-4222-8222-222222222222';
const slot = { starts_at: '2099-11-02T10:00:00+07:00', ends_at: '2099-11-02T10:30:00+07:00' };
const response = (status, body) => ({
  status,
  body: JSON.stringify(body),
  json() {
    return JSON.parse(this.body);
  },
});

async function loadClinic(responses, env = {}) {
  const calls = [];
  const checks = [];
  const metrics = {};
  const context = vm.createContext({ __ENV: env, __VU: 1, __ITER: 0, console });
  class Metric {
    constructor(name) {
      this.name = name;
      metrics[name] = [];
    }
    add(value) {
      metrics[name_of(this)].push(value);
    }
  }
  function name_of(m) {
    return m.name;
  }
  const request = (method, url, body, params) => {
    calls.push({ method, url, body, params });
    assert.ok(responses.length, `Unexpected ${method} ${url}`);
    return responses.shift();
  };
  const http = {
    get: (url, params) => request('GET', url, null, params),
    post: (url, body, params) => request('POST', url, body, params),
    del: (url, body, params) => request('DELETE', url, body, params),
    expectedStatuses: (...statuses) => statuses,
  };
  const definitions = {
    'k6/http': { default: http },
    k6: {
      check: (value, predicates) => {
        const results = Object.entries(predicates).map(([name, fn]) => {
          const ok = Boolean(fn(value));
          checks.push({ name, ok });
          return ok;
        });
        return results.every(Boolean);
      },
      sleep: () => {},
    },
    'k6/metrics': { Counter: Metric, Rate: Metric, Trend: Metric },
  };
  const modules = new Map();
  for (const [name, exports] of Object.entries(definitions)) {
    modules.set(
      name,
      new vm.SyntheticModule(
        Object.keys(exports),
        function () {
          for (const [key, value] of Object.entries(exports)) this.setExport(key, value);
        },
        { context },
      ),
    );
  }
  for (const name of ['slots.js', 'clinic.js']) {
    modules.set(
      `./${name}`,
      new vm.SourceTextModule(await readFile(new URL(`../${name}`, import.meta.url), 'utf8'), {
        context,
      }),
    );
  }
  const module = modules.get('./clinic.js');
  await module.link((name) => {
    assert.ok(modules.has(name), `Unexpected import: ${name}`);
    return modules.get(name);
  });
  await module.evaluate();
  return { script: module.namespace, calls, checks, metrics };
}

test('browseClinicCatalog queries specialties, doctors, and doctor slots', async () => {
  const { script, calls, checks } = await loadClinic(
    [
      response(200, [{ id: 'spec-1', name: 'General' }]),
      response(200, [{ id: docId, full_name: 'Dr. An', is_active: true }]),
      response(200, [slot]),
    ],
    { TARGET_DATE: '2099-11-02' },
  );

  const result = script.browseClinicCatalog();
  assert.equal(calls.length, 3);
  assert.match(calls[0].url, /\/api\/specialties$/);
  assert.match(calls[1].url, /\/api\/doctors$/);
  assert.match(calls[2].url, new RegExp(`/api/doctors/${docId}/slots\\?date=2099-11-02$`));
  assert.equal(result.doctorId, docId);
  assert.ok(checks.every((c) => c.ok));
});

test('createAndCancelVisit signs in, creates a visit, and cancels it', async () => {
  const { script, calls, metrics, checks } = await loadClinic(
    [
      response(200, { id: 'u-1', role: 'patient' }),
      response(200, [{ id: 'spec-1', name: 'General' }]),
      response(200, [{ id: docId, full_name: 'Dr. An', is_active: true }]),
      response(200, [slot]),
      response(201, { id: visitId, status: 'booked' }),
      response(204, ''),
    ],
    {
      TARGET_DATE: '2099-11-02',
      PATIENT_EMAIL: 'pat@example.com',
      PATIENT_PASSWORD: 'secret',
    },
  );

  script.createAndCancelVisit();
  assert.equal(calls.length, 6);
  assert.match(calls[0].url, /\/api\/auth\/login$/);
  assert.match(calls[4].url, /\/api\/visits$/);
  assert.match(calls[5].url, new RegExp(`/api\/visits/${visitId}$`));
  assert.equal(metrics.bookings_completed.filter((v) => v === 1).length, 1);
  assert.ok(checks.every((c) => c.ok));
});

test('createAndCancelVisit tracks 429 rate limits without failing on 5xx', async () => {
  const { script, calls, metrics } = await loadClinic(
    [
      response(200, { id: 'u-1', role: 'patient' }),
      response(200, [{ id: 'spec-1', name: 'General' }]),
      response(200, [{ id: docId, full_name: 'Dr. An', is_active: true }]),
      response(200, [slot]),
      response(429, { detail: 'Too many requests' }),
    ],
    {
      TARGET_DATE: '2099-11-02',
      PATIENT_EMAIL: 'pat@example.com',
      PATIENT_PASSWORD: 'secret',
    },
  );

  script.createAndCancelVisit();
  assert.equal(calls.length, 5);
  assert.equal(metrics.rate_limited_requests.filter((v) => v === 1).length, 1);
  assert.equal(metrics.bookings_completed.filter((v) => v === 1).length, 0);
});
