import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';

import { AuthModule } from 'src/modules/auth/auth.module';
import { Company } from 'src/modules/models/company.entity';
import { CompanyContact } from 'src/modules/models/company-contact.entity';
import { CompanyContactSource } from 'src/modules/models/company-contact-source.entity';
import { Job } from 'src/modules/models/job.entity';
import { QueuesModule } from 'src/modules/queues/queues.module';
import { CompanyContactsController } from './company-contacts.controller';
import { CompanyContactsService } from './company-contacts.service';
import { CompanyContactProcessingProcessor } from './processors/company-contact-processing.processor';

@Module({
  imports: [
    SequelizeModule.forFeature([
      Company,
      CompanyContact,
      CompanyContactSource,
      Job,
    ]),
    AuthModule,
    QueuesModule,
  ],
  controllers: [CompanyContactsController],
  providers: [CompanyContactsService, CompanyContactProcessingProcessor],
  exports: [CompanyContactsService],
})
export class CompanyContactsModule {}
