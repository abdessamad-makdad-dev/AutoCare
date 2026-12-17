export const bookingTimeZone = 'Africa/Casablanca';
const minute = 60_000;
const day = 24 * 60 * minute;
const block = 15 * minute;
const dayFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: bookingTimeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function localTime(timestamp) {
  const parts = Object.fromEntries(dayFormatter.formatToParts(timestamp).map(({ type, value }) => [type, value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minuteOfDay: Number(parts.hour) * 60 + Number(parts.minute) };
}

export function bookingDateRange(now = Date.now()) {
  const min = localTime(now).date;
  const max = new Date(Date.parse(min) + 30 * day).toISOString().slice(0, 10);
  return { min, max };
}

export function isBookableDate(value, now = Date.now()) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) return false;
  const { min, max } = bookingDateRange(now);
  return value >= min && value <= max;
}

export function parseBookingStart(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00(?:\.000)?Z$/.test(value)) return null;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 19) !== value.slice(0, 19)) return null;
  return timestamp;
}

export function bookingDate(timestamp) {
  return localTime(timestamp).date;
}

export function offeredSlots(center, date, durationMinutes, now = Date.now()) {
  const midnight = Date.parse(date);
  const opening = center.availability.find(({ day: weekday }) => weekday === new Date(midnight).getUTCDay());
  if (!opening || durationMinutes > opening.closesAt - opening.opensAt) return [];

  const slots = [];
  // Cover all UTC offsets, then keep only instants belonging to the local business day.
  for (let start = midnight - 14 * 60 * minute; start < midnight + day + 14 * 60 * minute; start += block) {
    if (start <= now) continue;
    const local = localTime(start);
    if (local.date !== date || local.minuteOfDay < opening.opensAt || local.minuteOfDay + durationMinutes > opening.closesAt) continue;

    const end = start + durationMinutes * minute;
    const localEnd = localTime(end - minute);
    if (localEnd.date !== date || localEnd.minuteOfDay !== local.minuteOfDay + durationMinutes - 1) continue;

    const timeBlocks = [];
    for (let timestamp = start; timestamp < end; timestamp += block) timeBlocks.push(new Date(timestamp));
    slots.push({ startsAt: new Date(start), endsAt: new Date(end), timeBlocks });
  }
  return slots;
}

export function freeLanes(center, slot, bookings) {
  const used = new Set(bookings.filter(({ startsAt, endsAt }) => startsAt < slot.endsAt && endsAt > slot.startsAt).map(({ lane }) => lane));
  return Array.from({ length: center.capacity }, (_, index) => index + 1).filter((lane) => !used.has(lane));
}
