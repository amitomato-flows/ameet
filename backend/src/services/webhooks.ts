import crypto from 'crypto';
import { db } from '../db/index.js';
import { webhookRegistrations, webhookDeliveries } from '../db/schema.js';
import { eq, sql } from 'drizzle-orm';
import { webhookQueue } from '../utils/queue.js';
import { logger } from '../utils/logger.js';

export type WebhookEventType =
  | 'meeting.created'
  | 'meeting.completed'
  | 'meeting.failed'
  | 'transcript.ready'
  | 'action_items.extracted'
  | 'action_item.status_changed';

export interface WebhookPayload {
  event: WebhookEventType;
  [key: string]: unknown;
}

function signPayload(payload: string, secret: string): string {
  return `sha256=${crypto.createHmac('sha256', secret).update(payload).digest('hex')}`;
}

export async function emitEvent(
  eventType: WebhookEventType,
  payload: Record<string, unknown>
): Promise<void> {
  const fullPayload: WebhookPayload = {
    event: eventType,
    ...payload,
  };

  // Find all active webhooks subscribed to this event
  const webhooks = await db
    .select()
    .from(webhookRegistrations)
    .where(eq(webhookRegistrations.active, true));

  const matchingWebhooks = webhooks.filter(
    (wh) => !wh.events || wh.events.length === 0 || wh.events.includes(eventType)
  );

  for (const webhook of matchingWebhooks) {
    await webhookQueue.add('deliver', {
      webhookId: webhook.id,
      url: webhook.url,
      secret: webhook.secret,
      eventType,
      payload: fullPayload,
    });
  }

  logger.info('Webhook event emitted', { eventType, webhookCount: matchingWebhooks.length });
}

export async function deliverWebhook(job: {
  webhookId: string;
  url: string;
  secret: string | null;
  eventType: string;
  payload: WebhookPayload;
}): Promise<void> {
  const { webhookId, url, secret, eventType, payload } = job;
  const body = JSON.stringify(payload);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'Ameet/1.0',
  };

  if (secret) {
    headers['X-Meeting-Signature'] = signPayload(body, secret);
  }

  let responseStatus: number | null = null;
  let error: string | null = null;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body,
      signal: AbortSignal.timeout(10000), // 10s timeout
    });
    responseStatus = response.status;

    if (!response.ok) {
      error = `HTTP ${response.status}: ${await response.text().catch(() => 'No body')}`;
      throw new Error(error);
    }
  } catch (err) {
    error = error || (err as Error).message;
    logger.error('Webhook delivery failed', { webhookId, url, error });

    // Log delivery attempt
    await db.insert(webhookDeliveries).values({
      webhookId,
      eventType,
      payload,
      responseStatus,
      deliveredAt: new Date(),
      error,
    });

    throw err; // Let BullMQ retry
  }

  // Log successful delivery
  await db.insert(webhookDeliveries).values({
    webhookId,
    eventType,
    payload,
    responseStatus,
    deliveredAt: new Date(),
    error: null,
  });
}

export async function sendTestWebhook(webhookId: string): Promise<{ status: number }> {
  const [webhook] = await db
    .select()
    .from(webhookRegistrations)
    .where(eq(webhookRegistrations.id, webhookId));

  if (!webhook) throw new Error('Webhook not found');

  const testPayload: WebhookPayload = {
    event: 'meeting.created',
    meeting_id: '00000000-0000-0000-0000-000000000000',
    title: 'בדיקת webhook',
    created_at: new Date().toISOString(),
    test: true,
  };

  const body = JSON.stringify(testPayload);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (webhook.secret) {
    headers['X-Meeting-Signature'] = signPayload(body, webhook.secret);
  }

  const response = await fetch(webhook.url, {
    method: 'POST',
    headers,
    body,
    signal: AbortSignal.timeout(10000),
  });

  await db.insert(webhookDeliveries).values({
    webhookId: webhook.id,
    eventType: 'test',
    payload: testPayload,
    responseStatus: response.status,
    deliveredAt: new Date(),
    error: response.ok ? null : `HTTP ${response.status}`,
  });

  return { status: response.status };
}
