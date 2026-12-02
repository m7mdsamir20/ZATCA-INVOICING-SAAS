import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { Prisma } from '@zatca/db';
import type { FastifyReply } from 'fastify';

/**
 * Last line of defence: known errors become stable keys; anything unexpected is logged server-side
 * and returned as a bare 500 — no stack traces, SQL or internals ever reach the client.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost): void {
    const reply = host.switchToHttp().getResponse<FastifyReply>();

    if (exception instanceof HttpException) {
      const body = exception.getResponse();
      const status = exception.getStatus();
      void reply
        .status(status)
        .send(typeof body === 'object' && body !== null && 'error' in body ? body : { error: httpKey(status) });
      return;
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        void reply.status(409).send({ error: 'conflict.duplicate' });
        return;
      }
      if (exception.code === 'P2025') {
        void reply.status(404).send({ error: 'not_found' });
        return;
      }
    }

    // Fastify-level errors (e.g. rate limit, payload too large) carry a statusCode.
    const statusCode = (exception as { statusCode?: unknown }).statusCode;
    if (typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500) {
      void reply.status(statusCode).send({ error: httpKey(statusCode) });
      return;
    }

    this.logger.error(exception instanceof Error ? exception.stack ?? exception.message : String(exception));
    void reply.status(500).send({ error: 'internal' });
  }
}

function httpKey(status: number): string {
  if (status === 404) return 'not_found';
  if (status === 429) return 'rate_limited';
  if (status === 413) return 'payload_too_large';
  if (status === 401) return 'auth.required';
  if (status === 403) return 'forbidden';
  return 'bad_request';
}
