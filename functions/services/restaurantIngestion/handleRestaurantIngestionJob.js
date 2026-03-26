import axios from 'axios';
import { load } from 'cheerio';
import { FieldValue } from 'firebase-admin/firestore';
import {
  RESERVATION_QUEUE_COLLECTION,
  TRIPADVISOR_LOCATION_COLLECTION,
} from '../../constants.js';
import {
  CHROME_RESERVATION_TYPES,
  RESTAURANT_BOOKING_PROVIDER_PATTERNS,
  buildOrderedScrapeUrls,
} from '../../constants/restaurantBookingProviders.js';
import {
  publishChromeReservationJob,
  publishLocalReservationJob,
} from '../../pubsub/publisher.js';
import { enqueueChromeReservationQueueDocIfNew } from '../../utils/chromeReservationQueueFirestore.js';
import { db } from '../../utils/firebase.js';
import { logger } from '../../utils/logger.js';
import { getTripAdvisorLocationDetails } from '../../utils/tripAdvisorLocationCache.js';
import {
  resolveTripAdvisorLocationSourceUrl,
  venueUrlsFromTripAdvisorDetails,
} from '../../utils/tripAdvisorLocationSourceUrl.js';

const SCRAPE_TIMEOUT_MS = 20_000;
const SCRAPE_USER_AGENT =
  'Mozilla/5.0 (compatible; FoodGPT/1.0; +https://example.invalid/bot)';

/**
 * @param {string} html
 * @returns {string | null} Matched provider display name, or null.
 */
function firstMatchingBookingProvider(html) {
  if (!html || typeof html !== 'string') return null;
  const $ = load(html);
  const chunks = [html];
  $('a[href]').each((_, el) => {
    const h = $(el).attr('href');
    if (h) chunks.push(h);
  });
  $('script[src]').each((_, el) => {
    const s = $(el).attr('src');
    if (s) chunks.push(s);
  });
  $('iframe[src]').each((_, el) => {
    const s = $(el).attr('src');
    if (s) chunks.push(s);
  });
  const blob = chunks.join('\n');
  for (const { name, match } of RESTAURANT_BOOKING_PROVIDER_PATTERNS) {
    if (match.test(blob)) return name;
  }
  return null;
}

/**
 * @param {string} url
 */
async function fetchHtml(url) {
  const res = await axios.get(url, {
    timeout: SCRAPE_TIMEOUT_MS,
    maxRedirects: 5,
    validateStatus: () => true,
    headers: {
      'User-Agent': SCRAPE_USER_AGENT,
      Accept:
        'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
  });
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`HTTP ${res.status}`);
  }
  const data = res.data;
  return typeof data === 'string' ? data : String(data);
}

/**
 * @param {{ tripAdvisorLocationId: string, reservationId?: string }} job
 */
