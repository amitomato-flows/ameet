import { FastifyRequest, FastifyReply } from 'fastify';
import { db } from '../db/index.js';
import { users, apiKeys } from '../db/schema.js';
import { eq } from 'drizzle-orm';
import crypto from 'crypto';

export async function authMiddleware(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  // Check for API key auth first
  const apiKey = request.headers['x-api-key'] as string | undefined;
  if (apiKey) {
    const prefix = apiKey.substring(0, 8);
    const keyHash = crypto.createHash('sha256').update(apiKey).digest('hex');
    const [found] = await db
      .select()
      .from(apiKeys)
      .where(eq(apiKeys.prefix, prefix))
      .limit(1);

    if (found && found.keyHash === keyHash) {
      // Update last used
      await db
        .update(apiKeys)
        .set({ lastUsedAt: new Date() })
        .where(eq(apiKeys.id, found.id));

      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.id, found.userId));
      if (user) {
        (request as FastifyRequest & { user: typeof user }).user = user;
        return;
      }
    }
    return reply.status(401).send({ error: 'מפתח API לא תקין', data: null, meta: null });
  }

  // Check for JWT
  try {
    await request.jwtVerify();
  } catch {
    return reply.status(401).send({ error: 'נדרשת הזדהות', data: null, meta: null });
  }
}

export async function optionalAuth(
  request: FastifyRequest,
  _reply: FastifyReply
): Promise<void> {
  try {
    await request.jwtVerify();
  } catch {
    // Not authenticated — continue without user
  }
}
