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
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import { ResponseBuilder } from 'src/common/helpers/response.builder';
import { StartScrapingDto } from './dto/start-scraping.dto';
import { JobScrapingService } from './job-scraping.service';

@Controller('job-scraping')
export class JobScrapingController {
  constructor(private readonly jobScrapingService: JobScrapingService) {}

  /** POST /job-scraping/search — create a new scraping run */
  @Post('search')
  @HttpCode(HttpStatus.ACCEPTED)
  async startSearch(
    @Headers('authorization') authorization: string,
    @Body() body: StartScrapingDto,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const data = await this.jobScrapingService.startSearch(authorization, body);
      new ResponseBuilder<typeof data>()
        .setStatus(HttpStatus.ACCEPTED)
        .setMessage('Job scraping run queued successfully')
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

  /** GET /job-scraping/runs — list all runs for current user */
  @Get('runs')
  @HttpCode(HttpStatus.OK)
  async getRuns(
    @Headers('authorization') authorization: string,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const data = await this.jobScrapingService.getRuns(authorization);
      new ResponseBuilder<typeof data>()
        .setStatus(HttpStatus.OK)
        .setMessage('Scraping runs retrieved')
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

  /** GET /job-scraping/runs/:id — run detail + per-source breakdown */
  @Get('runs/:id')
  @HttpCode(HttpStatus.OK)
  async getRunById(
    @Headers('authorization') authorization: string,
    @Param('id', ParseIntPipe) id: number,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const data = await this.jobScrapingService.getRunById(authorization, id);
      new ResponseBuilder<typeof data>()
        .setStatus(HttpStatus.OK)
        .setMessage('Scraping run retrieved')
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

  /** POST /job-scraping/runs/:id/retry — retry a failed/completed run */
  @Post('runs/:id/retry')
  @HttpCode(HttpStatus.ACCEPTED)
  async retryRun(
    @Headers('authorization') authorization: string,
    @Param('id', ParseIntPipe) id: number,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const data = await this.jobScrapingService.retryRun(authorization, id);
      new ResponseBuilder<typeof data>()
        .setStatus(HttpStatus.ACCEPTED)
        .setMessage('Scraping run re-queued')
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
}
