import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { db } from '../db/index.js';
import { users, apiKeys } from '../db/schema.js';
import { eq } from 'drizzle-orm';
import { authMiddleware } from '../middleware/auth.js';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().optional(),
});

export async function authRoutes(app: FastifyInstance): Promise<void> {
  // Login
  app.post('/login', async (request: FastifyRequest, reply: FastifyReply) => {
    const body = loginSchema.parse(request.body);

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, body.email));

    if (!user || !(await bcrypt.compare(body.password, user.passwordHash))) {
      return reply.status(401).send({
        data: null,
        error: 'אימייל או סיסמה שגויים',
        meta: null,
      });
    }

    const accessToken = app.jwt.sign(
      { sub: user.id, email: user.email },
      { expiresIn: '15m' }
    );

    const refreshToken = app.jwt.sign(
      { sub: user.id, type: 'refresh' },
      { expiresIn: '7d' }
    );

    return {
      data: { access_token: accessToken, refresh_token: refreshToken },
      error: null,
      meta: null,
    };
  });

  // Register (for initial setup)
  app.post('/register', async (request: FastifyRequest, reply: FastifyReply) => {
    const body = registerSchema.parse(request.body);

    const existing = await db
      .select()
      .from(users)
      .where(eq(users.email, body.email));

    if (existing.length > 0) {
      return reply.status(409).send({
        data: null,
        error: 'כתובת אימייל כבר קיימת במערכת',
        meta: null,
      });
    }

    const passwordHash = await bcrypt.hash(body.password, 12);
    const [user] = await db
      .insert(users)
      .values({
        email: body.email,
        passwordHash,
        name: body.name,
      })
      .returning();

    const accessToken = app.jwt.sign(
      { sub: user.id, email: user.email },
      { expiresIn: '15m' }
    );

    const refreshToken = app.jwt.sign(
      { sub: user.id, type: 'refresh' },
      { expiresIn: '7d' }
    );

    return {
      data: { access_token: accessToken, refresh_token: refreshToken, user: { id: user.id, email: user.email, name: user.name } },
      error: null,
      meta: null,
    };
  });

  // Refresh token
  app.post('/refresh', async (request: FastifyRequest, reply: FastifyReply) => {
    const { refresh_token } = request.body as { refresh_token: string };

    try {
      const decoded = app.jwt.verify<{ sub: string; type: string }>(refresh_token);
      if (decoded.type !== 'refresh') {
        return reply.status(401).send({ data: null, error: 'טוקן לא תקין', meta: null });
      }

      const accessToken = app.jwt.sign(
        { sub: decoded.sub },
        { expiresIn: '15m' }
      );

      return { data: { access_token: accessToken }, error: null, meta: null };
    } catch {
      return reply.status(401).send({ data: null, error: 'טוקן פג תוקף', meta: null });
    }
  });

  // Create API key
  app.post(
    '/api-keys',
    { preHandler: [authMiddleware] },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { name } = (request.body as { name?: string }) || {};
      const decoded = await request.jwtVerify<{ sub: string }>();

      const rawKey = `mk_${crypto.randomBytes(32).toString('hex')}`;
      const prefix = rawKey.substring(0, 8);
      const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');

      const [key] = await db
        .insert(apiKeys)
        .values({
          userId: decoded.sub,
          name: name || 'API Key',
          keyHash,
          prefix,
        })
        .returning();

      return {
        data: { id: key.id, key: rawKey, prefix, name: key.name },
        error: null,
        meta: { note: 'שמור את המפתח — לא ניתן להציגו שוב' },
      };
    }
  );

  // Delete API key
  app.delete(
    '/api-keys/:id',
    { preHandler: [authMiddleware] },
    async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const { id } = request.params;
      await db.delete(apiKeys).where(eq(apiKeys.id, id));
      return { data: null, error: null, meta: { message: 'מפתח נמחק' } };
    }
  );
}
