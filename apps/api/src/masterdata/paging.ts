import { Prisma } from '@zatca/db';
import { badRequest, conflict } from '../common/errors.js';

/** skip/take for a 1-based page. */
export const paging = (page: number, pageSize: number) => ({ skip: (page - 1) * pageSize, take: pageSize });

/** A referenced record (customer, project) that is not in this company: a field error, like a missing one. */
export const missingRef = (field: string, key: string) => badRequest('validation', { [field]: key });

/** Runs a write and turns a unique-constraint violation into 409 `key`. */
export async function uniqueOr<T>(key: string, write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw conflict(key);
    throw err;
  }
}
