import { Injectable, Logger } from '@nestjs/common';

import { RESUME_PARSE_AI_PROVIDER } from 'src/common/constant/resume-parse-ai.constant';
import {
  JOB_INTAKE_AI_SYSTEM_PROMPT,
  buildJobIntakeUserMessage,
  type JobIntakeScrapeHints,
} from 'src/common/constant/job-intake-ai.prompt';
import { AiChatGateway } from 'src/modules/user-ai-config/ai-chat.gateway';
import { UserAiCredentialsService } from 'src/modules/user-ai-config/user-ai-credentials.service';
import { parsedJobFromAiSchema } from 'src/modules/jobs/schemas/parsed-job.zod';

function stripCodeFences(text: string): string {
  const t = text.trim();
  const m = /^```(?:json)?\s*([\s\S]*?)```$/i.exec(t);
  return m ? m[1].trim() : t;
}

@Injectable()
export class JobIntakeAiService {
  private readonly logger = new Logger(JobIntakeAiService.name);

  constructor(
    private readonly userAiCredentials: UserAiCredentialsService,
    private readonly aiChat: AiChatGateway,
  ) {}

  async parseStructuredJob(
    userId: number,
    hints: JobIntakeScrapeHints,
    normalizedDescription: string,
    sourceDescriptionCharCount: number,
  ): Promise<Record<string, unknown>> {
    const credentials = await this.userAiCredentials.requireForUser(userId);
    const userEmail = await this.userAiCredentials.getUserEmail(userId);
    const raw = await this.aiChat.completeJson({
      credentials,
      userId,
      userEmail,
      operation: 'job-intake',
      systemPrompt: JOB_INTAKE_AI_SYSTEM_PROMPT,
      userContent: buildJobIntakeUserMessage(hints, normalizedDescription),
      temperature: 0.2,
    });

    const provider =
      credentials.provider === RESUME_PARSE_AI_PROVIDER.GEMINI ? 'gemini' : 'openai';
    this.logger.debug(`Job intake ${provider} raw length=${raw.length}`);
    return this.validateAndWrap(raw, provider, credentials.model, sourceDescriptionCharCount);
  }

  private validateAndWrap(
    raw: string,
    provider: 'openai' | 'gemini',
    model: string,
    sourceDescriptionCharCount: number,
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

    const checked = parsedJobFromAiSchema.safeParse(parsed);
    if (!checked.success) {
      throw new Error(
        `Job JSON failed validation: ${JSON.stringify(checked.error.flatten())}`,
      );
    }

    return {
      ...checked.data,
      meta: {
        parsed_at: new Date().toISOString(),
        provider,
        model,
        source_description_char_count: sourceDescriptionCharCount,
      },
    };
  }
}
