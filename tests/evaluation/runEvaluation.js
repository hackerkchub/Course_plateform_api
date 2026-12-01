/**
 * Search Quality Evaluation CLI Script
 * Phase 4.4: Search Quality Evaluation & Ranking Optimization
 * 
 * Run with: node tests/evaluation/runEvaluation.js
 */

import { runSearchQualityEvaluation, formatEvaluationReport } from './runner/evaluationRunner.js';

const report = runSearchQualityEvaluation();
console.log(formatEvaluationReport(report));

if (report.failedQueries.length > 0) {
  process.exit(1);
} else {
  process.exit(0);
}
