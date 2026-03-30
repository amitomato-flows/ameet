import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import { actionItems } from '../db/schema.js';
import { eq, and, desc, sql } from 'drizzle-orm';
import { authMiddleware } from '../middleware/auth.js';
import { emitEvent } from '../services/webhooks.js';

const createSchema = z.object({
  meetingId: z.string().uuid().optional(),
  owner: z.string().optional(),
  task: z.string().min(1),
  deadline: z.string().optional(),
  status: z.enum(['pending', 'in_progress', 'done', 'cancelled']).default('pending'),
});

const updateSchema = z.object({
  owner: z.string().optional(),
  task: z.string().optional(),
  deadline: z.string().nullable().optional(),
  status: z.enum(['pending', 'in_progress', 'done', 'cancelled']).optional(),
});

const bulkSchema = z.object({
  ids: z.array(z.string().uuid()),
  status: z.enum(['pending', 'in_progress', 'done', 'cancelled']),
});

const listQuerySchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(50),
  status: z.string().optional(),
  meetingId: z.string().uuid().optional(),
  owner: z.string().optional(),
});

export async function actionItemsRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', authMiddleware);

  // List action items
  app.get('/', async (request: FastifyRequest, reply: FastifyReply) => {
    const query = listQuerySchema.parse(request.query);
    const offset = (query.page - 1) * query.limit;

    const conditions = [];
    if (query.status) conditions.push(eq(actionItems.status, query.status));
    if (query.meetingId) conditions.push(eq(actionItems.meetingId, query.meetingId));
    if (query.owner) conditions.push(eq(actionItems.owner, query.owner));

    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [items, countResult] = await Promise.all([
      db.select().from(actionItems).where(where).orderBy(desc(actionItems.createdAt)).limit(query.limit).offset(offset),
      db.select({ count: sql<number>`count(*)` }).from(actionItems).where(where),
    ]);

    return {
      data: items,
      error: null,
      meta: { page: query.page, limit: query.limit, total: Number(countResult[0].count) },
    };
  });

  // Create action item manually
  app.post('/', async (request: FastifyRequest, reply: FastifyReply) => {
    const body = createSchema.parse(request.body);

    const [item] = await db
      .insert(actionItems)
      .values({
        meetingId: body.meetingId || '00000000-0000-0000-0000-000000000000',
        owner: body.owner,
        task: body.task,
        deadline: body.deadline,
        status: body.status,
      })
      .returning();

    return reply.status(201).send({ data: item, error: null, meta: null });
  });

  // Update action item
  app.patch('/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const { id } = request.params;
    const body = updateSchema.parse(request.body);

    // Get current status for webhook
    const [current] = await db.select().from(actionItems).where(eq(actionItems.id, id));
    if (!current) {
      return reply.status(404).send({ data: null, error: 'משימה לא נמצאה', meta: null });
    }

    const [updated] = await db
      .update(actionItems)
      .set({ ...body, updatedAt: new Date() })
      .where(eq(actionItems.id, id))
      .returning();

    // Emit status change webhook
    if (body.status && body.status !== current.status) {
      await emitEvent('action_item.status_changed', {
        item_id: id,
        meeting_id: current.meetingId,
        old_status: current.status,
        new_status: body.status,
        updated_at: new Date().toISOString(),
      });
    }

    return { data: updated, error: null, meta: null };
  });

  // Delete action item
  app.delete('/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const { id } = request.params;
    await db.delete(actionItems).where(eq(actionItems.id, id));
    return { data: null, error: null, meta: { message: 'משימה נמחקה' } };
  });

  // Bulk update
  app.post('/bulk', async (request: FastifyRequest, reply: FastifyReply) => {
    const body = bulkSchema.parse(request.body);

    for (const id of body.ids) {
      await db
        .update(actionItems)
        .set({ status: body.status, updatedAt: new Date() })
        .where(eq(actionItems.id, id));
    }

    return { data: null, error: null, meta: { message: `${body.ids.length} משימות עודכנו` } };
  });
}
