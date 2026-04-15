import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

import { QUEUE_NAMES } from '../../common/constant/queues.constants';

@Module({
  imports: [
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        // One shared ioredis client: BullMQ reuses it for all Queue instances and
        // for each Worker’s main connection. Workers still open one extra
        // `duplicate()` each for blocking commands — far fewer TCP clients than
        // passing a plain { host, port, password } (which creates a new socket
        // per Queue / per Worker and quickly hits managed Redis `maxclients`).
        const useTls = config.get<boolean>('app.redis.tls') ?? false;
        const connection = new Redis({
          host: config.get<string>('app.redis.host') ?? '127.0.0.1',
          port: config.get<number>('app.redis.port') ?? 6379,
          password: config.get<string | undefined>('app.redis.password'),
          maxRetriesPerRequest: null,
          ...(useTls ? { tls: {} } : {}),
        });

        return {
          connection,
          defaultJobOptions: {
          attempts: 3,
          backoff: {
            type: 'exponential',
            delay: 3000,
          },
          removeOnComplete: 100,
          removeOnFail: 200,
        },
        };
      },
    }),
    BullModule.registerQueue(
      { name: QUEUE_NAMES.RESUME_PARSING },
      { name: QUEUE_NAMES.JOB_INTAKE_PROCESSING },
      { name: QUEUE_NAMES.JOB_ANALYSIS },
      { name: QUEUE_NAMES.OUTREACH_GENERATION },
      { name: QUEUE_NAMES.COMPANY_ENRICHMENT },
      { name: QUEUE_NAMES.JOB_SCRAPING_RUNS },
      { name: QUEUE_NAMES.JOB_SCRAPING_SOURCE },
    ),
  ],
  exports: [BullModule],
})
export class QueuesModule { }
