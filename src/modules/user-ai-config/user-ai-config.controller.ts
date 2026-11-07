import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import { ResponseBuilder } from 'src/common/helpers/response.builder';
import { AuthService } from 'src/modules/auth/auth.service';
import { CreateUserAiConfigDto } from './dto/create-user-ai-config.dto';
import { UpdateUserAiConfigDto } from './dto/update-user-ai-config.dto';
import { UpsertUserAiConfigDto } from './dto/upsert-user-ai-config.dto';
import { UserAiCredentialsService } from './user-ai-credentials.service';

@Controller('users/me/ai-config')
export class UserAiConfigController {
  constructor(
    private readonly authService: AuthService,
    private readonly userAiCredentials: UserAiCredentialsService,
  ) {}

  private async requireUserId(authorization?: string): Promise<number> {
    const me = await this.authService.me(authorization);
    return me.id as number;
  }

  @Get()
  @HttpCode(HttpStatus.OK)
  async listMine(
    @Headers('authorization') authorization: string,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const userId = await this.requireUserId(authorization);
      const data = await this.userAiCredentials.listForUser(userId);
      new ResponseBuilder<typeof data>()
        .setStatus(HttpStatus.OK)
        .setMessage('AI configs retrieved')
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

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createMine(
    @Headers('authorization') authorization: string,
    @Body() dto: CreateUserAiConfigDto,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const userId = await this.requireUserId(authorization);
      const data = await this.userAiCredentials.createForUser(userId, {
        ...dto,
        set_active: dto.set_active !== false,
      });
      new ResponseBuilder<typeof data>()
        .setStatus(HttpStatus.CREATED)
        .setMessage('API key added and set active')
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

  /** Legacy: creates a new active key (same as POST). */
  @Put()
  @HttpCode(HttpStatus.OK)
  async legacyUpsert(
    @Headers('authorization') authorization: string,
    @Body() dto: UpsertUserAiConfigDto,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const userId = await this.requireUserId(authorization);
      const data = await this.userAiCredentials.upsertForUser(userId, dto);
      new ResponseBuilder<typeof data>()
        .setStatus(HttpStatus.OK)
        .setMessage('AI config saved')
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

  @Patch(':id/deactivate')
  @HttpCode(HttpStatus.OK)
  async deactivate(
    @Headers('authorization') authorization: string,
    @Param('id', ParseIntPipe) id: number,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const userId = await this.requireUserId(authorization);
      const data = await this.userAiCredentials.deactivateForUser(userId, id);
      new ResponseBuilder<typeof data>()
        .setStatus(HttpStatus.OK)
        .setMessage('API key deactivated')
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

  @Patch(':id/activate')
  @HttpCode(HttpStatus.OK)
  async activate(
    @Headers('authorization') authorization: string,
    @Param('id', ParseIntPipe) id: number,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const userId = await this.requireUserId(authorization);
      const data = await this.userAiCredentials.activateForUser(userId, id);
      new ResponseBuilder<typeof data>()
        .setStatus(HttpStatus.OK)
        .setMessage('Active API key updated')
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

  @Get(':id/reveal')
  @HttpCode(HttpStatus.OK)
  async reveal(
    @Headers('authorization') authorization: string,
    @Param('id', ParseIntPipe) id: number,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const userId = await this.requireUserId(authorization);
      const data = await this.userAiCredentials.revealKeyForUser(userId, id);
      new ResponseBuilder<typeof data>()
        .setStatus(HttpStatus.OK)
        .setMessage('API key retrieved')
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

  @Put(':id')
  @HttpCode(HttpStatus.OK)
  async update(
    @Headers('authorization') authorization: string,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateUserAiConfigDto,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const userId = await this.requireUserId(authorization);
      const data = await this.userAiCredentials.updateForUser(userId, id, dto);
      new ResponseBuilder<typeof data>()
        .setStatus(HttpStatus.OK)
        .setMessage('API key updated')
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

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  async remove(
    @Headers('authorization') authorization: string,
    @Param('id', ParseIntPipe) id: number,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const userId = await this.requireUserId(authorization);
      const data = await this.userAiCredentials.deleteForUser(userId, id);
      new ResponseBuilder<typeof data>()
        .setStatus(HttpStatus.OK)
        .setMessage('API key removed')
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
