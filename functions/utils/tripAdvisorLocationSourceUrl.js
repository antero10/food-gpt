import { buildOrderedScrapeUrls } from '../constants/restaurantBookingProviders.js';
import { getTripAdvisorLocationDetails } from './tripAdvisorLocationCache.js';

/**
 * @param {Record<string, unknown> | null | undefined} details
 * @returns {string[]}
 */
export function venueUrlsFromTripAdvisorDetails(details) {
  if (!details || typeof details !== 'object') return [];
  const out = [];
  for (const key of ['website', 'web_url', 'url']) {
    const v = details[key];
    if (typeof v === 'string') {
      const u = v.trim();
      if (/^https?:\/\//i.test(u)) out.push(u);
    }
  }
  return [...new Set(out)];
}

/**
 * Prefer stored ingestion URL, then first ordered venue URL from TripAdvisor details.
 * @param {Record<string, unknown> | null | undefined} locRow tripadvisor_locations doc
 * @param {string} locationId TripAdvisor location id
 * @returns {Promise<string>}
 */
export async function resolveTripAdvisorLocationSourceUrl(locRow, locationId) {
  let sourceUrl =
    locRow && typeof locRow.reservationIngestionSourceUrl === 'string' ?
      locRow.reservationIngestionSourceUrl.trim() :
      '';
  if (!sourceUrl) {
    let existingDetails =
      locRow?.details && typeof locRow.details === 'object' ? locRow.details : null;
    if (!existingDetails) {
      existingDetails = await getTripAdvisorLocationDetails(locationId);
    }
    const baseUrls = venueUrlsFromTripAdvisorDetails(
      existingDetails && typeof existingDetails === 'object' ?
        existingDetails :
        null,
    );
    const urls = buildOrderedScrapeUrls(baseUrls);
    sourceUrl = urls[0] || '';
  }
  return sourceUrl;
}
