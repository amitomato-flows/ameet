import { Job } from 'bullmq';
import { deliverWebhook } from '../services/webhooks.js';

export interface WebhookJobData {
  webhookId: string;
  url: string;
  secret: string | null;
  eventType: string;
  payload: Record<string, unknown>;
}

export async function processWebhookJob(job: Job<WebhookJobData>): Promise<void> {
  await deliverWebhook(job.data as Parameters<typeof deliverWebhook>[0]);
}
