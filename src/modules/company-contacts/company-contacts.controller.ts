import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import { ResponseBuilder } from 'src/common/helpers/response.builder';
import { CompanyContactsService } from './company-contacts.service';
import { CaptureCompanyContactsDto } from './dto/capture-company-contacts.dto';
import { SelectCompanyContactDto } from './dto/select-company-contact.dto';

@Controller('company-contacts')
export class CompanyContactsController {
  constructor(private readonly companyContactsService: CompanyContactsService) {}

  @Post('capture')
  @HttpCode(HttpStatus.OK)
  async capture(
    @Headers('authorization') authorization: string,
    @Body() body: CaptureCompanyContactsDto,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const data = await this.companyContactsService.capture(authorization, body);
      new ResponseBuilder<typeof data>()
        .setStatus(HttpStatus.OK)
        .setMessage(
          `Saved ${data.contacts.length} contact(s) for ${data.company.name}${data.queued ? ' (processing queued)' : ''}`,
        )
        .setData(data)
        .build(res);
    } catch (error) {
      if (error instanceof HttpException) {
        res.status(error.getStatus()).json(error.getResponse());
      } else {
        new ResponseBuilder<null>().setError(error).build(res);
      }
    }
  }

  @Get('company/:companyId')
  @HttpCode(HttpStatus.OK)
  async listByCompanyParam(
    @Headers('authorization') authorization: string,
    @Param('companyId', ParseIntPipe) companyId: number,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const data = await this.companyContactsService.listForCompany(
        authorization,
        companyId,
      );
      new ResponseBuilder<typeof data>()
        .setStatus(HttpStatus.OK)
        .setMessage('Company contacts retrieved')
        .setData(data)
        .build(res);
    } catch (error) {
      if (error instanceof HttpException) {
        res.status(error.getStatus()).json(error.getResponse());
      } else {
        new ResponseBuilder<null>().setError(error).build(res);
      }
    }
  }

  @Get()
  @HttpCode(HttpStatus.OK)
  async list(
    @Res() res: Response,
    @Headers('authorization') authorization: string,
    @Query('job_id') jobIdStr?: string,
    @Query('company_id') companyIdStr?: string,
    @Query('limit') limitStr?: string,
  ): Promise<void> {
    try {
      const jobId = jobIdStr ? Number.parseInt(jobIdStr, 10) : NaN;
      const companyId = companyIdStr ? Number.parseInt(companyIdStr, 10) : NaN;
      const limit = limitStr ? Number.parseInt(limitStr, 10) : 100;

      let data: Awaited<ReturnType<CompanyContactsService['listAll']>>;
      let message: string;

      if (Number.isFinite(jobId) && jobId > 0) {
        data = await this.companyContactsService.listForJob(authorization, jobId);
        message = 'Contacts for job retrieved';
      } else if (Number.isFinite(companyId) && companyId > 0) {
        data = await this.companyContactsService.listForCompany(authorization, companyId);
        message = 'Contacts for company retrieved';
      } else {
        data = await this.companyContactsService.listAll(authorization, limit);
        message = 'Company contacts retrieved';
      }

      new ResponseBuilder<typeof data>()
        .setStatus(HttpStatus.OK)
        .setMessage(message)
        .setData(data)
        .build(res);
    } catch (error) {
      if (error instanceof HttpException) {
        res.status(error.getStatus()).json(error.getResponse());
      } else {
        new ResponseBuilder<null>().setError(error).build(res);
      }
    }
  }

  @Post(':id/select')
  @HttpCode(HttpStatus.OK)
  async select(
    @Headers('authorization') authorization: string,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: SelectCompanyContactDto,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const data = await this.companyContactsService.setSelected(
        authorization,
        id,
        body.selected,
      );
      new ResponseBuilder<typeof data>()
        .setStatus(HttpStatus.OK)
        .setMessage(
          data.selected_for_outreach
            ? 'Contact marked for outreach'
            : 'Contact unmarked for outreach',
        )
        .setData(data)
        .build(res);
    } catch (error) {
      if (error instanceof HttpException) {
        res.status(error.getStatus()).json(error.getResponse());
      } else {
        new ResponseBuilder<null>().setError(error).build(res);
      }
    }
  }

  @Post(':id/enrich')
  @HttpCode(HttpStatus.NOT_IMPLEMENTED)
  async enrich(
    @Headers('authorization') _authorization: string,
    @Param('id', ParseIntPipe) _id: number,
    @Res() res: Response,
  ): Promise<void> {
    res.status(HttpStatus.NOT_IMPLEMENTED).json({
      statusCode: HttpStatus.NOT_IMPLEMENTED,
      message: 'Contact enrichment is not implemented in V1',
    });
  }

  @Post(':id/verify-email')
  @HttpCode(HttpStatus.NOT_IMPLEMENTED)
  async verifyEmail(
    @Headers('authorization') _authorization: string,
    @Param('id', ParseIntPipe) _id: number,
    @Res() res: Response,
  ): Promise<void> {
    res.status(HttpStatus.NOT_IMPLEMENTED).json({
      statusCode: HttpStatus.NOT_IMPLEMENTED,
      message: 'Email verification is not implemented in V1',
    });
  }
}
