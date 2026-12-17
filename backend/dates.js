/**
 * "Today" for the business, not for the server. A hosted server usually runs in UTC, where
 * new Date().toISOString() is still yesterday until 05:30 in India. APP_TIME_ZONE overrides.
 */
const TIME_ZONE = process.env.APP_TIME_ZONE || 'Asia/Kolkata';

// 'en-CA' formats as YYYY-MM-DD.
const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Today's date as 'YYYY-MM-DD' in the business time zone (or the date of `at`). */
const today = (at = new Date()) => formatter.format(at);

module.exports = { today, TIME_ZONE };
