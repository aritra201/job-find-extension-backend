import { Injectable, Logger } from '@nestjs/common';

import { RESUME_PARSE_AI_PROVIDER } from 'src/common/constant/resume-parse-ai.constant';
import {
  CONTACT_DISCOVERY_AI_SYSTEM_PROMPT,
  buildContactDiscoveryUserMessage,
} from 'src/common/constant/contact-discovery-ai.prompt';
import { AiChatGateway } from 'src/modules/user-ai-config/ai-chat.gateway';
import { UserAiCredentialsService } from 'src/modules/user-ai-config/user-ai-credentials.service';
import {
  contactDiscoveryResultSchema,
  type ContactItem,
} from '../schemas/contact-result.zod';

function stripCodeFences(text: string): string {
  const t = text.trim();
  const m = /^```(?:json)?\s*([\s\S]*?)```$/i.exec(t);
  return m ? m[1].trim() : t;
}

@Injectable()
export class ContactDiscoveryAiService {
  private readonly logger = new Logger(ContactDiscoveryAiService.name);

  constructor(
    private readonly userAiCredentials: UserAiCredentialsService,
    private readonly aiChat: AiChatGateway,
  ) {}

  async discoverContacts(
    userId: number,
    params: {
      jobTitle: string;
      companyName: string;
      sourcePlatform: string;
      sourceUrl: string | null;
      jobDescription: string;
      parsedJobJson: string | null;
    },
  ): Promise<ContactItem[]> {
    const credentials = await this.userAiCredentials.requireForUser(userId);
    const userEmail = await this.userAiCredentials.getUserEmail(userId);
    const raw = await this.aiChat.completeJson({
      credentials,
      userId,
      userEmail,
      operation: 'contact-discovery',
      systemPrompt: CONTACT_DISCOVERY_AI_SYSTEM_PROMPT,
      userContent: buildContactDiscoveryUserMessage(params),
      temperature: 0.1,
    });

    const provider =
      credentials.provider === RESUME_PARSE_AI_PROVIDER.GEMINI ? 'gemini' : 'openai';
    this.logger.debug(`${provider} contact-discovery raw length=${raw.length}`);
    return this.validateAndExtract(raw);
  }

  private validateAndExtract(raw: string): ContactItem[] {
    const cleaned = stripCodeFences(raw);
    let parsed: unknown;
    try {
      parsed = JSON.parse(cleaned);
    } catch (e) {
      throw new Error(
        `AI returned invalid JSON: ${e instanceof Error ? e.message : String(e)}`,
      );
    }

    const checked = contactDiscoveryResultSchema.safeParse(parsed);
    if (!checked.success) {
      throw new Error(
        `Contact discovery JSON failed validation: ${JSON.stringify(checked.error.flatten())}`,
      );
    }

    return checked.data.contacts;
  }
}
