import type { z } from 'zod';
import { idSchema } from '@zatca/shared';
import { notFound, validationError } from './errors.js';

/** Parses untrusted input with a Zod schema; throws a 400 with per-field keys on failure. */
export function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) throw validationError(result.error);
  return result.data;
}

/** Malformed ids are answered exactly like missing records (404), never with a hint. */
export function parseId(value: unknown): string {
  const result = idSchema.safeParse(value);
  if (!result.success) throw notFound();
  return result.data;
}
