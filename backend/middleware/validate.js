/**
 * Input validation (Stage 1.4).
 *
 * validateBody(fields) checks req.body against a field list from schemas.js and
 * either replaces it with the cleaned values or answers 400 with a message that
 * names each field to fix, using the same labels as the forms:
 *   { error: "Registration Number: use the Indian format, e.g. KA01AB1234.",
 *     fields: { registration_number: "use the Indian format, e.g. KA01AB1234" } }
 */

// State and union-territory codes used on Indian number plates (including older ones still on the road).
const STATE_CODES = new Set([
  'AN', 'AP', 'AR', 'AS', 'BR', 'CG', 'CH', 'DD', 'DL', 'DN', 'GA', 'GJ', 'HP', 'HR', 'JH', 'JK',
  'KA', 'KL', 'LA', 'LD', 'MH', 'ML', 'MN', 'MP', 'MZ', 'NL', 'OD', 'OR', 'PB', 'PY', 'RJ', 'SK',
  'TN', 'TR', 'TS', 'UA', 'UK', 'UP', 'WB',
]);

/** Uppercases and removes spaces, hyphens and dots: "ka-01 ab 1234" → "KA01AB1234". */
function normalizePlate(str) {
  return String(str).toUpperCase().replace(/[\s.-]/g, '');
}

/** Indian registration number, already normalised: KA01AB1234, DL3CAF0001, MH12A123, 22BH1234AA (BH series). */
function isIndianRegistration(plate) {
  if (/^\d{2}BH\d{4}[A-Z]{1,2}$/.test(plate)) return true;
  const m = plate.match(/^([A-Z]{2})\d{1,2}[A-Z]{0,3}\d{1,4}$/);
  return Boolean(m && STATE_CODES.has(m[1]));
}

/** Indian mobile number: 10 digits starting 6–9, optionally with +91 / 91 / 0. Returns the 10 digits or null. */
function normalizeMobile(str) {
  const m = String(str).replace(/[\s()-]/g, '').match(/^(?:\+91|91|0)?([6-9]\d{9})$/);
  return m ? m[1] : null;
}

/** Returns true if val is a finite number >= 0 */
function isNonNegativeNumber(val) {
  const n = parseFloat(val);
  return !isNaN(n) && isFinite(n) && n >= 0;
}

