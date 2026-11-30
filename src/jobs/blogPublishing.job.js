import logger from '../config/logger.js';
import { processScheduledPublishingService } from '../modules/blogs/blog.service.js';

/**
 * Scheduled Publishing Background Job
 * Runs periodically to transition scheduled blogs to published status
 * when scheduled_publish_at <= NOW().
 */
export async function runBlogPublishingJob() {
  try {
    const result = await processScheduledPublishingService();
    if (result.processedCount > 0) {
      logger.info(
        { count: result.processedCount, ids: result.publishedIds },
        `[BlogPublishingJob] Successfully published ${result.processedCount} scheduled article(s)`
      );
    }
    return result;
  } catch (error) {
    logger.error(
      { err: error.message, stack: error.stack },
      '[BlogPublishingJob] Error processing scheduled blog publication'
    );
    // Never rethrow to prevent breaking the overall scheduler loop
    return { processedCount: 0, error: error.message };
  }
}

export default runBlogPublishingJob;
