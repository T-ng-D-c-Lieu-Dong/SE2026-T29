import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend, Rate } from 'k6/metrics';

// Custom metrics for granular observability
export const slotsDuration = new Trend('slots_duration', true);
export const slotsSuccessRate = new Rate('slots_success_rate');
export const httpServerErrors = new Rate('http_server_errors');

// Default test configuration and thresholds aligned with E15
export const options = {
  vus: parseInt(__ENV.VUS || '5', 10),
  duration: __ENV.DURATION || '30s',
  thresholds: {
    // E15 requirement: 95% latency under 500ms
    http_req_duration: ['p(95)<500'],
    slots_duration: ['p(95)<500'],
    // Error rate must remain below 1%
    http_req_failed: ['rate<0.01'],
    slots_success_rate: ['rate>0.99'],
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8000';

/**
 * Helper to compute the target query date.
 * Defaults to tomorrow (YYYY-MM-DD) or offsetDays ahead.
 */
export function getTargetDate(offsetDays = 1) {
  if (__ENV.TARGET_DATE) {
    return __ENV.TARGET_DATE;
  }
  const target = new Date();
  target.setDate(target.getDate() + offsetDays);
  const year = target.getFullYear();
  const month = String(target.getMonth() + 1).padStart(2, '0');
  const day = String(target.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Pick a date across a configurable window (DATE_WINDOW_DAYS, default 1).
 */
export function pickTargetDate(randomFn = Math.random) {
  if (__ENV.TARGET_DATE) {
    return __ENV.TARGET_DATE;
  }
  const windowDays = Math.max(1, parseInt(__ENV.DATE_WINDOW_DAYS || '1', 10) || 1);
  const offset = 1 + Math.floor(randomFn() * windowDays);
  return getTargetDate(offset);
}

/**
 * Execute a single query to the slots endpoint and validate the response contract.
 */
export function queryAvailableSlots(baseUrl = BASE_URL, dateStr = getTargetDate()) {
  const url = `${baseUrl}/api/slots?date=${dateStr}`;
  const params = {
    headers: {
      'Accept': 'application/json',
      'User-Agent': 'k6-loadtest/1.0',
    },
    tags: { name: 'GET /api/slots' },
    timeout: '10s',
    redirects: 0,
    responseCallback: http.expectedStatuses(200),
  };

  const startTime = Date.now();
  const res = http.get(url, params);
  httpServerErrors.add(res.status >= 500 && res.status < 600);
  const duration = Date.now() - startTime;

  slotsDuration.add(duration);

  let isJsonArray = false;
  let allSlotsHaveTimestamps = false;

  if (res.status === 200) {
    try {
      const data = JSON.parse(res.body);
      if (Array.isArray(data)) {
        isJsonArray = true;
        allSlotsHaveTimestamps = data.every(
          (slot) => typeof slot === 'object' && slot !== null && typeof slot.starts_at === 'string'
        );
      }
    } catch (_err) {
      isJsonArray = false;
    }
  }

  const success = check(res, {
    'status is 200': (r) => r.status === 200,
    'response body is json array': () => isJsonArray,
    'slots have valid starts_at': () => allSlotsHaveTimestamps,
  });

  slotsSuccessRate.add(success);
  return { response: res, success };
}

/**
 * Build a compact structured summary for E15 evidence reporting.
 */
export function buildSlotsSummary(data = {}) {
  const metrics = data.metrics || {};
  const durationP95 = metrics.slots_duration?.values?.['p(95)'] ?? null;
  const successRate = metrics.slots_success_rate?.values?.rate ?? null;
  const serverErrRate = metrics.http_server_errors?.values?.rate ?? 0;

  return {
    scenario: 'slots_read',
    p95_ms: durationP95,
    success_rate: successRate,
    server_error_rate: serverErrRate,
    e15_passed:
      (durationP95 === null || durationP95 < 500) &&
      (successRate === null || successRate > 0.99) &&
      serverErrRate < 0.01,
  };
}

export function handleSummary(data) {
  const summaryPath = __ENV.SUMMARY_PATH || '';
  const summary = buildSlotsSummary(data);
  const serialized = JSON.stringify(summary, null, 2);
  if (summaryPath) {
    return { [summaryPath]: serialized, stdout: `${serialized}\n` };
  }
  return { stdout: `${serialized}\n` };
}

/**
 * Default scenario execution loop
 */
export default function () {
  queryAvailableSlots();
  sleep(1);
}
