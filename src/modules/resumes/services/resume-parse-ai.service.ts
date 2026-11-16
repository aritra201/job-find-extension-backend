import { Injectable, Logger } from '@nestjs/common';

import { RESUME_PARSE_AI_PROVIDER } from 'src/common/constant/resume-parse-ai.constant';
import { RESUME_PARSE_AI_SYSTEM_PROMPT, buildResumeParseUserMessage } from 'src/common/constant/resume-parse-ai.prompt';
import { AiChatGateway } from 'src/modules/user-ai-config/ai-chat.gateway';
import { UserAiCredentialsService } from 'src/modules/user-ai-config/user-ai-credentials.service';
import { normalizeParsedResumeUrls } from 'src/common/helpers/normalize-http-url.helper';
import { parsedResumeFromAiSchema } from 'src/modules/resumes/schemas/parsed-resume.zod';

function stripCodeFences(text: string): string {
  const t = text.trim();
  const m = /^```(?:json)?\s*([\s\S]*?)```$/i.exec(t);
  return m ? m[1].trim() : t;
}

@Injectable()
export class ResumeParseAiService {
  private readonly logger = new Logger(ResumeParseAiService.name);

  constructor(
    private readonly userAiCredentials: UserAiCredentialsService,
    private readonly aiChat: AiChatGateway,
  ) {}

  async parseStructuredResume(
    userId: number,
    normalizedText: string,
    sourceCharCount: number,
  ): Promise<Record<string, unknown>> {
    const credentials = await this.userAiCredentials.requireForUser(userId);
    const userEmail = await this.userAiCredentials.getUserEmail(userId);
    const raw = await this.aiChat.completeJson({
      credentials,
      userId,
      userEmail,
      operation: 'resume-parse',
      systemPrompt: RESUME_PARSE_AI_SYSTEM_PROMPT,
      userContent: buildResumeParseUserMessage(normalizedText),
      temperature: 0.2,
    });

    const provider =
      credentials.provider === RESUME_PARSE_AI_PROVIDER.GEMINI ? 'gemini' : 'openai';
    this.logger.debug(`${provider} raw response length=${raw.length}`);
    return this.validateAndWrap(raw, provider, credentials.model, sourceCharCount);
  }

  private validateAndWrap(
    raw: string,
    provider: 'openai' | 'gemini',
    model: string,
    sourceCharCount: number,
  ): Record<string, unknown> {
    const cleaned = stripCodeFences(raw);
    let parsed: unknown;
    try {
      parsed = JSON.parse(cleaned);
    } catch (e) {
      throw new Error(
        `AI returned invalid JSON: ${e instanceof Error ? e.message : String(e)}`,
      );
    }

    const checked = parsedResumeFromAiSchema.safeParse(parsed);
    if (!checked.success) {
      throw new Error(
        `Resume JSON failed validation: ${JSON.stringify(checked.error.flatten())}`,
      );
    }

    const withMeta = {
      ...(checked.data as Record<string, unknown>),
      meta: {
        parsed_at: new Date().toISOString(),
        provider,
        model,
        source_char_count: sourceCharCount,
      },
    };
    return normalizeParsedResumeUrls(withMeta);
  }
}
