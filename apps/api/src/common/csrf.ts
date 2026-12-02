import type { FastifyInstance } from 'fastify';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence in depth (on top of SameSite=Lax cookies):
 *  1. state-changing requests must come from our own web origin (Origin header, or Referer fallback)
 *  2. bodies must be JSON — a cross-site HTML form cannot send application/json without a preflight
 */
export function registerCsrfProtection(app: FastifyInstance, appOrigin: string): void {
  const allowed = new URL(appOrigin).origin;

  app.addHook('onRequest', async (request, reply) => {
    if (SAFE_METHODS.has(request.method)) return;

    const origin = request.headers.origin ?? refererOrigin(request.headers.referer);
    if (origin !== allowed) {
      return reply.status(403).send({ error: 'csrf.origin' });
    }

    const hasBody = Number(request.headers['content-length'] ?? 0) > 0;
    const type = request.headers['content-type'] ?? '';
    if (hasBody && !type.startsWith('application/json')) {
      return reply.status(415).send({ error: 'unsupported_media_type' });
    }
  });
}

function refererOrigin(referer: string | undefined): string | undefined {
  if (!referer) return undefined;
  try {
    return new URL(referer).origin;
  } catch {
    return undefined;
  }
}
