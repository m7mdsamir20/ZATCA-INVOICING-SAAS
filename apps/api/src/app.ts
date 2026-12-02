import 'reflect-metadata';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';
import { registerCsrfProtection } from './common/csrf.js';
import type { AppConfig } from './config.js';

/** Builds the API. Shared by main.ts and the test suite so tests exercise the real stack. */
export async function createApp(config: AppConfig): Promise<NestFastifyApplication> {
  const adapter = new FastifyAdapter({
    // The API listens on 127.0.0.1 only. Its callers on that address (the web server's /api proxy and
    // its server-side page requests, and in production the reverse proxy) pass the browser's IP in
    // X-Forwarded-For; it is trusted from loopback callers only. Without it, every user would share
    // the web server's address in the rate limits (SECURITY.md M2).
    trustProxy: 'loopback',
    bodyLimit: 1024 * 1024,
    logger:
      config.NODE_ENV === 'test'
        ? false
        : {
            level: config.isProduction ? 'info' : 'debug',
            // Never log credentials, cookies or tokens.
            redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
          },
  });

  const app = await NestFactory.create<NestFastifyApplication>(AppModule.register(config), adapter, {
    logger: config.NODE_ENV === 'test' ? false : ['error', 'warn', 'log'],
  });

  const fastify = app.getHttpAdapter().getInstance();
  await app.register(helmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
  });
  await app.register(cookie);
  await app.register(rateLimit, { global: true, max: 300, timeWindow: '1 minute' });
  fastify.addHook('onRequest', credentialLimiter());
  registerCsrfProtection(fastify, config.APP_ORIGIN);

  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
  await app.init();
  return app;
}

function isCredentialRoute(url: string): boolean {
  return url.startsWith('/api/auth/login') || url.startsWith('/api/auth/change-password');
}

/**
 * 10 attempts per minute per IP on login / change-password, on top of the per-account lockout.
 * Kept in memory: fine for one API instance; move to Redis when the API is scaled out.
 */
function credentialLimiter() {
  const WINDOW_MS = 60_000;
  const MAX = 10;
  const hits = new Map<string, { count: number; resetAt: number }>();
  return async (request: import('fastify').FastifyRequest, reply: import('fastify').FastifyReply) => {
    if (request.method !== 'POST' || !isCredentialRoute(request.url)) return;
    const now = Date.now();
    const entry = hits.get(request.ip);
    if (!entry || entry.resetAt <= now) {
      hits.set(request.ip, { count: 1, resetAt: now + WINDOW_MS });
      if (hits.size > 10_000) for (const [ip, e] of hits) if (e.resetAt <= now) hits.delete(ip);
      return;
    }
    entry.count += 1;
    if (entry.count > MAX) {
      return reply.status(429).send({ error: 'rate_limited' });
    }
  };
}
