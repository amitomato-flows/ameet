import { Worker } from 'bullmq';
import { redisConnection } from './utils/queue.js';
import { processTranscriptionJob } from './jobs/transcription-job.js';
import { processAIJob } from './jobs/ai-processing-job.js';
import { processWebhookJob } from './jobs/webhook-job.js';
import { logger } from './utils/logger.js';
import { config } from './utils/config.js';

logger.info('Starting BullMQ workers...');

const transcriptionWorker = new Worker('transcription', processTranscriptionJob, {
  connection: redisConnection,
  concurrency: 2,
});

const aiWorker = new Worker('ai-processing', processAIJob, {
  connection: redisConnection,
  concurrency: 3,
});

const webhookWorker = new Worker('webhooks', processWebhookJob, {
  connection: redisConnection,
  concurrency: 10,
});

// Event handlers
for (const [name, worker] of Object.entries({
  transcription: transcriptionWorker,
  'ai-processing': aiWorker,
  webhooks: webhookWorker,
})) {
  worker.on('completed', (job) => {
    logger.info(`Job completed: ${name}`, { jobId: job.id });
  });

  worker.on('failed', (job, err) => {
    logger.error(`Job failed: ${name}`, { jobId: job?.id, error: err.message });
  });
}

logger.info('All workers started');

// Graceful shutdown
async function shutdown(): Promise<void> {
  logger.info('Shutting down workers...');
  await Promise.all([
    transcriptionWorker.close(),
    aiWorker.close(),
    webhookWorker.close(),
  ]);
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
