import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { MOCK_COURSES } from './evaluation/fixtures/mockCourses.js';
import { SEARCH_EVALUATION_DATASET } from './evaluation/dataset/searchEvaluationDataset.js';
import {
  calculatePrecisionAtK,
  calculateRecallAtK,
  calculateReciprocalRank,
  calculateHitAtK,
  calculateZeroResultAccuracy,
  evaluateQueryMetrics,
  aggregateMetrics,
} from './evaluation/metrics/searchMetrics.js';
import {
  isCourseCandidate,
  calculateRelevanceScore,
  rankCourses,
} from './evaluation/runner/rankingEvaluator.js';
import {
  runSearchQualityEvaluation,
  formatEvaluationReport,
} from './evaluation/runner/evaluationRunner.js';
import { normalizeSearchQuery } from '../src/utils/searchNormalizer.js';
import { buildSearchRankingExpressions } from '../src/modules/courses/course.repository.js';

describe('Phase 4.4: Search Quality Evaluation & Ranking Optimization Test Suite', () => {

  // =========================================================================
  // 1. Evaluation Dataset & Fixture Integrity
  // =========================================================================
  describe('1. Evaluation Dataset & Fixture Integrity', () => {
    it('1.1 should have at least 40 evaluation cases covering all 8 required categories', () => {
      assert.ok(SEARCH_EVALUATION_DATASET.length >= 40, `Dataset has ${SEARCH_EVALUATION_DATASET.length} cases`);

      const categories = new Set(SEARCH_EVALUATION_DATASET.map(c => c.category));
      const requiredCategories = [
        'exact',
        'prefix',
        'phrase',
        'alias',
        'semantic_metadata',
        'multi_token',
        'boundary',
        'zero_result',
      ];

      for (const reqCat of requiredCategories) {
        assert.ok(categories.has(reqCat), `Missing required query category: ${reqCat}`);
      }
    });

    it('1.2 every evaluation case must have unique id, valid query, and expectedRelevantIds array', () => {
      const seenIds = new Set();
      const mockCourseIdSet = new Set(MOCK_COURSES.map(c => c.id));

      for (const testCase of SEARCH_EVALUATION_DATASET) {
        assert.ok(testCase.id, 'Test case must have id');
        assert.ok(!seenIds.has(testCase.id), `Duplicate test case id: ${testCase.id}`);
        seenIds.add(testCase.id);

        assert.ok(typeof testCase.query === 'string' && testCase.query.trim().length > 0, `Invalid query in ${testCase.id}`);
        assert.ok(Array.isArray(testCase.expectedRelevantIds), `expectedRelevantIds must be array in ${testCase.id}`);

        // All non-zero expected IDs must exist in MOCK_COURSES
        for (const expectedId of testCase.expectedRelevantIds) {
          assert.ok(mockCourseIdSet.has(expectedId), `Unknown course ID ${expectedId} in case ${testCase.id}`);
        }
      }
    });

    it('1.3 mock course fixtures must have stable IDs, published status, and complete metadata', () => {
      assert.ok(MOCK_COURSES.length >= 20, 'Fixture should contain at least 20 courses');
      for (const course of MOCK_COURSES) {
        assert.ok(Number.isInteger(course.id) && course.id > 0);
        assert.ok(course.course_name);
        assert.ok(course.slug);
        assert.ok(course.category_name);
        assert.ok(course.subcategory_name);
        assert.ok(Array.isArray(course.tags));
        assert.strictEqual(course.status, 'published');
      }
    });
  });

  // =========================================================================
  // 2. Metrics Unit Tests (Independent Mathematical Verification)
  // =========================================================================
  describe('2. Metrics Unit Tests (searchMetrics.js)', () => {
    it('2.1 calculatePrecisionAtK: accurately evaluates precision with fixed denominator K', () => {
      const retrieved = [1, 2, 3, 4, 5];
      const relevant = [1, 3, 7];

      // Top 1: [1] (1 relevant / 1) = 1.0
      assert.strictEqual(calculatePrecisionAtK(retrieved, relevant, 1), 1.0);

      // Top 3: [1, 2, 3] (2 relevant / 3) = 0.6666...
      const p3 = calculatePrecisionAtK(retrieved, relevant, 3);
      assert.ok(Math.abs(p3 - 2 / 3) < 0.0001);

      // Top 5: [1, 2, 3, 4, 5] (2 relevant / 5) = 0.4
      assert.strictEqual(calculatePrecisionAtK(retrieved, relevant, 5), 0.4);

      // If fewer than K retrieved (e.g. only 2 retrieved, K=5)
      const shortRetrieved = [1, 3];
      assert.strictEqual(calculatePrecisionAtK(shortRetrieved, relevant, 5), 2 / 5);
    });

    it('2.2 calculateRecallAtK: accurately evaluates fraction of relevant retrieved', () => {
      const retrieved = [10, 20, 30, 40];
      const relevant = [20, 30, 50, 60]; // Total 4 relevant

      // Top 1: [10] -> 0 / 4 = 0.0
      assert.strictEqual(calculateRecallAtK(retrieved, relevant, 1), 0.0);

      // Top 3: [10, 20, 30] -> 2 / 4 = 0.5
      assert.strictEqual(calculateRecallAtK(retrieved, relevant, 3), 0.5);

      // Top 4: [10, 20, 30, 40] -> 2 / 4 = 0.5
      assert.strictEqual(calculateRecallAtK(retrieved, relevant, 5), 0.5);
    });

    it('2.3 calculateReciprocalRank: computes 1 / rank of first relevant item', () => {
      // First item is relevant -> 1/1 = 1.0
      assert.strictEqual(calculateReciprocalRank([10, 20, 30], [10]), 1.0);

      // Second item is relevant -> 1/2 = 0.5
      assert.strictEqual(calculateReciprocalRank([10, 20, 30], [20]), 0.5);

      // Third item is relevant -> 1/3
      assert.ok(Math.abs(calculateReciprocalRank([10, 20, 30], [30]) - 1 / 3) < 0.0001);

      // None relevant -> 0.0
      assert.strictEqual(calculateReciprocalRank([10, 20, 30], [99]), 0.0);

      // Empty retrieved with relevant expected -> 0.0
      assert.strictEqual(calculateReciprocalRank([], [10]), 0.0);
    });

    it('2.4 calculateHitAtK: evaluates binary presence in top K', () => {
      const retrieved = [1, 2, 3, 4, 5];
      const relevant = [3];

      assert.strictEqual(calculateHitAtK(retrieved, relevant, 1), 0);
      assert.strictEqual(calculateHitAtK(retrieved, relevant, 2), 0);
      assert.strictEqual(calculateHitAtK(retrieved, relevant, 3), 1);
      assert.strictEqual(calculateHitAtK(retrieved, relevant, 5), 1);
    });

    it('2.5 zero-result metrics handling: returns 1.0 for true negatives and 0.0 for false positives', () => {
      // Zero results expected and 0 retrieved -> 1.0 accuracy
      assert.strictEqual(calculateZeroResultAccuracy([], []), 1.0);
      assert.strictEqual(calculatePrecisionAtK([], [], 1), 1.0);
      assert.strictEqual(calculateRecallAtK([], [], 3), 1.0);
      assert.strictEqual(calculateReciprocalRank([], []), 1.0);
      assert.strictEqual(calculateHitAtK([], [], 1), 1);

      // Zero results expected but courses retrieved (false positives) -> 0.0 accuracy
      assert.strictEqual(calculateZeroResultAccuracy([1, 2], []), 0.0);
      assert.strictEqual(calculatePrecisionAtK([1, 2], [], 1), 0.0);
      assert.strictEqual(calculateRecallAtK([1, 2], [], 3), 0.0);
      assert.strictEqual(calculateReciprocalRank([1, 2], []), 0.0);
    });

    it('2.6 aggregateMetrics: accurately computes averages across query evaluations', () => {
      const eval1 = evaluateQueryMetrics({
        query: 'q1',
        retrievedIds: [1, 2, 3],
        relevantIds: [1],
      });
      const eval2 = evaluateQueryMetrics({
        query: 'q2',
        retrievedIds: [5, 6, 7],
        relevantIds: [6],
      });

      const summary = aggregateMetrics([eval1, eval2]);
      assert.strictEqual(summary.totalQueries, 2);
      assert.strictEqual(summary.successfulQueries, 2);
      assert.strictEqual(summary.successRate, 100);
      // RR for q1 is 1/1 = 1.0, for q2 is 1/2 = 0.5 -> average = 0.75
      assert.strictEqual(summary.mrr, 0.75);
    });
  });

  // =========================================================================
  // 3. Isolated Ranking Evaluator & Boundary Protections
  // =========================================================================
  describe('3. Isolated Ranking Evaluator & Boundary Protections', () => {
    it('3.1 exact title match scores 100 and outranks prefix and phrase matches', () => {
      const courseExact = {
        id: 1,
        course_name: 'React.js Frontend Development',
        slug: 'reactjs-frontend-development',
        tags: ['React'],
        status: 'published',
      };
      const coursePrefix = {
        id: 2,
        course_name: 'React.js Frontend Development Bootcamp',
        slug: 'reactjs-bootcamp',
        tags: ['React'],
        status: 'published',
      };

      const scoreExact = calculateRelevanceScore(courseExact, 'React.js Frontend Development');
      const scorePrefix = calculateRelevanceScore(coursePrefix, 'React.js Frontend Development');

      assert.strictEqual(scoreExact, 100);
      assert.strictEqual(scorePrefix, 80);
      assert.ok(scoreExact > scorePrefix);
    });

    it('3.2 "Java" search matches Core Java and DSA in Java but strictly rejects Modern JavaScript', () => {
      const javaCourses = rankCourses(MOCK_COURSES, 'Java', 10);
      const javaIds = javaCourses.map(c => c.id);

      // Must retrieve course #6 (Core Java), #20 (DSA in Java), and #25 (Spring Boot)
      assert.ok(javaIds.includes(6), 'Must include Core Java #6');
      assert.ok(javaIds.includes(20), 'Must include DSA in Java #20');

      // CRITICAL: Must NOT retrieve course #7 (Modern JavaScript)
      assert.ok(!javaIds.includes(7), 'Must NOT retrieve Modern JavaScript #7 for query "Java"');
    });

    it('3.3 "Go" search matches Go Bootcamp but strictly rejects Algorithms and Django', () => {
      const goCourses = rankCourses(MOCK_COURSES, 'Go', 10);
      const goIds = goCourses.map(c => c.id);

      assert.ok(goIds.includes(11), 'Must include Go Bootcamp #11');
      assert.ok(!goIds.includes(20), 'Must NOT match "Algorithms" course #20 for "Go"');
      assert.ok(!goIds.includes(21), 'Must NOT match "Django" course #21 for "Go"');
    });

    it('3.4 "AI" search matches AI courses but strictly rejects Tailwind CSS', () => {
      const aiCourses = rankCourses(MOCK_COURSES, 'AI', 10);
      const aiIds = aiCourses.map(c => c.id);

      assert.ok(aiIds.includes(9) || aiIds.includes(10), 'Must include AI courses #9 or #10');
      assert.ok(!aiIds.includes(19), 'Must NOT match Tailwind CSS #19 for "AI"');
    });

    it('3.5 Single-character "C" matches C Fundamentals but strictly rejects CSS, Cloud, and C++', () => {
      const cCourses = rankCourses(MOCK_COURSES, 'C', 10);
      const cIds = cCourses.map(c => c.id);

      assert.ok(cIds.includes(12), 'Must include C Fundamentals #12');
      assert.ok(!cIds.includes(19), 'Must NOT match Tailwind CSS #19 for "C"');
      assert.ok(!cIds.includes(17), 'Must NOT match Cloud Computing #17 for "C"');
      assert.ok(!cIds.includes(13), 'Must NOT match C++ #13 for "C"');
    });

    it('3.6 "React Native" search ranks React Native Mobile above React.js Web', () => {
      const results = rankCourses(MOCK_COURSES, 'React Native', 5);
      assert.ok(results.length >= 1);
      assert.strictEqual(results[0].id, 4, 'React Native Mobile #4 must rank at position 1');
      assert.strictEqual(results[0].relevance_score, 80);
    });

    it('3.7 deterministic tie-breaking resolves equal relevance scores using enrollment, date, and ID', () => {
      const courseA = {
        id: 101,
        course_name: 'Python Masterclass Alpha',
        category_name: 'Python',
        enrollment_count: 500,
        published_at: '2026-01-01 10:00:00',
        status: 'published',
      };
      const courseB = {
        id: 102,
        course_name: 'Python Masterclass Beta',
        category_name: 'Python',
        enrollment_count: 800, // higher enrollments
        published_at: '2026-01-01 10:00:00',
        status: 'published',
      };

      const ranked = rankCourses([courseA, courseB], 'Python Masterclass', 5);
      assert.strictEqual(ranked[0].id, 102, 'Course with higher enrollment must win tie-breaker');
      assert.strictEqual(ranked[1].id, 101);
    });
  });

  // =========================================================================
  // 4. Full Evaluation Run & Quality Verification
  // =========================================================================
  describe('4. Full Evaluation Run & Quality Verification (runSearchQualityEvaluation)', () => {
    it('4.1 should execute full evaluation runner and meet high-quality thresholds', () => {
      const report = runSearchQualityEvaluation();

      assert.ok(report.totalEvaluated >= 40);
      assert.strictEqual(report.failedQueries.length, 0, 'Zero queries should fail');
      assert.strictEqual(report.overallSummary.successRate, 100);

      // High quality thresholds
      assert.ok(report.overallSummary.mrr >= 0.90, `MRR must be >= 0.90 (actual: ${report.overallSummary.mrr})`);
      assert.ok(report.overallSummary.precision1 >= 0.90, `P@1 must be >= 0.90 (actual: ${report.overallSummary.precision1})`);
      assert.ok(report.overallSummary.hit3 === 100, 'Hit@3 must be 100%');
      assert.strictEqual(report.overallSummary.zeroResultAccuracy, 100, 'Zero-result accuracy must be 100%');
    });

    it('4.2 all 8 individual categories must have 100% success rate', () => {
      const report = runSearchQualityEvaluation();
      const categories = [
        'exact',
        'prefix',
        'phrase',
        'alias',
        'semantic_metadata',
        'multi_token',
        'boundary',
        'zero_result',
      ];

      for (const cat of categories) {
        const catStats = report.categoryBreakdown[cat];
        assert.ok(catStats, `Category ${cat} must exist in breakdown`);
        assert.strictEqual(catStats.successRate, 100, `Category ${cat} should have 100% success rate`);
      }
    });

    it('4.3 formatEvaluationReport generates readable summary report with breakdown', () => {
      const report = runSearchQualityEvaluation();
      const textReport = formatEvaluationReport(report);

      assert.ok(textReport.includes('SEARCH QUALITY EVALUATION REPORT'));
      assert.ok(textReport.includes('Overall Success Rate : 100%'));
      assert.ok(textReport.includes('CATEGORY-LEVEL METRIC BREAKDOWN:'));
      assert.ok(textReport.includes('exact'));
      assert.ok(textReport.includes('boundary'));
      assert.ok(textReport.includes('zero_result'));
      assert.ok(textReport.includes('ALL QUERIES PASSED'));
    });
  });

  // =========================================================================
  // 5. Ranking Regression Detection
  // =========================================================================
  describe('5. Ranking Regression Detection', () => {
    it('5.1 should detect ranking regressions when boundary rules are violated', () => {
      // Simulate broken ranking where JavaScript matches query "Java" at Tier 1 (score 100)
      const corruptedEvaluator = {
        rankCourses: () => [
          { id: 7, course_name: 'Modern JavaScript', relevance_score: 100 }, // Corrupted: JS ranks #1 for Java
          { id: 6, course_name: 'Core Java', relevance_score: 80 },
        ],
      };

      const boundaryTestCase = SEARCH_EVALUATION_DATASET.find(c => c.id === 'boundary_java_01');
      assert.ok(boundaryTestCase);

      const retrievedIds = corruptedEvaluator.rankCourses().map(c => c.id);
      const metrics = evaluateQueryMetrics({
        query: boundaryTestCase.query,
        retrievedIds,
        relevantIds: boundaryTestCase.expectedRelevantIds,
      });

      // Course #7 is NOT in expectedRelevantIds for Java [6, 20, 25]
      // Therefore P@1 is 0.0 and first result is irrelevant!
      assert.strictEqual(metrics.precision1, 0.0);
      assert.strictEqual(metrics.firstRelevantRank, 2);
    });

    it('5.2 should detect false positive regression on zero-result queries', () => {
      const corruptedZeroResult = [MOCK_COURSES[0].id]; // Returns course #1 for gibberish query
      const metrics = evaluateQueryMetrics({
        query: 'RandomGibberishQuery123',
        retrievedIds: corruptedZeroResult,
        relevantIds: [],
      });

      assert.strictEqual(metrics.zeroAccuracy, 0.0);
      assert.strictEqual(metrics.isSuccessful, false);
    });
  });
});
