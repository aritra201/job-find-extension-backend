import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';

import { AuthModule } from 'src/modules/auth/auth.module';
import { QueuesModule } from 'src/modules/queues/queues.module';
import { JobsModule } from 'src/modules/jobs/jobs.module';
import { UserAiConfigModule } from 'src/modules/user-ai-config/user-ai-config.module';
import { JobSearchPreference } from 'src/modules/models/job-search-preference.entity';
import { JobScrapeRun } from 'src/modules/models/job-scrape-run.entity';
import { JobScrapeRunSource } from 'src/modules/models/job-scrape-run-source.entity';
import { JobScrapingController } from './job-scraping.controller';
import { JobScrapingService } from './job-scraping.service';
import { JobScrapingRunsProcessor } from './processors/job-scraping-runs.processor';
import { JobScrapingSourceProcessor } from './processors/job-scraping-source.processor';
import { GreenhouseScraper } from './scrapers/greenhouse.scraper';
import { LinkedInScraper } from './scrapers/linkedin.scraper';
import { NaukriScraper } from './scrapers/naukri.scraper';
import { IndeedScraper } from './scrapers/indeed.scraper';

@Module({
  imports: [
    SequelizeModule.forFeature([
      JobSearchPreference,
      JobScrapeRun,
      JobScrapeRunSource,
    ]),
    AuthModule,
    QueuesModule,
    JobsModule,
    UserAiConfigModule,
  ],
  controllers: [JobScrapingController],
  providers: [
    JobScrapingService,
    JobScrapingRunsProcessor,
    JobScrapingSourceProcessor,
    GreenhouseScraper,
    LinkedInScraper,
    NaukriScraper,
    IndeedScraper,
  ],
  exports: [JobScrapingService],
})
export class JobScrapingModule {}
