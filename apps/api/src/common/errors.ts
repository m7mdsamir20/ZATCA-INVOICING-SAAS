import { HttpException, HttpStatus } from '@nestjs/common';
import type { ApiErrorBody } from '@zatca/shared';
import type { ZodError } from 'zod';

/** All API errors carry a stable machine key (`error`) that the web app translates. */
export class ApiError extends HttpException {
  constructor(status: HttpStatus, error: string, fields?: Record<string, string>) {
    const body: ApiErrorBody = fields ? { error, fields } : { error };
    super(body, status);
  }
}

export const notFound = () => new ApiError(HttpStatus.NOT_FOUND, 'not_found');
export const forbidden = (key = 'forbidden') => new ApiError(HttpStatus.FORBIDDEN, key);
export const unauthorized = (key = 'auth.required') => new ApiError(HttpStatus.UNAUTHORIZED, key);
export const conflict = (key: string) => new ApiError(HttpStatus.CONFLICT, key);
export const badRequest = (key: string, fields?: Record<string, string>) =>
  new ApiError(HttpStatus.BAD_REQUEST, key, fields);

export function validationError(error: ZodError): ApiError {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const path = issue.path.join('.') || '_';
    fields[path] ??= issue.message.includes('.') ? issue.message : `invalid`;
  }
  return badRequest('validation', fields);
}
