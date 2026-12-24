/** The stock photo new events start with says nothing about the event, so listings leave it out. */
const STOCK_BANNER = 'photo-1531482615713-2afd69097998';
export const ownBanner = (banner?: string): string | null =>
  banner && !banner.includes(STOCK_BANNER) ? banner : null;

/** "2026-12-31" as { day: "31", weekday: "Thu", month: "December 2026" }, or null when it isn't a date. */
export function dateParts(date?: string) {
  const d = new Date(date || '');
  if (isNaN(d.getTime())) return null;
  const part = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString('en-US', o);
  return {
    day: part({ day: 'numeric' }),
    weekday: part({ weekday: 'short' }),
    month: part({ month: 'long', year: 'numeric' }),
  };
}

/** "09:00 AM" as "9:00 AM". */
export const shortTime = (time?: string) => (time || '').replace(/^0/, '');
