/** Root-relative paths to try after each venue origin (common booking pages). */
export const RESERVATION_PATHS = [
  '/reservations',
  '/reservation',
  '/reserve',
  '/booking',
  '/book',
];

/** Major third-party booking widgets / links we detect in venue HTML. */
export const RESTAURANT_BOOKING_PROVIDER_PATTERNS = [
  { name: 'OpenTable', match: /opentable/i },
  { name: 'Resy', match: /resy/i },
  { name: 'SevenRooms', match: /sevenrooms/i },
  { name: 'TheFork', match: /thefork/i },
  { name: 'Tock', match: /tock/i },
  { name: 'Bookatable', match: /bookatable/i },
];

/**
 * Venue URLs first, then origin + each {@link RESERVATION_PATHS} (deduped, stable order).
 * @param {string[]} baseUrls
 * @returns {string[]}
 */
export function buildOrderedScrapeUrls(baseUrls) {
  const seen = new Set();
  const ordered = [];
  for (const u of baseUrls) {
    const s = String(u || '').trim();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    ordered.push(s);
  }
  const origins = new Set();
  for (const u of baseUrls) {
    try {
      origins.add(new URL(String(u).trim()).origin);
    } catch {
      /* ignore bad URLs */
    }
  }
  for (const origin of origins) {
    for (const p of RESERVATION_PATHS) {
      const candidate = `${origin}${p}`;
      if (!seen.has(candidate)) {
        seen.add(candidate);
        ordered.push(candidate);
      }
    }
  }
  return ordered;
}
