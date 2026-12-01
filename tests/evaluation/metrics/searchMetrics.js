/**
 * Search Quality Evaluation Metrics Engine
 * Phase 4.4: Search Quality Evaluation & Ranking Optimization
 * 
 * Provides pure mathematical implementations for standard Information Retrieval (IR)
 * evaluation metrics: Precision@K, Recall@K, Mean Reciprocal Rank (MRR), Hit@K,
 * and Zero-Result Accuracy with safe boundary and zero-division handling.
 */

/**
 * Calculates Precision@K.
 * Measures how many results in the top K are relevant.
 * 
 * Denominator Convention: Fixed K.
 * Evaluates the precision across the top K slots offered to the user.
 * 
 * @param {Array<number|string>} retrievedIds - Ranked course IDs returned by search
 * @param {Array<number|string>} relevantIds - Ground truth relevant course IDs
 * @param {number} k - Rank cutoff position (e.g. 1, 3, 5)
 * @returns {number} Precision score between 0.0 and 1.0
 */
export function calculatePrecisionAtK(retrievedIds = [], relevantIds = [], k = 1) {
  if (!Number.isInteger(k) || k <= 0) return 0;
  if (!Array.isArray(retrievedIds) || !Array.isArray(relevantIds)) return 0;

  // Zero-result query handling: if no relevant items exist and 0 retrieved, precision is 1.0
  if (relevantIds.length === 0) {
    return retrievedIds.length === 0 ? 1.0 : 0.0;
  }

  const topK = retrievedIds.slice(0, k);
  const relevantSet = new Set(relevantIds);
  const relevantCountInTopK = topK.filter(id => relevantSet.has(id)).length;

  return relevantCountInTopK / k;
}

/**
 * Calculates Recall@K.
 * Measures the fraction of all known relevant results retrieved within top K.
 * 
 * @param {Array<number|string>} retrievedIds - Ranked course IDs returned by search
 * @param {Array<number|string>} relevantIds - Ground truth relevant course IDs
 * @param {number} k - Rank cutoff position (e.g. 3, 5)
 * @returns {number} Recall score between 0.0 and 1.0
 */
export function calculateRecallAtK(retrievedIds = [], relevantIds = [], k = 3) {
  if (!Number.isInteger(k) || k <= 0) return 0;
  if (!Array.isArray(retrievedIds) || !Array.isArray(relevantIds)) return 0;

  // Zero-result query handling: if 0 relevant items expected
  if (relevantIds.length === 0) {
    return retrievedIds.length === 0 ? 1.0 : 0.0;
  }

  const topK = retrievedIds.slice(0, k);
  const relevantSet = new Set(relevantIds);
  const relevantCountInTopK = topK.filter(id => relevantSet.has(id)).length;

  return relevantCountInTopK / relevantIds.length;
}

/**
 * Calculates Reciprocal Rank (RR) for a single query.
 * RR = 1 / rank of the first relevant result.
 * If no relevant result is found, RR = 0.
 * 
 * @param {Array<number|string>} retrievedIds - Ranked course IDs returned by search
 * @param {Array<number|string>} relevantIds - Ground truth relevant course IDs
 * @returns {number} Reciprocal rank between 0.0 and 1.0
 */
export function calculateReciprocalRank(retrievedIds = [], relevantIds = []) {
  if (!Array.isArray(retrievedIds) || !Array.isArray(relevantIds)) return 0;

  if (relevantIds.length === 0) {
    return retrievedIds.length === 0 ? 1.0 : 0.0;
  }

  const relevantSet = new Set(relevantIds);
  for (let i = 0; i < retrievedIds.length; i++) {
    if (relevantSet.has(retrievedIds[i])) {
      return 1 / (i + 1);
    }
  }

  return 0.0;
}

/**
 * Calculates Hit@K.
 * Binary metric indicating whether at least one relevant result appears in the top K.
 * 
 * @param {Array<number|string>} retrievedIds - Ranked course IDs returned by search
 * @param {Array<number|string>} relevantIds - Ground truth relevant course IDs
 * @param {number} k - Cutoff rank (e.g. 1, 3, 5)
 * @returns {number} 1 if a hit occurred, 0 otherwise
 */
export function calculateHitAtK(retrievedIds = [], relevantIds = [], k = 1) {
  if (!Number.isInteger(k) || k <= 0) return 0;
  if (!Array.isArray(retrievedIds) || !Array.isArray(relevantIds)) return 0;

  if (relevantIds.length === 0) {
    return retrievedIds.length === 0 ? 1 : 0;
  }

  const topK = retrievedIds.slice(0, k);
  const relevantSet = new Set(relevantIds);
  return topK.some(id => relevantSet.has(id)) ? 1 : 0;
}

/**
 * Calculates Zero-Result Accuracy.
 * For queries where 0 results are expected, returns 1 if exactly 0 results returned, else 0.
 * 
 * @param {Array<number|string>} retrievedIds
 * @param {Array<number|string>} relevantIds
 * @returns {number} 1 if correct zero results, 0 otherwise
 */
export function calculateZeroResultAccuracy(retrievedIds = [], relevantIds = []) {
  if (relevantIds.length > 0) return 1.0; // Not a zero-result test case
  return retrievedIds.length === 0 ? 1.0 : 0.0;
}

