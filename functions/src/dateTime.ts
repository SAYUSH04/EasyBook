/** How far `timeZone` is ahead of UTC at `instant`, in milliseconds. */
function zoneOffset(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(instant);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second')) - Math.floor(instant / 1000) * 1000;
}

/**
 * Epoch ms for a stored date. The event form saves deadlines as wall-clock
 * time with no offset ("2026-11-18T23:59"), which means the event's own time
 * zone, not the server's. Zones are stored as "Asia/Kolkata (IST)".
 * Returns null when there is no usable date.
 */
export function parseLocalDateTime(value: unknown, eventZone: unknown): number | null {
  if (typeof value !== 'string' || !value) return null;
  if (/(Z|[+-]\d{2}:?\d{2})$/.test(value) && value.includes('T')) {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? null : ms;
  }
  const asUtc = Date.parse(value.includes('T') ? `${value}Z` : `${value}T23:59:59Z`);
  if (Number.isNaN(asUtc)) return null;
  const zone = typeof eventZone === 'string' && eventZone.trim() ? eventZone.trim().split(' ')[0] : 'Asia/Kolkata';
  try {
    return asUtc - zoneOffset(asUtc - zoneOffset(asUtc, zone), zone);
  } catch {
    return asUtc - zoneOffset(asUtc, 'Asia/Kolkata');
  }
}
