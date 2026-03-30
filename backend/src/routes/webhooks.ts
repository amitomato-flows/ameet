import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { db } from '../db/index.js';
import { webhookRegistrations, webhookDeliveries } from '../db/schema.js';
import { eq, desc } from 'drizzle-orm';
import { authMiddleware } from '../middleware/auth.js';
import { sendTestWebhook } from '../services/webhooks.js';

const createWebhookSchema = z.object({
  name: z.string().optional(),
  url: z.string().url(),
  events: z.array(z.string()).default([]),
  secret: z.string().optional(),
});

const updateWebhookSchema = z.object({
  name: z.string().optional(),
  url: z.string().url().optional(),
  events: z.array(z.string()).optional(),
  secret: z.string().optional(),
  active: z.boolean().optional(),
});

export async function webhooksRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', authMiddleware);

  // List webhooks
  app.get('/', async () => {
    const items = await db.select().from(webhookRegistrations).orderBy(desc(webhookRegistrations.createdAt));
    return { data: items, error: null, meta: null };
  });

  // Create webhook
  app.post('/', async (request: FastifyRequest, reply: FastifyReply) => {
    const body = createWebhookSchema.parse(request.body);
    const [webhook] = await db.insert(webhookRegistrations).values(body).returning();
    return reply.status(201).send({ data: webhook, error: null, meta: null });
  });

  // Update webhook
  app.patch('/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const { id } = request.params;
    const body = updateWebhookSchema.parse(request.body);
    const [updated] = await db
      .update(webhookRegistrations)
      .set(body)
      .where(eq(webhookRegistrations.id, id))
      .returning();

    if (!updated) {
      return reply.status(404).send({ data: null, error: 'Webhook לא נמצא', meta: null });
    }
    return { data: updated, error: null, meta: null };
  });

  // Delete webhook
  app.delete('/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const { id } = request.params;
    await db.delete(webhookRegistrations).where(eq(webhookRegistrations.id, id));
    return { data: null, error: null, meta: { message: 'Webhook נמחק' } };
  });

  // Test webhook
  app.post('/:id/test', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const { id } = request.params;
    try {
      const result = await sendTestWebhook(id);
      return { data: result, error: null, meta: null };
    } catch (err) {
      return reply.status(400).send({ data: null, error: (err as Error).message, meta: null });
    }
  });

  // Get delivery history
  app.get('/:id/deliveries', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const { id } = request.params;
    const deliveries = await db
      .select()
      .from(webhookDeliveries)
      .where(eq(webhookDeliveries.webhookId, id))
      .orderBy(desc(webhookDeliveries.deliveredAt))
      .limit(50);

    return { data: deliveries, error: null, meta: null };
  });
}
