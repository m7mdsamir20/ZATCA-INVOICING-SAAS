import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { zatcaOnboardSchema } from '@zatca/shared';
import type { TenantAuth } from '../auth/auth.types.js';
import { RequirePermissions, Tenant } from '../auth/decorators.js';
import { parse, parseId } from '../common/validate.js';
import { OnboardingService } from './onboarding.service.js';

/** "ربط مع هيئة الزكاة" on the branch page (docs/UI_PLAN.md). */
@Controller('company/branches/:id/zatca')
@RequirePermissions('settings.manage')
export class ZatcaController {
  constructor(private readonly onboarding: OnboardingService) {}

  @Get()
  status(@Param('id') id: string, @Tenant() auth: TenantAuth) {
    return this.onboarding.status(auth, parseId(id));
  }

  /** Starts (or resumes) the link; answers at once, the steps continue in the background. */
  @Post('onboard')
  @HttpCode(202)
  onboard(@Param('id') id: string, @Body() body: unknown, @Tenant() auth: TenantAuth) {
    return this.onboarding.start(auth, parseId(id), parse(zatcaOnboardSchema, body));
  }
}
