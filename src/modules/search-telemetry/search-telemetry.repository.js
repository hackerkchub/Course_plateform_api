import { getPool } from '../../config/db.js';

/**
 * Inserts a search telemetry event.
 * @param {object} event
 */
export async function insertSearchEvent(event) {
  const pool = getPool();
  const sql = `
    INSERT INTO search_events (
      search_id, user_id, normalized_query, original_query,
      search_source, results_count, page, filters_applied, sort_option
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;
  const params = [
    event.search_id,
    event.user_id ? Number(event.user_id) : null,
    event.normalized_query,
    event.original_query || null,
    event.search_source || 'global_search',
    Number(event.results_count || 0),
    Number(event.page || 1),
    event.filters_applied ? JSON.stringify(event.filters_applied) : null,
    event.sort_option || 'relevance',
  ];

  const [result] = await pool.query(sql, params);
  return result.insertId;
}

/**
 * Inserts a search result click event.
 * @param {object} click
 */
export async function insertSearchClick(click) {
  const pool = getPool();
  const sql = `
    INSERT INTO search_clicks (
      search_id, user_id, course_id, result_position,
      search_source, normalized_query
    ) VALUES (?, ?, ?, ?, ?, ?)
  `;
  const params = [
    click.search_id,
    click.user_id ? Number(click.user_id) : null,
    Number(click.course_id),
    Number(click.result_position),
    click.search_source || 'global_search',
    click.normalized_query || null,
  ];

  const [result] = await pool.query(sql, params);
  return result.insertId;
}

/**
 * Retrieves aggregate overview metrics for search events and clicks within a date range.
 */
export async function getSearchOverview({ startDate, endDate }) {
  const pool = getPool();
  const startDateTime = `${startDate} 00:00:00`;
  const endDateTime = `${endDate} 23:59:59`;

  // Search event aggregates
  const [eventRows] = await pool.query(`
    SELECT 
      COUNT(*) AS total_searches,
      COUNT(DISTINCT normalized_query) AS unique_queries,
      SUM(CASE WHEN results_count > 0 THEN 1 ELSE 0 END) AS searches_with_results,
      SUM(CASE WHEN results_count = 0 THEN 1 ELSE 0 END) AS zero_result_searches,
      COALESCE(AVG(results_count), 0) AS avg_results_returned
    FROM search_events
    WHERE created_at BETWEEN ? AND ?
  `, [startDateTime, endDateTime]);

  // Click aggregates
  const [clickRows] = await pool.query(`
    SELECT 
      COUNT(*) AS total_clicks,
      COUNT(DISTINCT search_id) AS searches_with_clicks
    FROM search_clicks
    WHERE created_at BETWEEN ? AND ?
  `, [startDateTime, endDateTime]);

  const totalSearches = Number(eventRows[0]?.total_searches || 0);
  const uniqueQueries = Number(eventRows[0]?.unique_queries || 0);
  const searchesWithResults = Number(eventRows[0]?.searches_with_results || 0);
  const zeroResultSearches = Number(eventRows[0]?.zero_result_searches || 0);
  const avgResultsReturned = Number(Number(eventRows[0]?.avg_results_returned || 0).toFixed(1));

  const totalClicks = Number(clickRows[0]?.total_clicks || 0);
  const searchesWithClicks = Number(clickRows[0]?.searches_with_clicks || 0);

  const zeroResultPercentage = totalSearches > 0
    ? Number(((zeroResultSearches / totalSearches) * 100).toFixed(2))
    : 0;

  // Search CTR = (Searches resulting in at least 1 course click / Total searches) * 100
  const searchCtrPercentage = totalSearches > 0
    ? Number(((searchesWithClicks / totalSearches) * 100).toFixed(2))
    : 0;

  const clicksPerSearch = totalSearches > 0
    ? Number((totalClicks / totalSearches).toFixed(2))
    : 0;

  return {
    total_searches: totalSearches,
    unique_queries: uniqueQueries,
    searches_with_results: searchesWithResults,
    zero_result_searches: zeroResultSearches,
    zero_result_percentage: zeroResultPercentage,
    avg_results_returned: avgResultsReturned,
    total_clicks: totalClicks,
    searches_with_clicks: searchesWithClicks,
    search_ctr_percentage: searchCtrPercentage,
    clicks_per_search: clicksPerSearch,
    start_date: startDate,
    end_date: endDate,
  };
}

/**
 * Retrieves top search queries ordered by search frequency.
 */
export async function getTopSearchQueries({ startDate, endDate, limit = 20 }) {
  const pool = getPool();
  const startDateTime = `${startDate} 00:00:00`;
  const endDateTime = `${endDate} 23:59:59`;

  const [rows] = await pool.query(`
    SELECT 
      normalized_query AS query,
      COUNT(*) AS search_count,
      ROUND(AVG(results_count), 1) AS avg_results_count,
      SUM(CASE WHEN results_count = 0 THEN 1 ELSE 0 END) AS zero_result_count
    FROM search_events
    WHERE created_at BETWEEN ? AND ?
    GROUP BY normalized_query
    ORDER BY search_count DESC, query ASC
    LIMIT ?
  `, [startDateTime, endDateTime, Number(limit)]);

  return rows.map(r => ({
    query: r.query,
    search_count: Number(r.search_count),
    avg_results_count: Number(r.avg_results_count || 0),
    zero_result_count: Number(r.zero_result_count || 0),
  }));
}

/**
 * Retrieves queries that returned zero results, ordered by frequency and recency.
 */
export async function getZeroResultQueries({ startDate, endDate, limit = 20 }) {
  const pool = getPool();
  const startDateTime = `${startDate} 00:00:00`;
  const endDateTime = `${endDate} 23:59:59`;

  const [rows] = await pool.query(`
    SELECT 
      normalized_query AS query,
      COUNT(*) AS search_count,
      MAX(created_at) AS last_searched_at
    FROM search_events
    WHERE results_count = 0
      AND created_at BETWEEN ? AND ?
    GROUP BY normalized_query
    ORDER BY search_count DESC, last_searched_at DESC
    LIMIT ?
  `, [startDateTime, endDateTime, Number(limit)]);

  return rows.map(r => ({
    query: r.query,
    search_count: Number(r.search_count),
    last_searched_at: r.last_searched_at,
  }));
}

/**
 * Retrieves the most clicked courses from search results.
 */
export async function getMostClickedCourses({ startDate, endDate, limit = 20 }) {
  const pool = getPool();
  const startDateTime = `${startDate} 00:00:00`;
  const endDateTime = `${endDate} 23:59:59`;

  const [rows] = await pool.query(`
    SELECT 
      sc.course_id,
      co.course_name,
      co.slug AS course_slug,
      COUNT(*) AS total_clicks,
      ROUND(AVG(sc.result_position), 1) AS avg_clicked_position
    FROM search_clicks sc
    LEFT JOIN courses co ON co.id = sc.course_id
    WHERE sc.created_at BETWEEN ? AND ?
    GROUP BY sc.course_id, co.course_name, co.slug
    ORDER BY total_clicks DESC, avg_clicked_position ASC
    LIMIT ?
  `, [startDateTime, endDateTime, Number(limit)]);

  return rows.map(r => ({
    course_id: Number(r.course_id),
    course_name: r.course_name || 'Unknown Course',
    course_slug: r.course_slug || null,
    total_clicks: Number(r.total_clicks),
    avg_clicked_position: Number(r.avg_clicked_position || 1),
  }));
}

/**
 * Analyzes click distribution across result positions (1, 2, 3, 4-5, 6-10, 10+).
 */
export async function getResultPositionAnalysis({ startDate, endDate }) {
  const pool = getPool();
  const startDateTime = `${startDate} 00:00:00`;
  const endDateTime = `${endDate} 23:59:59`;

  const [rows] = await pool.query(`
    SELECT 
      CASE 
        WHEN result_position = 1 THEN 'position_1'
        WHEN result_position = 2 THEN 'position_2'
        WHEN result_position = 3 THEN 'position_3'
        WHEN result_position BETWEEN 4 AND 5 THEN 'positions_4_5'
        WHEN result_position BETWEEN 6 AND 10 THEN 'positions_6_10'
        ELSE 'positions_above_10'
      END AS position_bracket,
      COUNT(*) AS click_count
    FROM search_clicks
    WHERE created_at BETWEEN ? AND ?
    GROUP BY position_bracket
  `, [startDateTime, endDateTime]);

  const distribution = {
    position_1: 0,
    position_2: 0,
    position_3: 0,
    positions_4_5: 0,
    positions_6_10: 0,
    positions_above_10: 0,
  };

  let totalClicks = 0;
  for (const r of rows) {
    const count = Number(r.click_count || 0);
    if (distribution[r.position_bracket] !== undefined) {
      distribution[r.position_bracket] = count;
    }
    totalClicks += count;
  }

  const position1Percentage = totalClicks > 0
    ? Number(((distribution.position_1 / totalClicks) * 100).toFixed(2))
    : 0;

  return {
    total_clicks: totalClicks,
    distribution,
    position_1_percentage: position1Percentage,
    start_date: startDate,
    end_date: endDate,
  };
}

/**
 * Retrieves daily search and click activity trends.
 */
export async function getSearchTrends({ startDate, endDate }) {
  const pool = getPool();
  const startDateTime = `${startDate} 00:00:00`;
  const endDateTime = `${endDate} 23:59:59`;

  const [searchRows] = await pool.query(`
    SELECT 
      DATE(created_at) AS date_str,
      COUNT(*) AS total_searches,
      SUM(CASE WHEN results_count = 0 THEN 1 ELSE 0 END) AS zero_result_searches,
      COUNT(DISTINCT normalized_query) AS unique_queries
    FROM search_events
    WHERE created_at BETWEEN ? AND ?
    GROUP BY DATE(created_at)
    ORDER BY date_str ASC
  `, [startDateTime, endDateTime]);

  const [clickRows] = await pool.query(`
    SELECT 
      DATE(created_at) AS date_str,
      COUNT(*) AS total_clicks
    FROM search_clicks
    WHERE created_at BETWEEN ? AND ?
    GROUP BY DATE(created_at)
    ORDER BY date_str ASC
  `, [startDateTime, endDateTime]);

  const clickMap = new Map();
  for (const c of clickRows) {
    const d = typeof c.date_str === 'string' ? c.date_str : new Date(c.date_str).toISOString().split('T')[0];
    clickMap.set(d, Number(c.total_clicks || 0));
  }

  return searchRows.map(s => {
    const d = typeof s.date_str === 'string' ? s.date_str : new Date(s.date_str).toISOString().split('T')[0];
    return {
      date: d,
      total_searches: Number(s.total_searches || 0),
      zero_result_searches: Number(s.zero_result_searches || 0),
      unique_queries: Number(s.unique_queries || 0),
      total_clicks: clickMap.get(d) || 0,
    };
  });
}

/**
 * Deletes search telemetry and clicks older than a specified number of days.
 */
export async function deleteTelemetryOlderThan(daysToKeep = 90) {
  const pool = getPool();
  const days = Math.max(Number(daysToKeep), 7);

  const [clicksResult] = await pool.query(
    'DELETE FROM search_clicks WHERE created_at < DATE_SUB(NOW(), INTERVAL ? DAY)',
    [days]
  );

  const [eventsResult] = await pool.query(
    'DELETE FROM search_events WHERE created_at < DATE_SUB(NOW(), INTERVAL ? DAY)',
    [days]
  );

  return {
    deleted_clicks: Number(clicksResult?.affectedRows || 0),
    deleted_events: Number(eventsResult?.affectedRows || 0),
    days_retained: days,
  };
}

export default {
  insertSearchEvent,
  insertSearchClick,
  getSearchOverview,
  getTopSearchQueries,
  getZeroResultQueries,
  getMostClickedCourses,
  getResultPositionAnalysis,
  getSearchTrends,
  deleteTelemetryOlderThan,
};
