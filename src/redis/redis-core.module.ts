import { Global, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

export const HIREREACH_REDIS = 'HIREREACH_REDIS';

@Global()
@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: HIREREACH_REDIS,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const useTls = config.get<boolean>('app.redis.tls') ?? false;
        return new Redis({
          host: config.get<string>('app.redis.host') ?? '127.0.0.1',
          port: config.get<number>('app.redis.port') ?? 6379,
          password: config.get<string | undefined>('app.redis.password'),
          maxRetriesPerRequest: null,
          ...(useTls ? { tls: {} } : {}),
        });
      },
    },
  ],
  exports: [HIREREACH_REDIS],
})
export class RedisCoreModule {}