/**
 * Evaluates all metrics for a single query execution.
 * 
 * @param {object} params
 * @param {string} params.query
 * @param {Array<number|string>} params.retrievedIds
 * @param {Array<number|string>} params.relevantIds
 * @param {number|null} [params.expectedRank1Id]
 * @returns {object} Calculated metrics for the query
 */
export function evaluateQueryMetrics({
  query,
  retrievedIds = [],
  relevantIds = [],
  expectedRank1Id = null,
}) {
  const p1 = calculatePrecisionAtK(retrievedIds, relevantIds, 1);
  const p3 = calculatePrecisionAtK(retrievedIds, relevantIds, 3);
  const p5 = calculatePrecisionAtK(retrievedIds, relevantIds, 5);

  const r3 = calculateRecallAtK(retrievedIds, relevantIds, 3);
  const r5 = calculateRecallAtK(retrievedIds, relevantIds, 5);

  const rr = calculateReciprocalRank(retrievedIds, relevantIds);

  const hit1 = calculateHitAtK(retrievedIds, relevantIds, 1);
  const hit3 = calculateHitAtK(retrievedIds, relevantIds, 3);
  const hit5 = calculateHitAtK(retrievedIds, relevantIds, 5);

  const isZeroExpected = relevantIds.length === 0;
  const zeroAccuracy = calculateZeroResultAccuracy(retrievedIds, relevantIds);

  // Success definition:
  // If expectedRank1Id is specified, rank 1 must match it.
  // Otherwise, for regular queries, Hit@3 must be 1.
  // For zero-result queries, zeroAccuracy must be 1.
  let isSuccessful = false;
  if (isZeroExpected) {
    isSuccessful = (zeroAccuracy === 1.0);
  } else if (expectedRank1Id !== null && expectedRank1Id !== undefined) {
    isSuccessful = (retrievedIds[0] === expectedRank1Id);
  } else {
    isSuccessful = (hit3 === 1);
  }

  // First relevant rank
  let firstRelevantRank = null;
  if (!isZeroExpected) {
    const relSet = new Set(relevantIds);
    const idx = retrievedIds.findIndex(id => relSet.has(id));
    firstRelevantRank = idx >= 0 ? idx + 1 : null;
  }

  return {
    query,
    retrievedCount: retrievedIds.length,
    retrievedIds: retrievedIds.slice(0, 5),
    relevantCount: relevantIds.length,
    precision1: p1,
    precision3: p3,
    precision5: p5,
    recall3: r3,
    recall5: r5,
    reciprocalRank: rr,
    hit1,
    hit3,
    hit5,
    zeroAccuracy,
    isSuccessful,
    firstRelevantRank,
  };
}

/**
 * Aggregates individual query metric results into summary statistics.
 * 
 * @param {Array<object>} resultsList - Array of evaluateQueryMetrics outputs
 * @returns {object} Aggregated summary with averages and counts
 */
export function aggregateMetrics(resultsList = []) {
  if (!Array.isArray(resultsList) || resultsList.length === 0) {
    return {
      totalQueries: 0,
      successfulQueries: 0,
      failedQueries: 0,
      successRate: 0,
      mrr: 0,
      precision1: 0,
      precision3: 0,
      precision5: 0,
      recall3: 0,
      recall5: 0,
      hit1: 0,
      hit3: 0,
      hit5: 0,
      zeroResultAccuracy: 0,
    };
  }

  const n = resultsList.length;
  let totalSuccess = 0;
  let sumP1 = 0;
  let sumP3 = 0;
  let sumP5 = 0;
  let sumR3 = 0;
  let sumR5 = 0;
  let sumRR = 0;
  let sumHit1 = 0;
  let sumHit3 = 0;
  let sumHit5 = 0;
  let zeroQueryCount = 0;
  let sumZeroAccuracy = 0;

  for (const r of resultsList) {
    if (r.isSuccessful) totalSuccess++;
    sumP1 += r.precision1;
    sumP3 += r.precision3;
    sumP5 += r.precision5;
    sumR3 += r.recall3;
    sumR5 += r.recall5;
    sumRR += r.reciprocalRank;
    sumHit1 += r.hit1;
    sumHit3 += r.hit3;
    sumHit5 += r.hit5;

    if (r.relevantCount === 0) {
      zeroQueryCount++;
      sumZeroAccuracy += r.zeroAccuracy;
    }
  }

  const round = (val) => Number((val).toFixed(4));

  return {
    totalQueries: n,
    successfulQueries: totalSuccess,
    failedQueries: n - totalSuccess,
    successRate: round((totalSuccess / n) * 100),
    mrr: round(sumRR / n),
    precision1: round(sumP1 / n),
    precision3: round(sumP3 / n),
    precision5: round(sumP5 / n),
    recall3: round(sumR3 / n),
    recall5: round(sumR5 / n),
    hit1: round((sumHit1 / n) * 100),
    hit3: round((sumHit3 / n) * 100),
    hit5: round((sumHit5 / n) * 100),
    zeroResultAccuracy: zeroQueryCount > 0 ? round((sumZeroAccuracy / zeroQueryCount) * 100) : 100.0,
  };
}

export default {
  calculatePrecisionAtK,
  calculateRecallAtK,
  calculateReciprocalRank,
  calculateHitAtK,
  calculateZeroResultAccuracy,
  evaluateQueryMetrics,
  aggregateMetrics,
};
