import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppService } from './app.service';
import { probeMailConnection } from './common/helpers/nodemailer.helper';

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    private readonly configService: ConfigService,
  ) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('mail/health')
  async getMailHealth() {
    const host = this.configService.get<string>('app.mail.host') || '';
    const port = this.configService.get<number>('app.mail.port') || 0;
    const secure = this.configService.get<boolean>('app.mail.secure') || false;
    const user = this.configService.get<string>('app.mail.user') || '';
    const pass = this.configService.get<string>('app.mail.pass') || '';
    const from = this.configService.get<string>('app.mail.from') || '';

    const result = await probeMailConnection({
      host,
      port,
      secure,
      user,
      pass,
      from,
    });

    return {
      ok: result.ok,
      config: {
        host,
        port,
        secure,
        from,
        user: user ? `${user.slice(0, 3)}***${user.slice(-10)}` : '',
      },
      probe: result,
      likelyCause: result.ok
        ? null
        : result.code === 'ETIMEDOUT'
          ? 'Server cannot reach the SMTP host/port. Check firewall, cloud security rules, Docker egress, or hosting-provider SMTP blocks.'
          : result.code === 'EAUTH'
            ? 'SMTP authentication failed. Verify MAIL_USER, Gmail App Password, and account security settings.'
            : result.code === 'ESOCKET'
              ? 'SMTP socket/TLS negotiation failed. Check MAIL_PORT and MAIL_SECURE pairing.'
              : 'SMTP probe failed. Inspect code/message/command for the exact transport stage.',
    };
  }
}
