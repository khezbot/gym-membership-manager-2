// Calendar-date helpers. Membership dates are whole days, so they are compared
// as calendar days in the gym's time zone, not as moments in time. This keeps
// the "today to 60 days ahead" rule the same on a laptop in Brisbane and on an
// EC2 server that runs in UTC.
const DAY_MS = 24 * 60 * 60 * 1000;
const GYM_TIMEZONE = process.env.GYM_TIMEZONE || 'Australia/Brisbane';

// 'YYYY-MM-DD' for the given moment, as seen in the gym's time zone.
const calendarDate = (moment = new Date(), timeZone = GYM_TIMEZONE) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(moment);

// Midnight UTC of a 'YYYY-MM-DD' string (or the date part of a Date), or null if invalid.
const toUtcDay = (value) => {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate());
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const d = new Date(t);
  // Rejects impossible dates such as 2026-02-30.
  return d.getUTCDate() === Number(m[3]) && d.getUTCMonth() === Number(m[2]) - 1 ? t : null;
};

// Whole days from today (in the gym's time zone) to the given date; null if the date is invalid.
const daysFromToday = (value, now = new Date(), timeZone = GYM_TIMEZONE) => {
  const target = toUtcDay(value);
  if (target === null) return null;
  return Math.round((target - toUtcDay(calendarDate(now, timeZone))) / DAY_MS);
};

// Today's date in the gym's time zone, in the same form membership dates are
// stored (midnight UTC of that calendar day). Membership start and end dates
// are compared with this, so a membership starts and ends at the gym's midnight.
const gymToday = (now = new Date(), timeZone = GYM_TIMEZONE) => new Date(toUtcDay(calendarDate(now, timeZone)));

// The time zone's offset from UTC (in ms) at the given moment, e.g. +10 h for Brisbane.
const offsetMs = (moment, timeZone = GYM_TIMEZONE) => {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(moment)
    .find((p) => p.type === 'timeZoneName').value; // "GMT+10:00" or "GMT"
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(name);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60000 : 0;
};

// Local midnight of a 'YYYY-MM-DD' date in the time zone, as a real moment.
// The offset is checked twice so days when daylight saving starts or ends come out right.
const localMidnight = (ymd, timeZone) => {
  const midnightUtc = toUtcDay(ymd);
  const guess = midnightUtc - offsetMs(new Date(midnightUtc), timeZone);
  return new Date(midnightUtc - offsetMs(new Date(guess), timeZone));
};

// The moment the current day (or month) began in the gym's time zone.
const startOfGymDay = (now = new Date(), timeZone = GYM_TIMEZONE) => localMidnight(calendarDate(now, timeZone), timeZone);

const startOfGymMonth = (now = new Date(), timeZone = GYM_TIMEZONE) =>
  localMidnight(`${calendarDate(now, timeZone).slice(0, 8)}01`, timeZone);

module.exports = {
  DAY_MS, GYM_TIMEZONE, calendarDate, toUtcDay, daysFromToday, gymToday, startOfGymDay, startOfGymMonth,
};
