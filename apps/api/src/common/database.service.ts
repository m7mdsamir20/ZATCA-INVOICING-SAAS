import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { createPrismaClient, forTenant, type RawPrismaClient, type TenantDb } from '@zatca/db';
import { CONFIG, type AppConfig } from '../config.js';

/**
 * Single database entry point.
 *  - `tenant(id)`  → tenant-scoped client. Business code uses ONLY this.
 *  - `platform`    → raw client, for authentication, platform administration and audit only.
 */
@Injectable()
export class DatabaseService implements OnModuleDestroy {
  readonly platform: RawPrismaClient;

  constructor(@Inject(CONFIG) config: AppConfig) {
    this.platform = createPrismaClient(config.DATABASE_URL, { log: !config.isProduction });
  }

  tenant(tenantId: string): TenantDb {
    return forTenant(this.platform, tenantId);
  }

  async onModuleDestroy(): Promise<void> {
    await this.platform.$disconnect();
  }
}
