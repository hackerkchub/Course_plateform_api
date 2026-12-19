import repo from './notification.repository.js';
import { sendEmail } from './transports/smtp.transport.js';
import { sendSmsMessage } from './transports/sms.transport.js';
import { sendWhatsAppMessage } from './transports/whatsapp.transport.js';
import { buildWhatsAppParameters } from './notification.events.js';
import { classifyAndSanitizeNotificationError } from './notification.errors.js';

import { BRAND_CONFIG } from '../../config/brand.js';

let workerInterval = null;
let isProcessing = false;

/**
 * Process a single claimed notification
 */
async function processNotification(item) {
  try {
    const payload = typeof item.payload === 'string' ? JSON.parse(item.payload || '{}') : (item.payload || {});
    let result = null;

    if (item.channel === 'email') {
      result = await sendEmail({
        to: item.recipient,
        subject: payload.subject || item.title || `Notification from ${BRAND_CONFIG.name}`,
        html: payload.html,
        text: payload.text,
      });
    } else if (item.channel === 'sms') {
      result = await sendSmsMessage({
        to: item.recipient,
        text: payload.smsText || payload.text || payload.subject,
      });
    } else if (item.channel === 'whatsapp') {
      const templateParams =
        payload.parameters ||
        (payload.eventData ? buildWhatsAppParameters(item.template_name, payload.eventData) : null);

      result = await sendWhatsAppMessage({
        to: item.recipient,
        template: item.template_name,
        parameters: templateParams,
        text: payload.text,
      });
    } else if (item.channel === 'inapp') {
      result = { success: true };
    } else {
      throw new Error(`Unsupported notification channel: ${item.channel}`);
    }

    if (result?.skipped) {
      const sanitizedSkip = classifyAndSanitizeNotificationError(
        result.reason || 'Delivery skipped by transport configuration',
        item.channel
      );
      await repo.markNotificationSkipped(item.id, sanitizedSkip.userMessage);
      return;
    }

    await repo.markNotificationSent(item.id);
  } catch (error) {
    const classified = classifyAndSanitizeNotificationError(error?.message, item.channel);
    console.error(
      `[Notification Worker Error] Notification #${item.id} (${item.channel}, ${classified.category}):`,
      classified.diagnostic || classified.userMessage
    );

    if (classified.category === 'consent_missing') {
      await repo.markNotificationSkipped(item.id, classified.userMessage);
      return;
    }

    await repo.markNotificationFailed(item.id, classified.userMessage, {
      isPermanent: classified.isPermanent,
      failureCategory: classified.category,
      diagnostic: classified.diagnostic,
    });
  }
}

/**
 * Run a single iteration of the queue worker
 */
export async function runWorkerIteration(batchSize = 10, options = {}) {
  if (isProcessing) return;
  isProcessing = true;

  try {
    // 1. Stale processing lease recovery (e.g. crashed process)
    await repo.recoverStaleProcessing(5);

    // 2. Claim queued notifications via atomic CAS (MariaDB 10.4.32 compatible)
    const claimedItems = await repo.claimQueuedNotifications(batchSize, options);

    if (claimedItems.length > 0) {
      for (const item of claimedItems) {
        await processNotification(item);
      }
    }
  } catch (error) {
    console.error('[Notification Worker Iteration Error]:', error.message);
  } finally {
    isProcessing = false;
  }
}

/**
 * Start the background polling worker
 */
export function startNotificationWorker(pollIntervalMs = 5000) {
  if (workerInterval) return;
  console.log(`[Notification Worker] Starting background worker (poll interval: ${pollIntervalMs}ms)`);
  // Run first iteration immediately
  runWorkerIteration().catch(() => {});
  workerInterval = setInterval(() => {
    runWorkerIteration().catch(() => {});
  }, pollIntervalMs);
}

/**
 * Stop the background polling worker
 */
export function stopNotificationWorker() {
  if (workerInterval) {
    clearInterval(workerInterval);
    workerInterval = null;
    console.log('[Notification Worker] Stopped background worker');
  }
}

export default {
  runWorkerIteration,
  startNotificationWorker,
  stopNotificationWorker,
};
