/**
 * Date / time helpers. Weeks start on Monday and every date is handled in the
 * device's local timezone, stored as a plain "YYYY-MM-DD" string.
 */

export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** Monday-first weekday abbreviations. */
export const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const WEEKDAY_LONG = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

const pad = (n) => String(n).padStart(2, '0');

/** Monday-first index: Monday = 0 ... Sunday = 6 */
export function weekdayIndex(date) {
  return (date.getDay() + 6) % 7;
}

export function startOfDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Monday of the week containing `date`. */
export function startOfWeek(date) {
  const d = startOfDay(date);
  d.setDate(d.getDate() - weekdayIndex(d));
  return d;
}

export function addDays(date, amount) {
  const d = new Date(date);
  d.setDate(d.getDate() + amount);
  return d;
}

export function addMonths(date, amount) {
  const d = new Date(date);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + amount);
  // Clamp to the last day of the target month when the original day overflows.
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, lastDay));
  return d;
}

export function isSameDay(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function toISODate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function fromISODate(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function todayISO() {
  return toISODate(new Date());
}

/** "09:00" -> 540 (minutes since midnight). */
export function timeToMinutes(value) {
  if (typeof value === 'number') return clampMinutes(value);
  const match = String(value || '').match(/^(\d{1,2}):(\d{2})/);
  if (!match) return 9 * 60;
  return clampMinutes(Number(match[1]) * 60 + Number(match[2]));
}

export function minutesToTime(minutes) {
  const m = clampMinutes(minutes);
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

export function clampMinutes(minutes) {
  const max = 24 * 60 - 1;
  return Math.max(0, Math.min(max, Math.round(minutes)));
}

/** 540 -> "9:00 AM" */
export function formatMinutes(minutes) {
  const m = clampMinutes(minutes);
  const h24 = Math.floor(m / 60);
  const mins = m % 60;
  const period = h24 < 12 ? 'AM' : 'PM';
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h}:${pad(mins)} ${period}`;
}

/** 540 -> "9:00" (24h-ish compact, used inside dense chips) */
export function formatMinutesShort(minutes) {
  const m = clampMinutes(minutes);
  return `${Math.floor(m / 60)}:${pad(m % 60)}`;
}

export function formatTimeRange(startMin, endMin) {
  return `${formatMinutes(startMin)} – ${formatMinutes(endMin)}`;
}

/** "Mon, 28 Dec" style label for a day list heading. */
export function formatDayHeading(iso) {
  const d = fromISODate(iso);
  const today = todayISO();
  const tomorrow = toISODate(addDays(new Date(), 1));
  if (iso === today) return 'Today';
  if (iso === tomorrow) return 'Tomorrow';
  return `${WEEKDAY_SHORT[weekdayIndex(d)]}, ${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
}

/** "Dec 21-27" (same month) or "Dec 28-Jan 3" (spanning months) */
export function formatWeekRange(weekStart) {
  const end = addDays(weekStart, 6);
  const startMonth = MONTHS_SHORT[weekStart.getMonth()];
  if (weekStart.getMonth() === end.getMonth()) {
    return `${startMonth} ${weekStart.getDate()}-${end.getDate()}`;
  }
  return `${startMonth} ${weekStart.getDate()}-${MONTHS_SHORT[end.getMonth()]} ${end.getDate()}`;
}

/** Cells for a Monday-first month grid. Empty slots are `null`. */
export function buildMonthMatrix(year, month) {
  const first = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = [];

  for (let i = 0; i < weekdayIndex(first); i += 1) cells.push(null);
  for (let d = 1; d <= daysInMonth; d += 1) cells.push(new Date(year, month, d));
  while (cells.length % 7 !== 0) cells.push(null);

  return cells;
}

/** Sorts by day, then by start time. Returns a new array. */
export function sortEvents(events) {
  return [...events].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return timeToMinutes(a.start) - timeToMinutes(b.start);
  });
}

export function eventsOn(events, iso) {
  return sortEvents(events.filter((e) => e.date === iso));
}
