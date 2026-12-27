import { colorFor } from '../theme';
import { timeToMinutes } from './date';

const DAY_NAMES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

function atMinutes(dateISO, minutes) {
  const parts = String(dateISO || '').split('-').map(Number);
  const year = parts[0] || 1970;
  const month = (parts[1] || 1) - 1;
  const day = parts[2] || 1;
  const mins = Number.isFinite(minutes) ? minutes : 0;
  return new Date(year, month, day, Math.floor(mins / 60), mins % 60, 0, 0);
}

function sameDay(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function dayLabel(startsAt, reference) {
  if (sameDay(startsAt, reference)) return 'TODAY';
  const tomorrow = new Date(reference.getFullYear(), reference.getMonth(), reference.getDate() + 1);
  if (sameDay(startsAt, tomorrow)) return 'TOMORROW';
  return `${DAY_NAMES[startsAt.getDay()]} ${startsAt.getDate()} ${MONTH_NAMES[startsAt.getMonth()]}`;
}

/**
 * Events that are still relevant at `now` (not yet ended), soonest
 * start first. Each entry: { event, startsAt, endsAt }.
 */
export function upcomingEvents(events, now = new Date()) {
  const nowMs = now.getTime();
  return (events || [])
    .map((event) => ({
      event,
      startsAt: atMinutes(event.date, timeToMinutes(event.start)),
      endsAt: atMinutes(event.date, timeToMinutes(event.end)),
    }))
    .filter((item) => item.endsAt.getTime() > nowMs)
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

const EMPTY_PROPS = {
  hasEvent: false,
  kicker: 'SCHEDULE',
  title: 'No upcoming events',
  timeLabel: 'Tap to open Schedule',
  colorHex: '#3A3A3C',
  url: 'ischedule://',
};

/**
 * Widget display props for one upcoming item (or the empty state).
 * `reference` is the moment this entry is being shown — used for the
 * NOW/TODAY/TOMORROW kicker.
 */
export function widgetPropsFor(item, reference = new Date()) {
  if (!item) return { ...EMPTY_PROPS };
  const { event, startsAt, endsAt } = item;
  const ongoing = startsAt.getTime() <= reference.getTime() && endsAt.getTime() > reference.getTime();
  return {
    hasEvent: true,
    kicker: ongoing ? 'NOW' : dayLabel(startsAt, reference),
    title: event.title || 'Untitled event',
    timeLabel: `${event.start} – ${event.end}`,
    colorHex: colorFor(event.color).hex,
    url: `ischedule://event/${encodeURIComponent(String(event.id))}`,
  };
}

/**
 * Timeline entries for the widget: the soonest event shows now, then
 * each following event takes over when the previous one ends, and the
 * empty state returns after the last one. Capped so the widget rolls
 * forward on its own even while the app is closed.
 */
export function buildWidgetTimeline(events, now = new Date()) {
  const upcoming = upcomingEvents(events, now).slice(0, 8);
  if (upcoming.length === 0) {
    return [{ date: now, props: widgetPropsFor(null, now) }];
  }

  const entries = [];
  let lastTime = -Infinity;
  upcoming.forEach((item, index) => {
    const entryDate = index === 0 ? now : upcoming[index - 1].endsAt;
    if (entryDate.getTime() > lastTime) {
      entries.push({ date: entryDate, props: widgetPropsFor(item, entryDate) });
      lastTime = entryDate.getTime();
    }
  });

  const last = upcoming[upcoming.length - 1];
  if (last.endsAt.getTime() > lastTime) {
    entries.push({ date: last.endsAt, props: widgetPropsFor(null, last.endsAt) });
  }
  return entries;
}
