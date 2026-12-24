const PAPERS = ['bg-paper-pink', 'bg-paper-sky', 'bg-paper-mint', 'bg-paper-peach', 'bg-paper-sun'] as const;

/** Each event keeps the same ticket colour everywhere it appears. */
export function ticketPaper(eventId: string): string {
  let hash = 0;
  for (const ch of eventId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return PAPERS[hash % PAPERS.length];
}

/** The stock photo new events start with says nothing about the event, so listings leave it out. */
const STOCK_BANNER = 'photo-1531482615713-2afd69097998';
export const ownBanner = (banner?: string): string | null =>
  banner && !banner.includes(STOCK_BANNER) ? banner : null;

/** "2026-12-31" as { day: "31", month: "Dec", weekday: "Thu" }, or null when it isn't a date. */
export function dateParts(date?: string) {
  const d = new Date(date || '');
  if (isNaN(d.getTime())) return null;
  const part = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString('en-US', o);
  return { day: part({ day: 'numeric' }), month: part({ month: 'short' }), weekday: part({ weekday: 'short' }) };
}
