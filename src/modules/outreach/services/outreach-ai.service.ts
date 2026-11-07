import { Injectable, Logger } from '@nestjs/common';

import { RESUME_PARSE_AI_PROVIDER } from 'src/common/constant/resume-parse-ai.constant';
import {
  OUTREACH_AI_SYSTEM_PROMPT,
  buildOutreachUserMessage,
} from 'src/common/constant/outreach-ai.prompt';
import type { OutreachMessageType } from 'src/common/constant/outreach.constant';
import { AiChatGateway } from 'src/modules/user-ai-config/ai-chat.gateway';
import { UserAiCredentialsService } from 'src/modules/user-ai-config/user-ai-credentials.service';
import { outreachResultFromAiSchema } from '../schemas/outreach-result.zod';

function stripCodeFences(text: string): string {
  const t = text.trim();
  const m = /^```(?:json)?\s*([\s\S]*?)```$/i.exec(t);
  return m ? m[1].trim() : t;
}

@Injectable()
export class OutreachAiService {
  private readonly logger = new Logger(OutreachAiService.name);

  constructor(
    private readonly userAiCredentials: UserAiCredentialsService,
    private readonly aiChat: AiChatGateway,
  ) {}

  async generateMessage(
    userId: number,
    params: {
      type: OutreachMessageType;
      jobTitle: string;
      companyName: string;
      jobDescription: string;
      analysisJson: string;
      resumeParsedJson: string;
      contactName?: string | null;
      contactRole?: string | null;
    },
  ): Promise<string> {
    const credentials = await this.userAiCredentials.requireForUser(userId);
    const userEmail = await this.userAiCredentials.getUserEmail(userId);
    const raw = await this.aiChat.completeJson({
      credentials,
      userId,
      userEmail,
      operation: 'outreach',
      systemPrompt: OUTREACH_AI_SYSTEM_PROMPT,
      userContent: buildOutreachUserMessage(params),
      temperature: 0.55,
    });

    const provider =
      credentials.provider === RESUME_PARSE_AI_PROVIDER.GEMINI ? 'gemini' : 'openai';
    this.logger.debug(`${provider} outreach raw length=${raw.length}`);
    return this.validateAndExtract(raw);
  }

  private validateAndExtract(raw: string): string {
    const cleaned = stripCodeFences(raw);
    let parsed: unknown;
    try {
      parsed = JSON.parse(cleaned);
    } catch (e) {
      throw new Error(
        `AI returned invalid JSON: ${e instanceof Error ? e.message : String(e)}`,
      );
    }

    const checked = outreachResultFromAiSchema.safeParse(parsed);
    if (!checked.success) {
      throw new Error(
        `Outreach JSON failed validation: ${JSON.stringify(checked.error.flatten())}`,
      );
    }

    return checked.data.message;
  }
}
