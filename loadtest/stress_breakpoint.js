import http from 'k6/http';
import { check } from 'k6';
import { Rate } from 'k6/metrics';
import { getTargetDate } from './slots.js';

export const httpServerErrors = new Rate('http_server_errors');

const BASE_URL = (__ENV.BASE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
const TARGET_DATE = getTargetDate();
const SUMMARY_OUT = __ENV.SUMMARY_OUT || '';

export const options = {
  scenarios: {
    breakpoint_ramp: {
      executor: 'ramping-arrival-rate',
      startRate: 10,
      timeUnit: '1s',
      preAllocatedVUs: 20,
      maxVUs: 120,
      stages: [
        { target: 25, duration: '10s' },
        { target: 60, duration: '10s' },
        { target: 100, duration: '10s' },
        { target: 10, duration: '5s' },
      ],
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<500'],
    http_server_errors: ['rate<0.01'],
    checks: ['rate>0.99'],
  },
};

export default function () {
  const res = http.get(`${BASE_URL}/api/slots?date=${TARGET_DATE}`, {
    headers: { Accept: 'application/json' },
    tags: { name: 'GET /api/slots' },
    timeout: '5s',
  });
  httpServerErrors.add(res.status >= 500 || res.status === 0);
  check(res, {
    'status is 200': (r) => r.status === 200,
  });
}

export function handleSummary(data) {
  const summary = {
    achieved_rps: data.metrics.http_reqs?.values?.rate ?? 0,
    total_requests: data.metrics.http_reqs?.values?.count ?? 0,
    p95_ms: data.metrics.http_req_duration?.values?.['p(95)'] ?? 0,
    p99_ms: data.metrics.http_req_duration?.values?.['p(99)'] ?? 0,
    error_rate: data.metrics.http_server_errors?.values?.rate ?? 0,
    dropped_iterations: data.metrics.dropped_iterations?.values?.count ?? 0,
    thresholds_passed: Object.values(data.metrics || {}).every(
      (m) => !m.thresholds || Object.values(m.thresholds).every((t) => t.ok),
    ),
  };
  const out = { stdout: JSON.stringify(summary, null, 2) + '\n' };
  if (SUMMARY_OUT) {
    out[SUMMARY_OUT] = JSON.stringify(summary, null, 2) + '\n';
  }
  return out;
}
