import { Job } from 'bullmq';
import { db } from '../db/index.js';
import { meetings, transcripts } from '../db/schema.js';
import { eq } from 'drizzle-orm';
import { transcribeAudio } from '../services/transcription.js';
import { aiProcessingQueue } from '../utils/queue.js';
import { emitEvent } from '../services/webhooks.js';
import { logger } from '../utils/logger.js';

export interface TranscriptionJobData {
  meetingId: string;
  audioPath: string;
  language: string;
}

export async function processTranscriptionJob(
  job: Job<TranscriptionJobData>
): Promise<void> {
  const { meetingId, audioPath, language } = job.data;
  logger.info('Starting transcription job', { meetingId });

  try {
    // Update meeting status
    await db
      .update(meetings)
      .set({ status: 'processing', updatedAt: new Date() })
      .where(eq(meetings.id, meetingId));

    // Transcribe
    const result = await transcribeAudio(audioPath, language);

    // Save transcript
    const [transcript] = await db
      .insert(transcripts)
      .values({
        meetingId,
        rawText: result.rawText,
        segments: result.segments,
        language: result.language,
        modelUsed: result.modelUsed,
      })
      .returning();

    // Update meeting duration
    await db
      .update(meetings)
      .set({
        durationSeconds: result.durationSeconds,
        updatedAt: new Date(),
      })
      .where(eq(meetings.id, meetingId));

    // Emit webhook
    await emitEvent('transcript.ready', {
      meeting_id: meetingId,
      transcript_id: transcript.id,
      word_count: result.rawText.split(/\s+/).length,
      language: result.language,
    });

    // Queue AI processing
    await aiProcessingQueue.add('process', {
      meetingId,
      transcriptId: transcript.id,
      rawText: result.rawText,
      segments: result.segments,
      language: result.language,
    });

    logger.info('Transcription completed', { meetingId, transcriptId: transcript.id });
  } catch (error) {
    logger.error('Transcription failed', { meetingId, error: (error as Error).message });

    await db
      .update(meetings)
      .set({ status: 'failed', updatedAt: new Date() })
      .where(eq(meetings.id, meetingId));

    await emitEvent('meeting.failed', {
      meeting_id: meetingId,
      stage: 'transcription',
      error: (error as Error).message,
      failed_at: new Date().toISOString(),
    });

    throw error;
  }
}
