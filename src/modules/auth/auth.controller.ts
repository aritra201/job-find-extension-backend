import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  HttpStatus,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { ResponseBuilder } from 'src/common/helpers/response.builder';
import { LogoutDto } from './dto/logout.dto';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { SignupStartDto } from './dto/signup-start.dto';
import { SignupVerifyOtpDto } from './dto/signup-verify-otp.dto';
import { GoogleAuthDto } from './dto/google-auth.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { ResendVerificationDto } from './dto/resend-verification.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { AuthService } from './auth.service';
import { UpdateUserDto } from './dto/update-user.dto';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) { }

  /** Step 1 — email + password; sends 6-digit OTP. */
  @Post('signup/start')
  @HttpCode(HttpStatus.OK)
  async signupStart(
    @Body() dto: SignupStartDto,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const result = await this.authService.signupStart(dto);
      new ResponseBuilder<typeof result>()
        .setStatus(HttpStatus.OK)
        .setMessage(result.message || 'Verification code sent')
        .setData(result)
        .build(res);
    } catch (error) {
      if (error instanceof HttpException) {
        const response = error.getResponse();
        res.status(error.getStatus()).json(response);
      } else {
        new ResponseBuilder<any>().setError(error).build(res);
      }
    }
  }

  /** Step 2 — verify OTP; creates user and returns tokens. */
  @Post('signup/verify-otp')
  @HttpCode(HttpStatus.CREATED)
  async signupVerifyOtp(
    @Body() dto: SignupVerifyOtpDto,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const result = await this.authService.signupVerifyOtp(dto);
      new ResponseBuilder<typeof result>()
        .setStatus(HttpStatus.CREATED)
        .setMessage(result.message || 'Account created')
        .setData(result)
        .build(res);
    } catch (error) {
      if (error instanceof HttpException) {
        const response = error.getResponse();
        res.status(error.getStatus()).json(response);
      } else {
        new ResponseBuilder<any>().setError(error).build(res);
      }
    }
  }

  @Post('google')
  @HttpCode(HttpStatus.OK)
  async googleAuth(
    @Body() dto: GoogleAuthDto,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const result = await this.authService.googleAuth(dto);
      new ResponseBuilder<typeof result>()
        .setStatus(HttpStatus.OK)
        .setMessage(result.message || 'OK')
        .setData(result)
        .build(res);
    } catch (error) {
      if (error instanceof HttpException) {
        const response = error.getResponse();
        res.status(error.getStatus()).json(response);
      } else {
        new ResponseBuilder<any>().setError(error).build(res);
      }
    }
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const result = await this.authService.login(dto);
      new ResponseBuilder<typeof result>()
        .setStatus(HttpStatus.OK)
        .setMessage('Login successful')
        .setData(result)
        .build(res);
    } catch (error) {
      if (error instanceof HttpException) {
        const response = error.getResponse();
        res.status(error.getStatus()).json(response);
      } else {
        new ResponseBuilder<any>().setError(error).build(res);
      }
    }
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Body() dto: RefreshTokenDto,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const result = await this.authService.refresh(dto);
      new ResponseBuilder<typeof result>()
        .setStatus(HttpStatus.OK)
        .setMessage('Token refreshed')
        .setData(result)
        .build(res);
    } catch (error) {
      if (error instanceof HttpException) {
        const response = error.getResponse();
        res.status(error.getStatus()).json(response);
      } else {
        new ResponseBuilder<any>().setError(error).build(res);
      }
    }
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Body() dto: LogoutDto,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const result = await this.authService.logout(dto);
      new ResponseBuilder<typeof result>()
        .setStatus(HttpStatus.OK)
        .setMessage('Logout successful')
        .setData(result)
        .build(res);
    } catch (error) {
      if (error instanceof HttpException) {
        const response = error.getResponse();
        res.status(error.getStatus()).json(response);
      } else {
        new ResponseBuilder<any>().setError(error).build(res);
      }
    }
  }

  @Get('me')
  @HttpCode(HttpStatus.OK)
  async me(
    @Headers('authorization') authorization: string,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const user = await this.authService.me(authorization);
      new ResponseBuilder<typeof user>()
        .setStatus(HttpStatus.OK)
        .setMessage('Current user retrieved successfully')
        .setData(user)
        .build(res);
    } catch (error) {
      if (error instanceof HttpException) {
        const response = error.getResponse();
        res.status(error.getStatus()).json(response);
      } else {
        new ResponseBuilder<any>().setError(error).build(res);
      }
    }
  }

  @Post('verify')
  @HttpCode(HttpStatus.OK)
  async verify(
    @Query('token') token: string,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const result = await this.authService.verifyEmail(token);
      new ResponseBuilder<typeof result>()
        .setStatus(HttpStatus.OK)
        .setMessage('Verification processed')
        .setData(result)
        .build(res);
    } catch (error) {
      if (error instanceof HttpException) {
        const response = error.getResponse();
        res.status(error.getStatus()).json(response);
      } else {
        new ResponseBuilder<any>().setError(error).build(res);
      }
    }
  }

  @Post('resend-verification')
  @HttpCode(HttpStatus.OK)
  async resendVerification(
    @Body() dto: ResendVerificationDto,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const result = await this.authService.resendVerification(dto);
      new ResponseBuilder<typeof result>()
        .setStatus(HttpStatus.OK)
        .setMessage('Verification email request processed')
        .setData(result)
        .build(res);
    } catch (error) {
      if (error instanceof HttpException) {
        const response = error.getResponse();
        res.status(error.getStatus()).json(response);
      } else {
        new ResponseBuilder<any>().setError(error).build(res);
      }
    }
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  async forgotPassword(
    @Body() dto: ForgotPasswordDto,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const result = await this.authService.forgotPassword(dto);
      new ResponseBuilder<typeof result>()
        .setStatus(HttpStatus.OK)
        .setMessage('Password reset request processed')
        .setData(result)
        .build(res);
    } catch (error) {
      if (error instanceof HttpException) {
        const response = error.getResponse();
        res.status(error.getStatus()).json(response);
      } else {
        new ResponseBuilder<any>().setError(error).build(res);
      }
    }
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  async resetPassword(
    @Body() dto: ResetPasswordDto,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const result = await this.authService.resetPassword(dto);
      new ResponseBuilder<typeof result>()
        .setStatus(HttpStatus.OK)
        .setMessage('Password reset successfully')
        .setData(result)
        .build(res);
    } catch (error) {
      if (error instanceof HttpException) {
        const response = error.getResponse();
        res.status(error.getStatus()).json(response);
      } else {
        new ResponseBuilder<any>().setError(error).build(res);
      }
    }
  }

  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  async changePassword(
    @Headers('authorization') authorization: string,
    @Body() dto: ChangePasswordDto,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const result = await this.authService.changePassword(authorization, dto);
      new ResponseBuilder<typeof result>()
        .setStatus(HttpStatus.OK)
        .setMessage('Password changed successfully')
        .setData(result)
        .build(res);
    } catch (error) {
      if (error instanceof HttpException) {
        const response = error.getResponse();
        res.status(error.getStatus()).json(response);
      } else {
        new ResponseBuilder<any>().setError(error).build(res);
      }
    }
  }

  @Patch('profile')
  @HttpCode(HttpStatus.OK)
  async updateProfile(
    @Headers('authorization') authorization: string,
    @Body() dto: UpdateUserDto,
    @Res() res: Response,
  ): Promise<void> {
    try {
      const result = await this.authService.updateProfile(authorization, dto);
      new ResponseBuilder<typeof result>()
        .setStatus(HttpStatus.OK)
        .setMessage('Profile updated successfully')
        .setData(result)
        .build(res);
    } catch (error) {
      if (error instanceof HttpException) {
        const response = error.getResponse();
        res.status(error.getStatus()).json(response);
      } else {
        new ResponseBuilder<any>().setError(error).build(res);
      }
    }
  }
}

