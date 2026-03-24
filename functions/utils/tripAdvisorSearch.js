import '../loadEnv.js';
import { SEARCHAPI_BASE } from '../constants.js';
import { getTripAdvisorApiKey } from './tripAdvisorCredentials.js';
import { getTripAdvisorLocationDetails } from './tripAdvisorLocationCache.js';
import { logger } from './logger.js';

/** Path under SearchAPI_BASE for location text search. */
const LOCATION_SEARCH_PATH = '/location/search';

function preview(str, max = 200) {
  const s = String(str || '');
  return s.length <= max ? s : `${s.slice(0, max)}…`;
}

function mapContentApiRow(row) {
  const addr = row.address_obj || {};
  const addrString = String(addr.address_string || '').trim();
  const city = String(addr.city || '').trim();
  const lid = row.location_id != null ? String(row.location_id) : '';
  const name = String(row.name || '').trim();
  if (!name) return null;
  const parts = [addr.street1, addr.street2, city, addr.state, addr.country]
    .filter(Boolean)
    .map((s) => String(s).trim())
    .filter(Boolean);
  const neighborhood = addrString || (parts.length ? parts.join(', ') : undefined);

  let tripadvisorUrl;
  if (lid) {
    const slug = name
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'Restaurant';
    tripadvisorUrl =
      `https://www.tripadvisor.com/Restaurant_Review-d${lid}-Reviews-${slug}.html`;
  }

  return {
    name,
    rating: row.rating != null ? String(row.rating) : undefined,
    reviewCount:
      row.num_reviews != null ?
        String(row.num_reviews) :
        row.review_count != null ?
          String(row.review_count) :
          undefined,
    neighborhood,
    restaurantCity: city || undefined,
    tripadvisorUrl,
    locationId: lid || undefined,
  };
}

function compactVenues(venues) {
  return venues.filter((v) => v != null && v.name && v.name.length > 0);
}

function isRestaurantResult(place) {
  if (!place?.link || typeof place.link !== 'string') return false;
  if (place.type === 'Restaurant') return true;
  return /Restaurant_Review/i.test(place.link);
}

function mapSearchApiPlace(place) {
  const loc = String(place.location || '').trim();
  const restaurantCity = loc.split(',')[0]?.trim() || loc;
  return {
    name: String(place.title || 'Restaurant').trim(),
    rating: place.rating != null ? String(place.rating) : undefined,
    reviewCount:
      place.reviews != null ? String(place.reviews) : undefined,
    neighborhood: loc || undefined,
    restaurantCity: restaurantCity || undefined,
    tripadvisorUrl: place.link,
  };
}

function venuesFromContentApiPayload(data) {
  const rows = Array.isArray(data?.data) ? data.data : [];
  return compactVenues(rows.map(mapContentApiRow));
}

function venuesFromLegacyPlaceResults(data) {
  const places = Array.isArray(data.place_results) ? data.place_results : [];
  return places
    .filter(isRestaurantResult)
    .map(mapSearchApiPlace)
    .filter((v) => v.name.length > 0);
}

/**
 * TripAdvisor Content API location search → venues for WhatsApp list formatting.
 * Response shape: { data: [{ location_id, name, address_obj, ... }] }.
 * Set SEARCHAPI_API_KEY, TRIPADVISOR_SEARCHAPI_KEY, or TRIPADVISOR_API_KEY.
 *
 * @param {{ search_term: string, address_string: string }} input
 */
async function enrichVenueWithDetails(venue) {
  if (!venue.locationId) return venue;
  try {
    const details = await getTripAdvisorLocationDetails(venue.locationId);
    if (!details || typeof details !== 'object') return venue;
    const addr = details.address_obj || {};
    return {
      ...venue,
      tripadvisorUrl: details.web_url || venue.tripadvisorUrl,
      rating:
        details.rating != null ? String(details.rating) : venue.rating,
      reviewCount:
        details.num_reviews != null ?
          String(details.num_reviews) :
          venue.reviewCount,
      restaurantCity:
        venue.restaurantCity || (addr.city ? String(addr.city).trim() : undefined),
      neighborhood:
        venue.neighborhood ||
        (addr.address_string ? String(addr.address_string).trim() : undefined),
      locationDetails: details,
    };
  } catch (err) {
    logger.warn(
      {
        err,
        step: 'tripadvisor_enrich_failed',
        locationId: venue.locationId,
      },
      'Could not enrich venue with TripAdvisor details',
    );
    return venue;
  }
}

async function enrichVenuesWithDetails(venues) {
  const out = [];
  for (const v of venues) {
    out.push(await enrichVenueWithDetails(v));
  }
  return out;
}

