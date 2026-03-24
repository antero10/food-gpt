import { FieldValue } from 'firebase-admin/firestore';
import {
  SEARCHAPI_BASE,
  TRIPADVISOR_LOCATION_COLLECTION,
} from '../constants.js';
import { db } from './firebase.js';
import { logger } from './logger.js';
import { getTripAdvisorApiKey, getTripAdvisorLanguage } from './tripAdvisorCredentials.js';

function preview(str, max = 160) {
  const s = String(str || '');
  return s.length <= max ? s : `${s.slice(0, max)}…`;
}

/**
 * Location details JSON from
 * GET /v1/location/{locationId}/details (TripAdvisor Content API).
 * @param {string} locationId
 */
async function fetchLocationDetailsFromApi(locationId) {
  const key = getTripAdvisorApiKey();
  if (!key) {
    throw new Error('TripAdvisor API key missing for location details');
  }
  const params = new URLSearchParams({
    key,
    language: getTripAdvisorLanguage(),
  });
  const path = `/location/${encodeURIComponent(locationId)}/details`;
  const url = `${SEARCHAPI_BASE}${path}?${params.toString()}`;

  logger.info(
    { step: 'tripadvisor_location_details_request', locationId },
    'Fetching TripAdvisor location details',
  );

  const res = await fetch(url);
  const rawText = await res.text();
  let data;
  try {
    data = JSON.parse(rawText);
  } catch {
    logger.error(
      {
        step: 'tripadvisor_location_details_bad_json',
        locationId,
        status: res.status,
        preview: preview(rawText, 300),
      },
      'TripAdvisor details not JSON',
    );
    throw new Error(`TripAdvisor details invalid (${res.status})`);
  }

  if (!res.ok) {
    logger.error(
      {
        step: 'tripadvisor_location_details_http_error',
        locationId,
        status: res.status,
        error: data?.error || data,
      },
      'TripAdvisor details HTTP error',
    );
    throw new Error(`TripAdvisor details HTTP ${res.status}`);
  }

  logger.info(
    {
      step: 'tripadvisor_location_details_fetched',
      locationId,
      name: data?.name ? preview(data.name, 80) : null,
    },
    'TripAdvisor location details OK',
  );

  return data;
}

/**
 * Firestore cache keyed by TripAdvisor location_id; avoids repeat Content API calls.
 * @param {string} locationId
 * @returns {Promise<Record<string, unknown> | null>}
 */
export async function getTripAdvisorLocationDetails(locationId) {
  const id = String(locationId || '').trim();
  if (!id) {
    logger.warn({ step: 'tripadvisor_location_details_skip', reason: 'no_id' }, 'No location id');
    return null;
  }

  const ref = db.collection(TRIPADVISOR_LOCATION_COLLECTION).doc(id);
  const snap = await ref.get();

  if (snap.exists) {
    const row = snap.data();
    const details = row?.details;
    if (details && typeof details === 'object') {
      logger.info(
        { step: 'tripadvisor_location_cache_hit', locationId: id },
        'TripAdvisor location read from Firestore',
      );
      return details;
    }
  }

  logger.info(
    { step: 'tripadvisor_location_cache_miss', locationId: id },
    'TripAdvisor location not in cache; calling API',
  );

  const details = await fetchLocationDetailsFromApi(id);
  await ref.set(
    {
      locationId: id,
      details,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );

  logger.info(
    { step: 'tripadvisor_location_cache_write', locationId: id },
    'TripAdvisor location stored in Firestore',
  );

  return details;
}

/** Compact summary for logs / booking context (not full API payload). */
export function summarizeTripAdvisorDetails(details) {
  if (!details || typeof details !== 'object') return null;
  const addr = details.address_obj || {};
  return {
    location_id: details.location_id,
    name: details.name,
    rating: details.rating,
    num_reviews: details.num_reviews,
    ranking_string: details.ranking_data?.ranking_string,
    price_level: details.price_level,
    phone: details.phone,
    web_url: details.web_url ? preview(String(details.web_url), 120) : undefined,
    city: addr.city,
    awardCount: Array.isArray(details.awards) ? details.awards.length : 0,
  };
}
