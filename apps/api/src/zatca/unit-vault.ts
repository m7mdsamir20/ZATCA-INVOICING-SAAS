import { randomBytes } from 'node:crypto';
import { openWith, sealWith, type SecretBox } from '../common/secret-box.js';

type Field = 'privateKey' | 'complianceToken' | 'complianceSecret' | 'productionToken' | 'productionSecret';

/**
 * Envelope encryption for one EGS unit (CLAUDE.md §6): a random data key (DEK) per unit, sealed
 * with the master key (DATA_ENCRYPTION_KEY) and bound to the unit; each secret is sealed with the
 * DEK and bound to its field name. A value copied to another unit or field fails to open.
 */
export class UnitVault {
  private constructor(
    private readonly dek: Buffer,
    /** The sealed DEK, stored in EgsUnit.dekEnc. */
    readonly dekEnc: string,
  ) {}

  /** Binds the DEK to the unit's identity (tenant, branch, environment). */
  static context(unit: { tenantId: string; branchId: string; env: string }): string {
    return `egs:${unit.tenantId}:${unit.branchId}:${unit.env}`;
  }

  static create(box: SecretBox, context: string): UnitVault {
    const dek = randomBytes(32);
    return new UnitVault(dek, box.seal(dek.toString('base64'), context));
  }

  static open(box: SecretBox, context: string, dekEnc: string): UnitVault {
    return new UnitVault(Buffer.from(box.open(dekEnc, context), 'base64'), dekEnc);
  }

  seal(field: Field, value: string): string {
    return sealWith(this.dek, value, field);
  }

  open(field: Field, sealed: string): string {
    return openWith(this.dek, sealed, field);
  }
}