export async function searchTripAdvisorRestaurants({ search_term, address_string }) {
  const apiKey = getTripAdvisorApiKey();
  const q = String(search_term || 'restaurants').trim() || 'restaurants';
  const location = String(address_string || '').trim();
  const searchQuery = [q, location].filter(Boolean).join(' ').trim();

  logger.info(
    {
      step: 'tripadvisor_search_start',
      q: preview(q),
      location: location ? preview(location) : null,
      hasApiKey: !!apiKey,
    },
    'TripAdvisor search started',
  );

  if (!apiKey) {
    const msg =
      'TripAdvisor search needs an API key (SEARCHAPI_API_KEY, TRIPADVISOR_SEARCHAPI_KEY, or TRIPADVISOR_API_KEY)';
    logger.error(
      {
        step: 'tripadvisor_missing_api_key',
        q: preview(q),
        location: location ? preview(location) : null,
      },
      msg,
    );
    throw new Error(msg);
  }

  const params = new URLSearchParams({
    key: apiKey,
    searchQuery,
  });
  const lang = process.env.TRIPADVISOR_LANGUAGE?.trim();
  if (lang) params.set('language', lang);

  const url = `${SEARCHAPI_BASE}${LOCATION_SEARCH_PATH}?${params.toString()}`;

  logger.info(
    {
      step: 'tripadvisor_request_params',
      path: LOCATION_SEARCH_PATH,
      searchQuery: preview(searchQuery, 300),
      hasLanguage: !!lang,
    },
    'TripAdvisor Content API request',
  );

  const res = await fetch(url);
  const rawText = await res.text();

  logger.info(
    {
      step: 'tripadvisor_api_response',
      httpStatus: res.status,
      ok: res.ok,
      responseChars: rawText.length,
    },
    'TripAdvisor HTTP response received',
  );

  let data;
  try {
    data = JSON.parse(rawText);
  } catch {
    logger.error(
      {
        step: 'tripadvisor_search_bad_json',
        status: res.status,
        preview: preview(rawText, 400),
      },
      'TripAdvisor returned non-JSON',
    );
    throw new Error(`TripAdvisor invalid response (${res.status})`);
  }

  if (!res.ok) {
    logger.error(
      {
        step: 'tripadvisor_search_http_error',
        status: res.status,
        error: data?.error || data,
      },
      'TripAdvisor HTTP error',
    );
    throw new Error(`TripAdvisor HTTP ${res.status}`);
  }

  let venues;
  let rawCount;
  let responseShape;

  if (Array.isArray(data?.data)) {
    responseShape = 'content_api_data';
    rawCount = data.data.length;
    venues = venuesFromContentApiPayload(data);
    logger.info(
      {
        step: 'tripadvisor_api_parsed',
        responseShape,
        dataLength: rawCount,
      },
      'TripAdvisor Content API JSON parsed',
    );
  } else if (Array.isArray(data?.place_results)) {
    responseShape = 'legacy_place_results';
    rawCount = data.place_results.length;
    venues = venuesFromLegacyPlaceResults(data);
    const meta = data.search_metadata;
    logger.info(
      {
        step: 'tripadvisor_api_parsed',
        responseShape,
        metaStatus: meta?.status ?? null,
        searchId: meta?.id ?? null,
        placeResultsCount: rawCount,
      },
      'Legacy place_results JSON parsed',
    );
    if (meta?.status && meta.status !== 'Success') {
      logger.warn(
        { step: 'tripadvisor_search_metadata', metaStatus: meta.status },
        'Legacy metadata status not Success',
      );
    }
  } else {
    responseShape = 'unknown';
    rawCount = 0;
    venues = [];
    logger.warn(
      {
        step: 'tripadvisor_unexpected_shape',
        keys: data && typeof data === 'object' ? Object.keys(data) : [],
      },
      'TripAdvisor response has no data[] or place_results[]',
    );
  }

  logger.info(
    {
      step: 'tripadvisor_place_results',
      responseShape,
      placeResultsCount: rawCount,
    },
    'TripAdvisor raw result count',
  );

  if (rawCount > 0 && venues.length === 0) {
    logger.warn(
      {
        step: 'tripadvisor_filter_empty',
        placeResultsCount: rawCount,
        responseShape,
      },
      'No venues after mapping TripAdvisor response',
    );
  }

  logger.info(
    {
      step: 'tripadvisor_search_done',
      rawCount,
      restaurantCount: venues.length,
      responseShape,
      sampleNames: venues.slice(0, 5).map((v) => preview(v.name, 80)),
    },
    'TripAdvisor search complete (before details enrichment)',
  );

  const enriched = await enrichVenuesWithDetails(venues);
  const detailsCount = enriched.filter((v) => v.locationDetails).length;

  logger.info(
    {
      step: 'tripadvisor_search_enriched',
      restaurantCount: enriched.length,
      withLocationDetails: detailsCount,
    },
    'TripAdvisor venues merged with /location/details',
  );

  return enriched;
}
