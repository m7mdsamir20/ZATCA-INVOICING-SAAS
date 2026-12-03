import { Controller, Get, Module, type DynamicModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { AuthController } from './auth/auth.controller.js';
import { AuthGuard } from './auth/auth.guard.js';
import { AuthService } from './auth/auth.service.js';
import { MfaService } from './auth/mfa.service.js';
import { ThrottleService } from './auth/throttle.service.js';
import { Public } from './auth/decorators.js';
import { SessionService } from './auth/session.service.js';
import { AuditService } from './common/audit.service.js';
import { DatabaseService } from './common/database.service.js';
import { SecretBox } from './common/secret-box.js';
import { AllExceptionsFilter } from './common/exception.filter.js';
import { BankAccountController } from './company/bank-account.controller.js';
import { LogoController } from './company/logo.controller.js';
import { ProfileController } from './company/profile.controller.js';
import { RolesController } from './company/roles.controller.js';
import { TaxRatesController } from './company/tax-rates.controller.js';
import { UsersController } from './company/users.controller.js';
import { CONFIG, type AppConfig } from './config.js';
import { CompaniesController } from './platform/companies.controller.js';
import { CustomersController } from './masterdata/customers.controller.js';
import { ProjectsController } from './masterdata/projects.controller.js';
import { PurchaseOrdersController } from './masterdata/purchase-orders.controller.js';
import { CompaniesService } from './platform/companies.service.js';
import { DocumentsController, InvoicesController, NotesController } from './documents/documents.controller.js';
import { DocumentsService } from './documents/documents.service.js';
import { IssueService } from './documents/issue.service.js';
import { PdfRenderer } from './documents/print/pdf.renderer.js';
import { PrintService } from './documents/print/print.service.js';
import { SubmissionService } from './documents/submission.service.js';
import { OnboardingService } from './zatca/onboarding.service.js';
import { ZatcaController } from './zatca/zatca.controller.js';
import { CustomerStatementController, ReceiptsController } from './receipts/receipts.controller.js';
import { HomeController } from './reports/home.controller.js';
import { PlatformTicketsController, SupportController } from './support/support.controller.js';
import { SupportService } from './support/support.service.js';
import { ReportsController } from './reports/reports.controller.js';
import { ReceiptsService } from './receipts/receipts.service.js';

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
  static register(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [
        HealthController,
        AuthController,
        CompaniesController,
        ProfileController,
        BankAccountController,
        LogoController,
        TaxRatesController,
        RolesController,
        UsersController,
        ZatcaController,
        CustomersController,
        ProjectsController,
        PurchaseOrdersController,
        InvoicesController,
        NotesController,
        DocumentsController,
        ReceiptsController,
        CustomerStatementController,
        ReportsController,
        HomeController,
        SupportController,
        PlatformTicketsController,
      ],
      providers: [
        { provide: CONFIG, useValue: config },
        DatabaseService,
        AuditService,
        SessionService,
        AuthService,
        MfaService,
        ThrottleService,
        SecretBox,
        CompaniesService,
        OnboardingService,
        DocumentsService,
        IssueService,
        SubmissionService,
        PrintService,
        PdfRenderer,
        ReceiptsService,
        SupportService,
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
      ],
    };
  }
}
