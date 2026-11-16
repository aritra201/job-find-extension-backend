import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';

import { AuthModule } from 'src/modules/auth/auth.module';
import { QueuesModule } from 'src/modules/queues/queues.module';
import { Job } from 'src/modules/models/job.entity';
import { JobAnalysis } from 'src/modules/models/job-analysis.entity';
import { JobIntakeBootRecovery } from './job-intake-boot-recovery.service';
import { JobIntakeProcessingProcessor } from './processors/job-intake-processing.processor';
import { JobsController } from './jobs.controller';
import { JobsService } from './jobs.service';
import { JobIntakeAiService } from './services/job-intake-ai.service';
import { UserAiConfigModule } from 'src/modules/user-ai-config/user-ai-config.module';

@Module({
  imports: [
    SequelizeModule.forFeature([Job, JobAnalysis]),
    AuthModule,
    QueuesModule,
    UserAiConfigModule,
  ],
  controllers: [JobsController],
  providers: [
    JobsService,
    JobIntakeAiService,
    JobIntakeProcessingProcessor,
    JobIntakeBootRecovery,
  ],
  exports: [JobsService],
})
export class JobsModule {}
