/** Root-relative paths to try after each venue origin (common booking pages). */
export const RESERVATION_PATHS = [
  '/reservations',
  '/reservation',
  '/reserve',
  '/booking',
  '/book',
];

/**
 * Major third-party booking widgets / links we detect in venue HTML.
 *
 * chrome: true  → route to browser-automation pipeline (chrome-reservation-jobs)
 * chrome: false → route to local reservation pipeline (local-reservation-jobs)
 *
 * Set a provider's chrome flag to true to re-enable browser automation for it.
 */
export const RESTAURANT_BOOKING_PROVIDER_PATTERNS = [
  { name: 'OpenTable',   match: /opentable/i,   chrome: false },
  { name: 'Resy',        match: /resy/i,         chrome: false },
  { name: 'SevenRooms',  match: /sevenrooms/i,   chrome: false },
  { name: 'TheFork',     match: /thefork/i,      chrome: false },
  { name: 'Tock',        match: /tock/i,         chrome: false },
  { name: 'Bookatable',  match: /bookatable/i,   chrome: false },
];

/**
 * reservation_type values that are routed to the Chrome browser-automation pipeline.
 * Derived from RESTAURANT_BOOKING_PROVIDER_PATTERNS — set chrome: true on a provider above
 * to add it here. Any type NOT in this set goes to localReservation by default.
 */
export const CHROME_RESERVATION_TYPES = new Set(
  RESTAURANT_BOOKING_PROVIDER_PATTERNS
    .filter((p) => p.chrome)
    .map((p) => (p.name === 'Tock' ? 'direct' : p.name)),
);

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