export async function handleRestaurantIngestionJob(job) {
  const locationId = String(job.tripAdvisorLocationId || '').trim();
  if (!locationId) {
    logger.warn({ step: 'ingestion_skip', reason: 'no_location_id' }, 'Ingestion job missing location id');
    return;
  }

  // Reservation fields (including email) are stored on the reservation_queue doc.
  let reservationEmail;
  if (job.reservationId) {
    try {
      const reservationSnap = await db
        .collection(RESERVATION_QUEUE_COLLECTION)
        .doc(String(job.reservationId))
        .get();
      reservationEmail = reservationSnap.data()?.email;
    } catch (err) {
      logger.warn(
        { err, step: 'ingestion_reservation_email_fetch_failed', locationId },
        'Could not read reservation email from reservation_queue',
      );
    }
  }

  const ref = db.collection(TRIPADVISOR_LOCATION_COLLECTION).doc(locationId);
  const snap = await ref.get();
  const row = snap.exists ? snap.data() : null;

  if (row?.reservation_type != null && String(row.reservation_type).trim() !== '') {
    const existingType = String(row.reservation_type).trim();
    if (CHROME_RESERVATION_TYPES.has(existingType)) {
      const sourceUrl = await resolveTripAdvisorLocationSourceUrl(row, locationId);
      if (!sourceUrl) {
        logger.warn(
          {
            step: 'ingestion_chrome_no_source_url',
            locationId,
            reservationId: job.reservationId,
            reservation_type: existingType,
          },
          'Chrome-type location has no source URL; skipping publish',
        );
        return;
      }
      const chromeQueueResult = await enqueueChromeReservationQueueDocIfNew({
        tripAdvisorLocationId: locationId,
        sourceUrl,
        reservationId: job.reservationId,
        email: reservationEmail,
      });
      await publishChromeReservationJob({
        chromeReservationDocId: chromeQueueResult.docId,
      });
    } else {
      // Already classified as a non-chrome type — route to local reservation.
      if (job.reservationId) {
        // userId is loaded from the reservation_queue doc inside the handler
        await publishLocalReservationJob({ reservationId: job.reservationId, userId: '' });
      }
      logger.info(
        {
          step: 'ingestion_skip',
          locationId,
          reservation_type: existingType,
          reservationId: job.reservationId,
        },
        'Location already has reservation_type; routing to local reservation',
      );
    }
    return;
  }

  let details = row?.details && typeof row.details === 'object' ? row.details : null;
  if (!details) {
    details = await getTripAdvisorLocationDetails(locationId);
  }
  if (!details || typeof details !== 'object') {
    await ref.set(
      {
        reservation_type: 'unknown',
        reservationIngestionError: 'no_tripadvisor_details',
        reservationIngestionUpdatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
    logger.warn({ step: 'ingestion_no_details', locationId }, 'No TripAdvisor details for ingestion');
    return;
  }

  const baseUrls = venueUrlsFromTripAdvisorDetails(details);
  if (!baseUrls.length) {
    await ref.set(
      {
        reservation_type: 'unknown',
        reservationIngestionError: 'no_venue_url_in_details',
        reservationIngestionUpdatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
    logger.warn({ step: 'ingestion_no_url', locationId }, 'No website/web_url on TripAdvisor details');
    return;
  }

  const urls = buildOrderedScrapeUrls(baseUrls);
  let lastError = '';
  let hadSuccessfulFetch = false;
  let lastSuccessUrl = '';

  for (const url of urls) {
    try {
      const html = await fetchHtml(url);
      hadSuccessfulFetch = true;
      lastSuccessUrl = url;
      const provider = firstMatchingBookingProvider(html);
      if (!provider) {
        continue;
      }

      const reservation_type = provider === 'Tock' ? 'direct' : provider;
      const patch = {
        reservation_type,
        reservationBookingProvider: provider,
        reservationIngestionSourceUrl: url,
        reservationIngestionUpdatedAt: FieldValue.serverTimestamp(),
        reservationIngestionError: FieldValue.delete(),
      };
      await ref.set(patch, { merge: true });

      if (CHROME_RESERVATION_TYPES.has(reservation_type)) {
        const chromeQueueResult = await enqueueChromeReservationQueueDocIfNew({
          tripAdvisorLocationId: locationId,
          sourceUrl: url,
          reservationId: job.reservationId,
          email: reservationEmail,
        });
        await publishChromeReservationJob({
          chromeReservationDocId: chromeQueueResult.docId,
        });
      } else if (job.reservationId) {
        // Non-chrome type (OpenTable, Resy, none, etc.) → local reservation
        await publishLocalReservationJob({ reservationId: job.reservationId, userId: '' });
      }

      logger.info(
        {
          step: 'ingestion_done',
          locationId,
          reservationId: job.reservationId,
          reservation_type,
          reservationBookingProvider: provider,
          urlPreview: url.slice(0, 120),
        },
        'Restaurant ingestion scrape finished',
      );
      return;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      logger.warn(
        { err, step: 'ingestion_fetch_failed', locationId, urlPreview: url.slice(0, 120) },
        'Scrape attempt failed; trying next URL if any',
      );
    }
  }

  if (hadSuccessfulFetch) {
    await ref.set(
      {
        reservation_type: 'none',
        reservationBookingProvider: FieldValue.delete(),
        reservationIngestionSourceUrl: lastSuccessUrl,
        reservationIngestionUpdatedAt: FieldValue.serverTimestamp(),
        reservationIngestionError: FieldValue.delete(),
      },
      { merge: true },
    );
    logger.info(
      {
        step: 'ingestion_done',
        locationId,
        reservationId: job.reservationId,
        reservation_type: 'none',
        urlPreview: lastSuccessUrl.slice(0, 120),
      },
      'Restaurant ingestion finished with no booking provider match',
    );
    // 'none' is not a chrome type → route to local reservation
    if (job.reservationId) {
      await publishLocalReservationJob({ reservationId: job.reservationId, userId: '' });
    }
    return;
  }

  await ref.set(
    {
      reservation_type: 'unknown',
      reservationBookingProvider: FieldValue.delete(),
      reservationIngestionError: lastError || 'all_fetch_failed',
      reservationIngestionUpdatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
  logger.warn(
    { step: 'ingestion_exhausted', locationId, lastError },
    'All scrape URLs failed',
  );
}
