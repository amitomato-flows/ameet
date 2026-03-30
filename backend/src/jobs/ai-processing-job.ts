import { Job } from 'bullmq';
import { db } from '../db/index.js';
import { meetings, summaries, actionItems } from '../db/schema.js';
import { eq } from 'drizzle-orm';
import {
  generateSummary,
  extractActionItems,
  segmentTopics,
  generateFollowUps,
} from '../services/ai-processing.js';
import { indexTranscript } from '../services/embeddings.js';
import { emitEvent } from '../services/webhooks.js';
import { syncMeetingToSheets, syncActionItemsToSheets } from '../integrations/google-sheets.js';
import { logger } from '../utils/logger.js';

export interface AIProcessingJobData {
  meetingId: string;
  transcriptId: string;
  rawText: string;
  segments: Array<{ start: number; end: number; text: string; speaker: string }>;
  language: string;
}

export async function processAIJob(
  job: Job<AIProcessingJobData>
): Promise<void> {
  const { meetingId, rawText, segments, language } = job.data;
  logger.info('Starting AI processing', { meetingId });

  try {
    // Run all AI tasks in parallel
    const [summaryResult, actionItemsResult, topicsResult] = await Promise.all([
      generateSummary(rawText, language),
      extractActionItems(rawText, language),
      segmentTopics(rawText, segments, language),
    ]);

    // Generate follow-ups based on the results
    const followUps = await generateFollowUps(
      rawText,
      summaryResult.executiveSummary,
      actionItemsResult,
      language
    );

    // Save summary
    await db.insert(summaries).values({
      meetingId,
      executiveSummary: summaryResult.executiveSummary,
      decisions: summaryResult.decisions,
      openQuestions: summaryResult.openQuestions,
      topics: topicsResult,
      followUpSuggestions: followUps,
      modelUsed: 'claude-sonnet-4-20250514',
    });

    // Save action items
    const savedItems = [];
    for (const item of actionItemsResult) {
      const [saved] = await db
        .insert(actionItems)
        .values({
          meetingId,
          owner: item.owner,
          task: item.task,
          deadline: item.deadlineMentioned || undefined,
          confidence: item.confidence,
          originalQuote: item.originalQuote,
        })
        .returning();
      savedItems.push(saved);
    }

    // Index transcript for semantic search
    await indexTranscript(meetingId, segments);

    // Update meeting status to completed
    await db
      .update(meetings)
      .set({ status: 'completed', updatedAt: new Date() })
      .where(eq(meetings.id, meetingId));

    // Emit webhooks
    await emitEvent('action_items.extracted', {
      meeting_id: meetingId,
      items: savedItems.map((item) => ({
        id: item.id,
        owner: item.owner,
        task: item.task,
        deadline: item.deadline,
        confidence: item.confidence,
      })),
    });

    const [meeting] = await db
      .select()
      .from(meetings)
      .where(eq(meetings.id, meetingId));

    await emitEvent('meeting.completed', {
      meeting_id: meetingId,
      title: meeting?.title,
      duration_seconds: meeting?.durationSeconds,
      language,
      summary: summaryResult.executiveSummary,
      participant_count: (meeting?.participants as string[])?.length || 0,
      action_item_count: savedItems.length,
      completed_at: new Date().toISOString(),
    });

    // Sync to Google Sheets (best-effort — don't fail the job if Sheets is unavailable)
    try {
      await syncMeetingToSheets({
        id: meetingId,
        title: meeting?.title || '',
        date: meeting?.createdAt?.toISOString().split('T')[0] || '',
        duration: meeting?.durationSeconds
          ? `${Math.floor(meeting.durationSeconds / 60)}:${(meeting.durationSeconds % 60).toString().padStart(2, '0')}`
          : '',
        language,
        participantCount: (meeting?.participants as string[])?.length || 0,
        actionItemCount: savedItems.length,
        summary: summaryResult.executiveSummary,
        status: 'completed',
      });

      await syncActionItemsToSheets(
        savedItems.map((item) => ({
          id: item.id,
          meetingTitle: meeting?.title || '',
          task: item.task,
          owner: item.owner || '',
          deadline: item.deadline || '',
          status: item.status || 'pending',
        }))
      );
    } catch (sheetsError) {
      logger.warn('Google Sheets sync failed (non-fatal)', { error: (sheetsError as Error).message });
    }

    logger.info('AI processing completed', { meetingId, actionItems: savedItems.length });
  } catch (error) {
    logger.error('AI processing failed', { meetingId, error: (error as Error).message });

    await db
      .update(meetings)
      .set({ status: 'failed', updatedAt: new Date() })
      .where(eq(meetings.id, meetingId));

    await emitEvent('meeting.failed', {
      meeting_id: meetingId,
      stage: 'ai_processing',
      error: (error as Error).message,
      failed_at: new Date().toISOString(),
    });

    throw error;
  }
}
