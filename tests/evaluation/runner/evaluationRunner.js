/**
 * Search Quality Evaluation Runner
 * Phase 4.4: Search Quality Evaluation & Ranking Optimization
 * 
 * Orchestrates evaluation across all queries in the search evaluation dataset,
 * executes isolated ranking against mock course fixtures, computes metric breakdowns
 * overall and per-category, identifies poor-performing queries, and formats reports.
 */

import { SEARCH_EVALUATION_DATASET } from '../dataset/searchEvaluationDataset.js';
import { MOCK_COURSES } from '../fixtures/mockCourses.js';
import { evaluateQueryMetrics, aggregateMetrics } from '../metrics/searchMetrics.js';
import { rankCourses } from './rankingEvaluator.js';

/**
 * Runs complete search quality evaluation over the dataset.
 * 
 * @param {object} [options]
 * @param {Array<object>} [options.dataset] - Custom evaluation dataset
 * @param {Array<object>} [options.courses] - Custom course fixtures
 * @param {number} [options.limit=10] - Number of results to retrieve per query
 * @returns {object} Complete evaluation report
 */
export function runSearchQualityEvaluation({
  dataset = SEARCH_EVALUATION_DATASET,
  courses = MOCK_COURSES,
  limit = 10,
} = {}) {
  const queryResults = [];
  const categoryResultsMap = new Map();
  const failedQueries = [];

  for (const testCase of dataset) {
    const { id, query, category, expectedRelevantIds, expectedRank1Id, notes } = testCase;

    // Execute ranking in isolation
    const rankedCourses = rankCourses(courses, query, limit);
    const retrievedIds = rankedCourses.map(c => c.id);

    // Compute metrics
    const metrics = evaluateQueryMetrics({
      query,
      retrievedIds,
      relevantIds: expectedRelevantIds,
      expectedRank1Id,
    });

    const evaluatedCase = {
      id,
      query,
      category,
      expectedRelevantIds,
      expectedRank1Id,
      retrievedIds,
      topResult: rankedCourses[0] ? {
        id: rankedCourses[0].id,
        name: rankedCourses[0].course_name,
        score: rankedCourses[0].relevance_score,
      } : null,
      metrics,
      notes,
    };

    queryResults.push(evaluatedCase);

    // Group by category
    if (!categoryResultsMap.has(category)) {
      categoryResultsMap.set(category, []);
    }
    categoryResultsMap.get(category).push(metrics);

    // Identify failed queries
    if (!metrics.isSuccessful) {
      failedQueries.push({
        id,
        query,
        category,
        expectedRelevantIds,
        expectedRank1Id,
        actualRetrievedIds: retrievedIds.slice(0, 5),
        actualTopResult: rankedCourses[0] ? `${rankedCourses[0].course_name} (ID: ${rankedCourses[0].id}, Score: ${rankedCourses[0].relevance_score})` : 'None',
        firstRelevantRank: metrics.firstRelevantRank,
        notes,
      });
    }
  }

  // Aggregate overall metrics
  const overallSummary = aggregateMetrics(queryResults.map(r => r.metrics));

  // Aggregate per-category metrics
  const categoryBreakdown = {};
  for (const [catName, catMetricsList] of categoryResultsMap.entries()) {
    categoryBreakdown[catName] = aggregateMetrics(catMetricsList);
  }

  return {
    timestamp: new Date().toISOString(),
    totalEvaluated: dataset.length,
    overallSummary,
    categoryBreakdown,
    failedQueries,
    detailedResults: queryResults,
  };
}

/**
 * Formats evaluation results into a clean, readable text report.
 * 
 * @param {object} evalReport - Output of runSearchQualityEvaluation
 * @returns {string} Formatted text report
 */
export function formatEvaluationReport(evalReport) {
  const { totalEvaluated, overallSummary, categoryBreakdown, failedQueries } = evalReport;

  const lines = [];
  lines.push('================================================================================');
  lines.push('             GUIDEXA COURSE PLATFORM — SEARCH QUALITY EVALUATION REPORT         ');
  lines.push('================================================================================');
  lines.push(`Evaluated Queries: ${totalEvaluated} | Successful: ${overallSummary.successfulQueries} | Failed: ${overallSummary.failedQueries}`);
  lines.push(`Overall Success Rate : ${overallSummary.successRate}%`);
  lines.push(`Mean Reciprocal Rank : ${overallSummary.mrr}`);
  lines.push(`Precision@1          : ${overallSummary.precision1} | Precision@3: ${overallSummary.precision3} | Precision@5: ${overallSummary.precision5}`);
  lines.push(`Recall@3             : ${overallSummary.recall3} | Recall@5   : ${overallSummary.recall5}`);
  lines.push(`Hit@1                : ${overallSummary.hit1}% | Hit@3      : ${overallSummary.hit3}% | Hit@5      : ${overallSummary.hit5}%`);
  lines.push(`Zero-Result Accuracy : ${overallSummary.zeroResultAccuracy}%`);
  lines.push('--------------------------------------------------------------------------------');
  lines.push('CATEGORY-LEVEL METRIC BREAKDOWN:');
  lines.push(
    'Category'.padEnd(20) +
    'Queries'.padEnd(10) +
    'Success%'.padEnd(12) +
    'MRR'.padEnd(10) +
    'P@1'.padEnd(10) +
    'P@3'.padEnd(10) +
    'Hit@1%'.padEnd(10)
  );
  lines.push(''.padEnd(80, '-'));

  for (const [catName, metrics] of Object.entries(categoryBreakdown)) {
    lines.push(
      catName.padEnd(20) +
      String(metrics.totalQueries).padEnd(10) +
      `${metrics.successRate}%`.padEnd(12) +
      String(metrics.mrr).padEnd(10) +
      String(metrics.precision1).padEnd(10) +
      String(metrics.precision3).padEnd(10) +
      `${metrics.hit1}%`.padEnd(10)
    );
  }

  lines.push('--------------------------------------------------------------------------------');
  if (failedQueries.length > 0) {
    lines.push(`POOR-PERFORMING / FAILED QUERIES (${failedQueries.length}):`);
    for (const f of failedQueries) {
      lines.push(`  - [${f.category}] Query: "${f.query}" (ID: ${f.id})`);
      lines.push(`    Expected: [${f.expectedRelevantIds.join(', ')}] | Actual Top: ${f.actualTopResult}`);
      lines.push(`    First Relevant Rank: ${f.firstRelevantRank || 'Not Found'}`);
      lines.push(`    Notes: ${f.notes || 'None'}`);
    }
  } else {
    lines.push('ALL QUERIES PASSED: 0 ranking regressions or metric failures detected!');
  }
  lines.push('================================================================================');

  return lines.join('\n');
}

export default {
  runSearchQualityEvaluation,
  formatEvaluationReport,
};
