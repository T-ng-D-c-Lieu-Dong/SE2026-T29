import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';
import { getTargetDate, httpServerErrors } from './slots.js';

function positiveInteger(name, fallback) {
  const value = Number(__ENV[name] || fallback);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}

const TARGET_RPS = positiveInteger('TARGET_RPS', 10);
const DURATION = __ENV.DURATION || '5m';
const PRE_ALLOCATED_VUS = positiveInteger('PRE_ALLOCATED_VUS', 5);
const MAX_VUS = positiveInteger('MAX_VUS', 20);
if (MAX_VUS < PRE_ALLOCATED_VUS) throw new Error('MAX_VUS must be >= PRE_ALLOCATED_VUS');

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:8000').replace(/\/+$/, '');
const REQUEST_TIMEOUT = '10s';
const TARGET_DATE = getTargetDate();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const bookingConflicts = new Counter('booking_conflicts');
export const bookingsCompleted = new Counter('bookings_completed');
export const rateLimitedRequests = new Counter('rate_limited_requests');

const arrivalProfile = {
  executor: 'constant-arrival-rate',
  timeUnit: '5s',
  duration: DURATION,
  preAllocatedVUs: PRE_ALLOCATED_VUS,
  maxVUs: MAX_VUS,
  gracefulStop: '30s',
};

function makeScenarios() {
  const scenarios = {
    catalog: { ...arrivalProfile, exec: 'browseClinicCatalog', rate: TARGET_RPS * 2 },
  };
  if (__ENV.PATIENT_EMAIL && __ENV.PATIENT_PASSWORD) {
    scenarios.visit_booking = {
      ...arrivalProfile,
      exec: 'createAndCancelVisit',
      rate: Math.max(1, Math.floor(TARGET_RPS / 2)),
    };
  }
  return scenarios;
}

export const options = {
  scenarios: makeScenarios(),
  thresholds: {
    'http_req_duration{name:GET /api/specialties}': ['p(95)<500'],
    'http_req_duration{name:GET /api/doctors}': ['p(95)<500'],
    'http_req_duration{name:GET /api/doctors/:id/slots}': ['p(95)<500'],
    'http_req_duration{name:POST /api/visits}': ['p(95)<500'],
    'http_req_duration{name:DELETE /api/visits/:id}': ['p(95)<500'],
    http_server_errors: ['rate<0.01'],
    checks: ['rate>0.99'],
    dropped_iterations: ['count==0'],
  },
};

let vuAuthenticated = false;

function trackResponseStatus(res) {
  httpServerErrors.add(res.status >= 500 || res.status === 0);
  if (res.status === 429) {
    rateLimitedRequests.add(1);
  }
}

function parseJsonArray(res) {
  try {
    const parsed = res.json();
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function parseJsonObject(res) {
  try {
    const parsed = res.json();
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function browseClinicCatalog() {
  rateLimitedRequests.add(0);
  const specRes = http.get(`${BASE_URL}/api/specialties`, {
    headers: { Accept: 'application/json' },
    tags: { name: 'GET /api/specialties' },
    timeout: REQUEST_TIMEOUT,
  });
  trackResponseStatus(specRes);
  const specialties = specRes.status === 200 ? parseJsonArray(specRes) : null;
  check(specRes, {
    'specialties status is 200': (r) => r.status === 200,
    'specialties returns array': () => specialties !== null,
  });

  const docRes = http.get(`${BASE_URL}/api/doctors`, {
    headers: { Accept: 'application/json' },
    tags: { name: 'GET /api/doctors' },
    timeout: REQUEST_TIMEOUT,
  });
  trackResponseStatus(docRes);
  const doctors = docRes.status === 200 ? parseJsonArray(docRes) : null;
  const docOk = check(docRes, {
    'doctors status is 200': (r) => r.status === 200,
    'doctors returns array': () => doctors !== null,
  });
  if (!docOk || !doctors || doctors.length === 0) return null;

  const active = doctors.filter((d) => d && d.is_active !== false && UUID.test(String(d.id || '')));
  if (active.length === 0) return null;
  const doctor = active[Math.floor(Math.random() * active.length)];

  const slotsRes = http.get(
    `${BASE_URL}/api/doctors/${doctor.id}/slots?date=${TARGET_DATE}`,
    {
      headers: { Accept: 'application/json' },
      tags: { name: 'GET /api/doctors/:id/slots' },
      timeout: REQUEST_TIMEOUT,
    },
  );
  trackResponseStatus(slotsRes);
  const slots = slotsRes.status === 200 ? parseJsonArray(slotsRes) : null;
  check(slotsRes, {
    'doctor slots status is 200': (r) => r.status === 200,
    'doctor slots returns array': () => slots !== null,
  });
  return { doctorId: doctor.id, slots };
}

function ensureSession() {
  if (vuAuthenticated) return true;
  const email = __ENV.PATIENT_EMAIL;
  const password = __ENV.PATIENT_PASSWORD;
  if (!email || !password) return false;

  const loginRes = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({ email, password }),
    {
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      tags: { name: 'POST /api/auth/login' },
      timeout: REQUEST_TIMEOUT,
    },
  );
  trackResponseStatus(loginRes);
  const ok = check(loginRes, { 'patient login succeeded': (r) => r.status === 200 });
  if (ok) {
    vuAuthenticated = true;
  }
  return ok;
}

export function createAndCancelVisit() {
  bookingsCompleted.add(0);
  bookingConflicts.add(0);
  rateLimitedRequests.add(0);

  if (!ensureSession()) return;
  const catalog = browseClinicCatalog();
  if (!catalog || !catalog.slots || catalog.slots.length === 0) return;

  const slot = catalog.slots[Math.floor(Math.random() * catalog.slots.length)];
  const created = http.post(
    `${BASE_URL}/api/visits`,
    JSON.stringify({
      doctor_id: catalog.doctorId,
      starts_at: slot.starts_at,
      reason: `k6-visit-${__VU}-${__ITER}`,
    }),
    {
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      tags: { name: 'POST /api/visits' },
      responseCallback: http.expectedStatuses(201, 409, 429),
      timeout: REQUEST_TIMEOUT,
    },
  );
  trackResponseStatus(created);

  if (created.status === 429) return;
  if (created.status === 409) {
    bookingConflicts.add(1);
    check(created, { 'visit create returned 201 or 409': () => true });
    return;
  }

  const createdJson = created.status === 201 ? parseJsonObject(created) : null;
  const visitId = createdJson && typeof createdJson.id === 'string' ? createdJson.id : '';
  const createdOk = check(created, {
    'visit create returned 201 or 409': (r) => r.status === 201,
    'visit response contains id': () => UUID.test(visitId),
  });
  if (!createdOk) return;

  const cancelled = http.del(`${BASE_URL}/api/visits/${visitId}`, null, {
    headers: { Accept: 'application/json' },
    tags: { name: 'DELETE /api/visits/:id' },
    responseCallback: http.expectedStatuses(204, 409, 429),
    timeout: REQUEST_TIMEOUT,
  });
  trackResponseStatus(cancelled);
  if (cancelled.status === 429) return;

  if (check(cancelled, { 'visit cancel returned 204': (r) => r.status === 204 })) {
    bookingsCompleted.add(1);
  }
}

export function handleSummary(data) {
  const path = __ENV.SUMMARY_OUT || 'reports/k6-clinic-summary.json';
  return { [path]: JSON.stringify(data, null, 2) };
}
