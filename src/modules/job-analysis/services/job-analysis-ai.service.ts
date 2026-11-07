import { Injectable, Logger } from '@nestjs/common';

import { RESUME_PARSE_AI_PROVIDER } from 'src/common/constant/resume-parse-ai.constant';
import {
  JOB_ANALYSIS_AI_SYSTEM_PROMPT,
  buildJobAnalysisUserMessage,
} from 'src/common/constant/job-analysis-ai.prompt';
import { AiChatGateway } from 'src/modules/user-ai-config/ai-chat.gateway';
import { UserAiCredentialsService } from 'src/modules/user-ai-config/user-ai-credentials.service';
import { jobAnalysisResultFromAiSchema } from 'src/modules/job-analysis/schemas/job-analysis-result.zod';

function stripCodeFences(text: string): string {
  const t = text.trim();
  const m = /^```(?:json)?\s*([\s\S]*?)```$/i.exec(t);
  return m ? m[1].trim() : t;
}

@Injectable()
export class JobAnalysisAiService {
  private readonly logger = new Logger(JobAnalysisAiService.name);

  constructor(
    private readonly userAiCredentials: UserAiCredentialsService,
    private readonly aiChat: AiChatGateway,
  ) {}

  async analyzeMatch(
    userId: number,
    params: {
      jobTitle: string;
      companyName: string;
      jobDescription: string;
      parsedJobJson: string | null;
      resumeParsedJson: string;
    },
  ): Promise<Record<string, unknown>> {
    const credentials = await this.userAiCredentials.requireForUser(userId);
    const userEmail = await this.userAiCredentials.getUserEmail(userId);
    const raw = await this.aiChat.completeJson({
      credentials,
      userId,
      userEmail,
      operation: 'job-analysis',
      systemPrompt: JOB_ANALYSIS_AI_SYSTEM_PROMPT,
      userContent: buildJobAnalysisUserMessage(params),
      temperature: 0.25,
    });

    const provider =
      credentials.provider === RESUME_PARSE_AI_PROVIDER.GEMINI ? 'gemini' : 'openai';
    this.logger.debug(`${provider} job-analysis raw response length=${raw.length}`);
    return this.validateAndWrap(raw, provider, credentials.model);
  }

  private validateAndWrap(
    raw: string,
    provider: 'openai' | 'gemini',
    model: string,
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

    const checked = jobAnalysisResultFromAiSchema.safeParse(parsed);
    if (!checked.success) {
      throw new Error(
        `Job analysis JSON failed validation: ${JSON.stringify(checked.error.flatten())}`,
      );
    }

    return {
      ...checked.data,
      meta: {
        analyzed_at: new Date().toISOString(),
        provider,
        model,
      },
    };
  }
}
