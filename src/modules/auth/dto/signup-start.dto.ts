import { IsEmail, IsString, Length } from 'class-validator';

/** Simplified signup: send OTP to this email; completes at `POST /auth/signup/verify-otp`. */
export class SignupStartDto {
  @IsEmail()
  email: string;

  @IsString()
  @Length(6, 255)
  password: string;
}
