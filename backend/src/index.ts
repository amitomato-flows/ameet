import Fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import path from 'path';
import { config } from './utils/config.js';
import { logger } from './utils/logger.js';
import { initDatabase } from './db/index.js';
import { errorHandler } from './middleware/error-handler.js';
import { meetingsRoutes } from './routes/meetings.js';
import { actionItemsRoutes } from './routes/action-items.js';
import { searchRoutes } from './routes/search.js';
import { webhooksRoutes } from './routes/webhooks.js';
import { integrationsRoutes } from './routes/integrations.js';
import { authRoutes } from './routes/auth.js';

const app = Fastify({
  logger: false,
  bodyLimit: 1024 * 1024 * 500, // 500MB for audio uploads
});

async function start(): Promise<void> {
  // Plugins
  await app.register(cors, {
    origin: config.nodeEnv === 'production' ? config.frontendUrl : true,
    credentials: true,
  });

  await app.register(jwt, {
    secret: config.jwt.secret,
    sign: { expiresIn: config.jwt.expiresIn },
  });

  await app.register(multipart, {
    limits: {
      fileSize: 500 * 1024 * 1024, // 500MB
    },
  });

  await app.register(rateLimit, {
    max: 100,
    timeWindow: '1 minute',
  });

  // Serve audio files
  await app.register(fastifyStatic, {
    root: path.resolve(config.storage.path),
    prefix: '/api/v1/audio/',
    decorateReply: false,
  });

  // Error handler
  app.setErrorHandler(errorHandler);

  // Routes
  await app.register(authRoutes, { prefix: '/api/v1/auth' });
  await app.register(meetingsRoutes, { prefix: '/api/v1/meetings' });
  await app.register(actionItemsRoutes, { prefix: '/api/v1/action-items' });
  await app.register(searchRoutes, { prefix: '/api/v1/search' });
  await app.register(webhooksRoutes, { prefix: '/api/v1/webhooks' });
  await app.register(integrationsRoutes, { prefix: '/api/v1/integrations' });

  // Health check
  app.get('/api/health', async () => ({ status: 'ok', timestamp: new Date().toISOString() }));

  // Initialize database
  await initDatabase();

  // Start
  await app.listen({ port: config.port, host: '0.0.0.0' });
  logger.info(`Server running on port ${config.port}`);
}

start().catch((err) => {
  logger.error('Failed to start server', { error: err });
  process.exit(1);
});

export { app };
