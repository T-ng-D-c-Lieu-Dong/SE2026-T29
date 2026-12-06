import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const response = (status, body) => ({
  status,
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

async function loadSlots(responses, env = {}) {
  const calls = [];
  const checks = [];
  const metrics = {};
  const context = vm.createContext({ __ENV: env, console });

  class Metric {
    constructor(name) {
      this.name = name;
      metrics[name] = [];
    }
    add(value) {
      metrics[this.name].push(value);
    }
  }

  const http = {
    get: (url, params) => {
      calls.push({ url, params });
      assert.ok(responses.length, `Unexpected GET ${url}`);
      return responses.shift();
    },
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
    'k6/metrics': { Rate: Metric, Trend: Metric },
  };

  const modules = new Map();
  for (const [name, exportsObj] of Object.entries(definitions)) {
    modules.set(
      name,
      new vm.SyntheticModule(Object.keys(exportsObj), function () {
        for (const [key, val] of Object.entries(exportsObj)) {
          this.setExport(key, val);
        }
      }, { context }),
    );
  }

  const source = await readFile(new URL('../slots.js', import.meta.url), 'utf8');
  const mod = new vm.SourceTextModule(source, { context, identifier: 'slots.js' });
  await mod.link((specifier) => modules.get(specifier));
  await mod.evaluate();
  return { mod: mod.namespace, calls, checks, metrics };
}

test('getTargetDate uses TARGET_DATE when set and defaults to tomorrow YYYY-MM-DD', async () => {
  const custom = await loadSlots([], { TARGET_DATE: '2026-12-01' });
  assert.equal(custom.mod.getTargetDate(), '2026-12-01');

  const fallback = await loadSlots([], {});
  assert.match(fallback.mod.getTargetDate(), /^\d{4}-\d{2}-\d{2}$/);
});

test('queryAvailableSlots succeeds for valid 200 JSON array', async () => {
  const { mod, calls, checks, metrics } = await loadSlots([
    response(200, [{ starts_at: '2026-12-01T09:00:00+07:00' }]),
  ]);

  const result = mod.queryAvailableSlots('http://localhost:8000', '2026-12-01');
  assert.equal(result.success, true);
  assert.equal(calls[0].url, 'http://localhost:8000/api/slots?date=2026-12-01');
  assert.equal(checks.every((c) => c.ok), true);
  assert.deepEqual(metrics.http_server_errors, [false]);
  assert.deepEqual(metrics.slots_success_rate, [true]);
});

test('queryAvailableSlots flags 500 server error and invalid JSON body', async () => {
  const { mod, metrics } = await loadSlots([
    response(500, { detail: 'fault injected' }),
    response(200, 'not-json'),
  ]);

  const errRes = mod.queryAvailableSlots('http://localhost:8000', '2026-12-01');
  assert.equal(errRes.success, false);
  assert.deepEqual(metrics.http_server_errors, [true]);

  const badJsonRes = mod.queryAvailableSlots('http://localhost:8000', '2026-12-01');
  assert.equal(badJsonRes.success, false);
  assert.deepEqual(metrics.slots_success_rate, [false, false]);
});

test('buildSlotsSummary and handleSummary format E15 report and custom path', async () => {
  const { mod } = await loadSlots([], { SUMMARY_PATH: 'reports/slots-summary.json' });
  const data = {
    metrics: {
      slots_duration: { values: { 'p(95)': 120.5 } },
      slots_success_rate: { values: { rate: 0.998 } },
      http_server_errors: { values: { rate: 0.0 } },
    },
  };

  const summary = mod.buildSlotsSummary(data);
  assert.equal(summary.e15_passed, true);
  assert.equal(summary.p95_ms, 120.5);

  const outputs = mod.handleSummary(data);
  assert.ok('reports/slots-summary.json' in outputs);
  assert.ok('stdout' in outputs);
});

test('pickTargetDate spans configured DATE_WINDOW_DAYS and buildSlotsSummary fails on 5xx >= 1%', async () => {
  const { mod } = await loadSlots([], { DATE_WINDOW_DAYS: '7' });
  const day1 = mod.pickTargetDate(() => 0.0);
  const day7 = mod.pickTargetDate(() => 0.99);
  assert.match(day1, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(day7, /^\d{4}-\d{2}-\d{2}$/);
  assert.notEqual(day1, day7);

  const failedSummary = mod.buildSlotsSummary({
    metrics: {
      slots_duration: { values: { 'p(95)': 100 } },
      slots_success_rate: { values: { rate: 0.995 } },
      http_server_errors: { values: { rate: 0.02 } },
    },
  });
  assert.equal(failedSummary.e15_passed, false);
});


