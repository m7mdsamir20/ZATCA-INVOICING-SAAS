import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { zatcaOnboardSchema } from '@zatca/shared';
import type { TenantAuth } from '../auth/auth.types.js';
import { RequirePermissions, Tenant } from '../auth/decorators.js';
import { parse } from '../common/validate.js';
import { OnboardingService } from './onboarding.service.js';

/** "الربط مع هيئة الزكاة" in the company settings (docs/UI_PLAN.md). */
@Controller('company/zatca')
@RequirePermissions('settings.manage')
export class ZatcaController {
  constructor(private readonly onboarding: OnboardingService) {}

  @Get()
  status(@Tenant() auth: TenantAuth) {
    return this.onboarding.status(auth);
  }

  /** Starts (or resumes) the link; answers at once, the steps continue in the background. */
  @Post('onboard')
  @HttpCode(202)
  onboard(@Body() body: unknown, @Tenant() auth: TenantAuth) {
    return this.onboarding.start(auth, parse(zatcaOnboardSchema, body));
  }
}
