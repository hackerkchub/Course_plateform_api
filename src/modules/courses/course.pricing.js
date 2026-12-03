import logger from '../../config/logger.js';
import { getPool } from '../../config/db.js';

/**
 * Normalizes and validates course pricing consistently across all public endpoints
 * (listing, detail, search, discovery, and wishlist).
 *
 * Business Rules:
 * 1. Free course (`is_free === true` or explicit `price === 0` with no paid override):
 *    shows FREE (`price: 0, offer_price: null, discount_percentage: 0`).
 * 2. Paid course (`price > 0`):
 *    preserves actual price; never defaults missing optional fields (`offer_price`) to FREE.
 * 3. Discounted course (`price > 0` and valid `offer_price < price` or active `course_offers`):
 *    exposes selling price, original price, and rounded discount percentage.
 * 4. Missing / invalid price (`!is_free` and `price === null/undefined/NaN/negative`):
 *    does NOT silently convert to `0` / `FREE`; returns `pricing_status: 'invalid'` and logs warning.
 */
export function normalizeCoursePricing({
  price,
  offer_price = null,
  is_free = false,
  currency = 'INR',
  activeOffer = null,
  courseId = null,
} = {}) {
  const safeCurrency = typeof currency === 'string' && currency.trim() ? currency.trim() : 'INR';
  const isFreeFlag = Boolean(is_free);

  const hasRawPrice = price !== null && price !== undefined && price !== '';
  const parsedPrice = hasRawPrice ? Number(price) : NaN;

  // Case 1: Explicitly free course
  if (isFreeFlag) {
    return {
      price: 0,
      offer_price: null,
      selling_price: 0,
      discount_percentage: 0,
      offer_active: false,
      is_free: true,
      currency: safeCurrency,
      pricing_status: 'free',
    };
  }

  // Case 4: Missing or invalid price on a non-free course
  if (!hasRawPrice || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
    logger.warn({
      msg: 'Missing or invalid pricing record detected for non-free course',
      courseId: courseId ? Number(courseId) : null,
      rawPrice: price ?? null,
      rawOfferPrice: offer_price ?? null,
      isFreeFlag,
    });
    return {
      price: null,
      offer_price: null,
      selling_price: null,
      discount_percentage: 0,
      offer_active: false,
      is_free: false,
      currency: safeCurrency,
      pricing_status: 'invalid',
    };
  }

  // Explicitly zero price on DB row -> treated as free course per enrollment rules
  if (parsedPrice === 0) {
    return {
      price: 0,
      offer_price: null,
      selling_price: 0,
      discount_percentage: 0,
      offer_active: false,
      is_free: true,
      currency: safeCurrency,
      pricing_status: 'free',
    };
  }

  // Paid course (`parsedPrice > 0`)
  let candidateOffer =
    offer_price !== null && offer_price !== undefined && offer_price !== ''
      ? Number(offer_price)
      : null;

  if (activeOffer) {
    const discountVal = Number(activeOffer.discount_value);
    if (Number.isFinite(discountVal) && discountVal > 0) {
      if (activeOffer.discount_type === 'percentage') {
        candidateOffer = Math.max(
          0,
          Number((parsedPrice - (parsedPrice * discountVal) / 100).toFixed(2))
        );
      } else if (activeOffer.discount_type === 'fixed') {
        candidateOffer = Math.max(0, Number((parsedPrice - discountVal).toFixed(2)));
      }
    }
  }

  let validOfferPrice = null;
  if (candidateOffer !== null) {
    if (!Number.isFinite(candidateOffer) || candidateOffer < 0 || candidateOffer >= parsedPrice) {
      if (Number.isFinite(candidateOffer) && candidateOffer > parsedPrice) {
        logger.warn({
          msg: 'Ignored invalid offer_price exceeding regular course price',
          courseId: courseId ? Number(courseId) : null,
          price: parsedPrice,
          offer_price: candidateOffer,
        });
      }
      validOfferPrice = null;
    } else {
      validOfferPrice = candidateOffer;
    }
  }

  const offerActive = validOfferPrice !== null && validOfferPrice < parsedPrice;
  const discountPercentage = offerActive
    ? Math.round(((parsedPrice - validOfferPrice) / parsedPrice) * 100)
    : 0;
  const sellingPrice = offerActive ? validOfferPrice : parsedPrice;

  return {
    price: parsedPrice,
    offer_price: offerActive ? validOfferPrice : null,
    selling_price: sellingPrice,
    discount_percentage: discountPercentage,
    offer_active: offerActive,
    is_free: false,
    currency: safeCurrency,
    pricing_status: offerActive ? 'discounted' : 'paid',
  };
}

/**
 * Batch-fetches the best active promotional offer per course ID from `course_offers`.
 * @param {Array<number|string>} courseIds
 * @param {object|null} connection
 * @returns {Promise<Map<number, object>>}
 */
export async function fetchActiveOffersByCourseIds(courseIds = [], connection = null) {
  const offerMap = new Map();
  const validIds = Array.from(
    new Set(
      (Array.isArray(courseIds) ? courseIds : [])
        .map((id) => Number(id))
        .filter((id) => Number.isInteger(id) && id > 0)
    )
  );

  if (validIds.length === 0) {
    return offerMap;
  }

  try {
    const db = connection || getPool();
    if (!db) return offerMap;
    const placeholders = validIds.map(() => '?').join(',');
    const [rows] = await db.query(
      `SELECT course_id, id, offer_name, discount_type, discount_value, coupon_code, starts_at, ends_at, is_active
       FROM course_offers
       WHERE course_id IN (${placeholders})
         AND is_active = 1
         AND starts_at <= NOW()
         AND ends_at >= NOW()
         AND (usage_limit IS NULL OR usage_count < usage_limit)
       ORDER BY discount_value DESC, id DESC`,
      validIds
    );

    for (const row of rows || []) {
      const cid = Number(row.course_id);
      if (!offerMap.has(cid)) {
        offerMap.set(cid, row);
      }
    }
  } catch (err) {
    logger.warn({
      msg: 'Failed to load batch active course offers; falling back to course-level pricing',
      error: err?.message,
    });
  }

  return offerMap;
}

export default { normalizeCoursePricing, fetchActiveOffersByCourseIds };
