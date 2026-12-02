import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import { createCompanySchema, setUserPasswordSchema, updateSubscriptionSchema } from '@zatca/shared';
import type { AuthContext } from '../auth/auth.types.js';
import { Auth, PlatformOnly } from '../auth/decorators.js';
import { parse, parseId } from '../common/validate.js';
import { CompaniesService } from './companies.service.js';

@PlatformOnly()
@Controller('platform/companies')
export class CompaniesController {
  constructor(private readonly companies: CompaniesService) {}

  @Get()
  list() {
    return this.companies.list();
  }

  @Post()
  create(@Body() body: unknown, @Auth() auth: AuthContext) {
    return this.companies.create(parse(createCompanySchema, body), auth);
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.companies.get(parseId(id));
  }

  @Patch(':id/subscription')
  @HttpCode(204)
  updateSubscription(@Param('id') id: string, @Body() body: unknown, @Auth() auth: AuthContext) {
    return this.companies.updateSubscription(parseId(id), parse(updateSubscriptionSchema, body), auth);
  }

  @Put(':id/managers/:userId/password')
  @HttpCode(204)
  setManagerPassword(@Param('id') id: string, @Param('userId') userId: string, @Body() body: unknown, @Auth() auth: AuthContext) {
    const input = parse(setUserPasswordSchema, body);
    return this.companies.setManagerPassword(parseId(id), parseId(userId), input.password, auth);
  }
}
