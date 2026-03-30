import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import path from 'path';
import { db } from '../db/index.js';
import { meetings, transcripts, summaries, actionItems } from '../db/schema.js';
import { eq, desc, and, gte, lte, sql } from 'drizzle-orm';
import { authMiddleware } from '../middleware/auth.js';
import { storage } from '../utils/storage.js';
import { transcriptionQueue, aiProcessingQueue } from '../utils/queue.js';
import { emitEvent } from '../services/webhooks.js';
import { logger } from '../utils/logger.js';

const createMeetingSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional(),
  language: z.string().length(2).default('he'),
  participants: z.array(z.string()).default([]),
});

const updateMeetingSchema = z.object({
  title: z.string().min(1).optional(),
  description: z.string().optional(),
  participants: z.array(z.string()).optional(),
});

const listQuerySchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(20),
  status: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  language: z.string().optional(),
});

export async function meetingsRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', authMiddleware);

  // Create meeting + upload audio
  app.post('/', async (request: FastifyRequest, reply: FastifyReply) => {
    const parts = request.parts();
    let metadata: z.infer<typeof createMeetingSchema> = {
      title: 'פגישה חדשה',
      language: 'he',
      participants: [],
    };
    let audioBuffer: Buffer | null = null;
    let audioFilename = '';

    for await (const part of parts) {
      if (part.type === 'file') {
        const chunks: Buffer[] = [];
        for await (const chunk of part.file) {
          chunks.push(chunk);
        }
        audioBuffer = Buffer.concat(chunks);
        audioFilename = `${uuidv4()}${path.extname(part.filename || '.webm')}`;
      } else {
        const value = part.value as string;
        if (part.fieldname === 'title') metadata.title = value;
        else if (part.fieldname === 'description') metadata.description = value;
        else if (part.fieldname === 'language') metadata.language = value;
        else if (part.fieldname === 'participants') {
          try { metadata.participants = JSON.parse(value); } catch { metadata.participants = [value]; }
        }
      }
    }

    // Save audio file
    let audioPath: string | null = null;
    if (audioBuffer) {
      audioPath = await storage.save(audioFilename, audioBuffer);
    }

    // Create meeting record
    const [meeting] = await db
      .insert(meetings)
      .values({
        title: metadata.title,
        description: metadata.description,
        language: metadata.language,
        participants: metadata.participants,
        audioPath,
        status: audioPath ? 'pending' : 'pending',
      })
      .returning();

    // Emit webhook
    await emitEvent('meeting.created', {
      meeting_id: meeting.id,
      title: meeting.title,
      created_at: meeting.createdAt?.toISOString(),
    });

    // Queue transcription if audio was uploaded
    if (audioPath) {
      await transcriptionQueue.add('transcribe', {
        meetingId: meeting.id,
        audioPath,
        language: metadata.language,
      });
    }

    return reply.status(201).send({
      data: meeting,
      error: null,
      meta: { message: audioPath ? 'הפגישה נוצרה והתמלול מתחיל' : 'הפגישה נוצרה' },
    });
  });

  // List meetings
  app.get('/', async (request: FastifyRequest, reply: FastifyReply) => {
    const query = listQuerySchema.parse(request.query);
    const offset = (query.page - 1) * query.limit;

    const conditions = [];
    if (query.status) conditions.push(eq(meetings.status, query.status));
    if (query.language) conditions.push(eq(meetings.language, query.language));
    if (query.from) conditions.push(gte(meetings.createdAt, new Date(query.from)));
    if (query.to) conditions.push(lte(meetings.createdAt, new Date(query.to)));

    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [items, countResult] = await Promise.all([
      db.select().from(meetings).where(where).orderBy(desc(meetings.createdAt)).limit(query.limit).offset(offset),
      db.select({ count: sql<number>`count(*)` }).from(meetings).where(where),
    ]);

    const total = Number(countResult[0].count);

    return {
      data: items,
      error: null,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  });

  // Get single meeting with all related data
  app.get('/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const { id } = request.params;

    const [meeting] = await db.select().from(meetings).where(eq(meetings.id, id));
    if (!meeting) {
      return reply.status(404).send({ data: null, error: 'פגישה לא נמצאה', meta: null });
    }

    const [transcript, summary, items] = await Promise.all([
      db.select().from(transcripts).where(eq(transcripts.meetingId, id)).limit(1),
      db.select().from(summaries).where(eq(summaries.meetingId, id)).limit(1),
      db.select().from(actionItems).where(eq(actionItems.meetingId, id)),
    ]);

    return {
      data: {
        ...meeting,
        transcript: transcript[0] || null,
        summary: summary[0] || null,
        actionItems: items,
      },
      error: null,
      meta: null,
    };
  });

  // Update meeting
  app.patch('/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const { id } = request.params;
    const body = updateMeetingSchema.parse(request.body);

    const [updated] = await db
      .update(meetings)
      .set({ ...body, updatedAt: new Date() })
      .where(eq(meetings.id, id))
      .returning();

    if (!updated) {
      return reply.status(404).send({ data: null, error: 'פגישה לא נמצאה', meta: null });
    }

    return { data: updated, error: null, meta: null };
  });

  // Delete meeting (soft delete by marking status)
  app.delete('/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const { id } = request.params;

    // Delete audio file
    const [meeting] = await db.select().from(meetings).where(eq(meetings.id, id));
    if (meeting?.audioPath) {
      await storage.delete(meeting.audioPath);
    }

    await db.delete(meetings).where(eq(meetings.id, id));
    return { data: null, error: null, meta: { message: 'הפגישה נמחקה' } };
  });

  // Re-process meeting AI
  app.post('/:id/reprocess', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const { id } = request.params;

    const [transcript] = await db.select().from(transcripts).where(eq(transcripts.meetingId, id));
    if (!transcript) {
      return reply.status(400).send({ data: null, error: 'אין תמלול לפגישה זו', meta: null });
    }

    // Delete existing summary and action items
    await db.delete(summaries).where(eq(summaries.meetingId, id));
    await db.delete(actionItems).where(eq(actionItems.meetingId, id));

    // Queue AI processing
    await aiProcessingQueue.add('process', {
      meetingId: id,
      transcriptId: transcript.id,
      rawText: transcript.rawText,
      segments: transcript.segments,
      language: transcript.language || 'he',
    });

    await db
      .update(meetings)
      .set({ status: 'processing', updatedAt: new Date() })
      .where(eq(meetings.id, id));

    return { data: null, error: null, meta: { message: 'העיבוד מחדש התחיל' } };
  });

  // Get transcript
  app.get('/:id/transcript', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const { id } = request.params;
    const [transcript] = await db.select().from(transcripts).where(eq(transcripts.meetingId, id));
    if (!transcript) {
      return reply.status(404).send({ data: null, error: 'תמלול לא נמצא', meta: null });
    }
    return { data: transcript, error: null, meta: null };
  });

  // Get audio URL
  app.get('/:id/audio', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const { id } = request.params;
    const [meeting] = await db.select().from(meetings).where(eq(meetings.id, id));
    if (!meeting?.audioPath) {
      return reply.status(404).send({ data: null, error: 'קובץ שמע לא נמצא', meta: null });
    }
    const url = await storage.getSignedUrl(meeting.audioPath);
    return { data: { url }, error: null, meta: null };
  });

  // Export meeting
  app.get('/:id/export', async (request: FastifyRequest<{ Params: { id: string }; Querystring: { format?: string } }>, reply: FastifyReply) => {
    const { id } = request.params;
    const format = (request.query as { format?: string }).format || 'txt';

    const [meeting] = await db.select().from(meetings).where(eq(meetings.id, id));
    const [transcript] = await db.select().from(transcripts).where(eq(transcripts.meetingId, id));
    const [summary] = await db.select().from(summaries).where(eq(summaries.meetingId, id));

    if (!meeting) {
      return reply.status(404).send({ data: null, error: 'פגישה לא נמצאה', meta: null });
    }

    const segments = (transcript?.segments || []) as Array<{ speaker: string; start: number; text: string }>;

    let content = `${meeting.title}\n`;
    content += `תאריך: ${meeting.createdAt?.toLocaleDateString('he-IL')}\n`;
    content += `משתתפים: ${(meeting.participants as string[])?.join(', ') || 'לא צוינו'}\n\n`;

    if (summary) {
      content += `── סיכום ──\n${summary.executiveSummary}\n\n`;
      if ((summary.decisions as string[])?.length) {
        content += `── החלטות ──\n`;
        (summary.decisions as string[]).forEach((d) => { content += `• ${d}\n`; });
        content += '\n';
      }
    }

    if (transcript?.rawText) {
      content += `── תמלול ──\n`;
      segments.forEach((seg) => {
        const mins = Math.floor(seg.start / 60);
        const secs = Math.floor(seg.start % 60);
        content += `[${mins}:${secs.toString().padStart(2, '0')}] ${seg.speaker}: ${seg.text}\n`;
      });
    }

    reply.header('Content-Type', 'text/plain; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="${meeting.title}.txt"`);
    return reply.send(content);
  });
}
