import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';

import { AuthModule } from 'src/modules/auth/auth.module';
import { UserAiConfig } from 'src/modules/models/user-ai-config.entity';
import { User } from 'src/modules/models/user.entity';
import { AiChatGateway } from './ai-chat.gateway';
import { UserAiConfigController } from './user-ai-config.controller';
import { UserAiCredentialsService } from './user-ai-credentials.service';

@Module({
  imports: [
    SequelizeModule.forFeature([UserAiConfig, User]),
    AuthModule,
  ],
  controllers: [UserAiConfigController],
  providers: [UserAiCredentialsService, AiChatGateway],
  exports: [UserAiCredentialsService, AiChatGateway],
})
export class UserAiConfigModule {}
