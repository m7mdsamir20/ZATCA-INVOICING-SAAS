import { Controller, Get, Module, type DynamicModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { AuthController } from './auth/auth.controller.js';
import { AuthGuard } from './auth/auth.guard.js';
import { AuthService } from './auth/auth.service.js';
import { Public } from './auth/decorators.js';
import { SessionService } from './auth/session.service.js';
import { AuditService } from './common/audit.service.js';
import { DatabaseService } from './common/database.service.js';
import { AllExceptionsFilter } from './common/exception.filter.js';
import { Mailer, SmtpMailer } from './common/mail.service.js';
import { BranchesController } from './company/branches.controller.js';
import { ProfileController } from './company/profile.controller.js';
import { RolesController } from './company/roles.controller.js';
import { UsersController } from './company/users.controller.js';
import { CONFIG, type AppConfig } from './config.js';
import { CompaniesController } from './platform/companies.controller.js';
import { CompaniesService } from './platform/companies.service.js';

@Controller('health')
class HealthController {
  @Public()
  @Get()
  health() {
    return { ok: true };
  }
}

@Module({})
export class AppModule {
  /** `mailer` lets tests capture outgoing mail instead of sending it. */
  static register(config: AppConfig, mailer?: Mailer): DynamicModule {
    return {
      module: AppModule,
      controllers: [
        HealthController,
        AuthController,
        CompaniesController,
        ProfileController,
        BranchesController,
        RolesController,
        UsersController,
      ],
      providers: [
        { provide: CONFIG, useValue: config },
        mailer ? { provide: Mailer, useValue: mailer } : { provide: Mailer, useClass: SmtpMailer },
        DatabaseService,
        AuditService,
        SessionService,
        AuthService,
        CompaniesService,
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
      ],
    };
  }
}
