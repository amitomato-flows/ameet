import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { semanticSearch } from '../services/embeddings.js';
import { authMiddleware } from '../middleware/auth.js';
import { db } from '../db/index.js';
import { meetings } from '../db/schema.js';
import { eq } from 'drizzle-orm';

const searchQuerySchema = z.object({
  q: z.string().min(1),
  limit: z.coerce.number().min(1).max(50).default(10),
  meeting_id: z.string().uuid().optional(),
});

export async function searchRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', authMiddleware);

  app.get('/', async (request: FastifyRequest, reply: FastifyReply) => {
    const query = searchQuerySchema.parse(request.query);

    const results = await semanticSearch(query.q, {
      meetingId: query.meeting_id,
      limit: query.limit,
    });

    // Enrich with meeting titles
    const enriched = await Promise.all(
      results.map(async (result) => {
        const [meeting] = await db
          .select({ title: meetings.title, createdAt: meetings.createdAt })
          .from(meetings)
          .where(eq(meetings.id, result.meetingId));

        return {
          ...result,
          meetingTitle: meeting?.title || '',
          meetingDate: meeting?.createdAt?.toISOString() || '',
        };
      })
    );

    return {
      data: enriched,
      error: null,
      meta: { query: query.q, resultCount: enriched.length },
    };
  });
}
