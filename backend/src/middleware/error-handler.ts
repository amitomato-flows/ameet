import { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { logger } from '../utils/logger.js';

export function errorHandler(
  error: FastifyError,
  request: FastifyRequest,
  reply: FastifyReply
): void {
  logger.error('Request error', {
    method: request.method,
    url: request.url,
    statusCode: error.statusCode,
    message: error.message,
    stack: error.stack,
  });

  const statusCode = error.statusCode || 500;
  const message =
    statusCode === 500
      ? 'שגיאה פנימית בשרת'
      : error.message;

  reply.status(statusCode).send({
    data: null,
    error: message,
    meta: null,
  });
}