/** Returns true if str is a real calendar date in YYYY-MM-DD form (2026-02-30 is not) */
function isValidDate(str) {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const d = new Date(`${str}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === str;
}

/** Returns true if string looks like a valid email */
function isValidEmail(str) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str);
}

/** Trims a string value; returns '' if not a string */
function trim(val) {
  return typeof val === 'string' ? val.trim() : '';
}

const inr = n => n.toLocaleString('en-IN');

// Each checker gets a non-blank raw value and returns { value } or { problem }.
const CHECKS = {
  text(raw, def) {
    if (typeof raw !== 'string' && typeof raw !== 'number') return { problem: 'must be text' };
    const value = String(raw).trim();
    if (value.length > def.max) return { problem: `must be ${def.max} characters or fewer` };
    return { value };
  },

  // Passwords are not trimmed: spaces may be part of them.
  secret(raw, def) {
    if (typeof raw !== 'string') return { problem: 'must be text' };
    if (raw.length > def.max) return { problem: `must be ${def.max} characters or fewer` };
    if (def.min && raw.length < def.min) return { problem: `must be at least ${def.min} characters` };
    return { value: raw };
  },

  number(raw, def) {
    const n = typeof raw === 'number' ? raw
      : typeof raw === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(raw) ? Number(raw)
      : NaN;
    if (!Number.isFinite(n)) return { problem: 'must be a number' };
    if (n < 0) return { problem: "can't be negative" };
    if (def.positive && n === 0) return { problem: 'must be more than 0' };
    if (n > def.max) return { problem: `must be ${inr(def.max)} or less` };
    return { value: n };
  },

  // A record picked from a list (vehicle, driver, trip)
  id(raw) {
    const n = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\s*\d+\s*$/.test(raw) ? Number(raw) : NaN;
    if (!Number.isSafeInteger(n) || n < 1) return { problem: 'choose one from the list' };
    return { value: n };
  },

  date(raw) {
    const value = typeof raw === 'string' ? raw.trim().slice(0, 10) : '';
    if (!isValidDate(value)) return { problem: 'enter a real date as YYYY-MM-DD' };
    const year = Number(value.slice(0, 4));
    if (year < 2000 || year > 2100) return { problem: 'enter a date between 2000 and 2100' };
    return { value };
  },

  enum(raw, def) {
    if (!def.values.includes(raw)) return { problem: `must be one of: ${def.values.join(', ')}` };
    return { value: raw };
  },

  registration(raw) {
    const value = normalizePlate(raw);
    if (!isIndianRegistration(value)) return { problem: 'use the Indian format, e.g. KA01AB1234 or 22BH1234AA' };
    return { value };
  },

  // Licence numbers vary by state and year, so only the shape is checked here.
  licence(raw) {
    const value = normalizePlate(raw);
    if (!/^[A-Z]{2}[A-Z0-9]{3,18}$/.test(value)) {
      return { problem: 'enter the licence number as printed, starting with the state code, e.g. KA0120190001234' };
    }
    return { value };
  },

  mobile(raw) {
    const value = normalizeMobile(raw);
    if (!value) return { problem: 'enter a 10-digit Indian mobile number, e.g. 9876543210' };
    return { value };
  },

  email(raw) {
    const value = trim(raw).toLowerCase();
    if (!isValidEmail(value)) return { problem: 'enter a valid email address' };
    return { value };
  },
};

const isBlank = v => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

/**
 * Checks `body` against `fields` ({ name: def }). With partial (PUT), absent fields are skipped.
 * Returns { value } with only the known fields, or { errors: { name: problem } }.
 */
function check(body, fields, { partial = false } = {}) {
  const value  = {};
  const errors = {};
  body = body && typeof body === 'object' ? body : {};

  for (const [name, def] of Object.entries(fields)) {
    const raw = body[name];
    if (partial && raw === undefined) continue;

    if (isBlank(raw)) {
      if (def.required) errors[name] = partial ? "can't be empty" : 'is required';
      else if (partial || def.type === 'text' || def.type === 'mobile') value[name] = null; // clears optional text
      continue;
    }

    const result = CHECKS[def.type](raw, def);
    if (result.problem) errors[name] = result.problem;
    else value[name] = result.value;
  }

  // An optional number left blank on an update means "unchanged", not "set to null"
  for (const [name, def] of Object.entries(fields)) {
    if (value[name] === null && def.type === 'number') delete value[name];
  }

  return Object.keys(errors).length ? { errors } : { value };
}

/** Builds the 400 message: each problem prefixed with the field's form label. */
function describe(errors, fields) {
  const parts = Object.entries(errors).map(([name, problem]) => `${fields[name].label}: ${problem}.`);
  return parts.length === 1 ? parts[0] : `Please fix ${parts.length} fields. ${parts.join(' ')}`;
}

/** Express middleware: validate req.body against `fields`; on success req.body holds the cleaned values. */
function validateBody(fields, options) {
  const middleware = (req, res, next) => {
    const { value, errors } = check(req.body, fields, options);
    if (errors) return res.status(400).json({ error: describe(errors, fields), fields: errors });
    req.body = value;
    next();
  };
  middleware.validatesBody = true; // lets the tests check every write route has one
  return middleware;
}

/** For router.param('id', ...): any :id must be a positive whole number. */
function validateIdParam(req, res, next, id) {
  if (!/^[1-9]\d{0,9}$/.test(id)) {
    return res.status(400).json({ error: `"${id}" is not a valid record id.` });
  }
  next();
}

module.exports = {
  isNonNegativeNumber, isValidDate, isValidEmail, trim,
  normalizePlate, isIndianRegistration, normalizeMobile,
  check, validateBody, validateIdParam,
};
