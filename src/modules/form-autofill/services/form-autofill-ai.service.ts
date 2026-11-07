import { Injectable, Logger } from '@nestjs/common';

import { RESUME_PARSE_AI_PROVIDER } from 'src/common/constant/resume-parse-ai.constant';
import {
  FORM_AUTOFILL_AI_SYSTEM_PROMPT,
  buildFormAutofillUserMessage,
} from 'src/common/constant/form-autofill-ai.prompt';
import { AiChatGateway } from 'src/modules/user-ai-config/ai-chat.gateway';
import { UserAiCredentialsService } from 'src/modules/user-ai-config/user-ai-credentials.service';
import {
  formAutofillResultFromAiSchema,
  type FormAutofillFill,
} from '../schemas/form-autofill-result.zod';

function stripCodeFences(text: string): string {
  const t = text.trim();
  const m = /^```(?:json)?\s*([\s\S]*?)```$/i.exec(t);
  return m ? m[1].trim() : t;
}

@Injectable()
export class FormAutofillAiService {
  private readonly logger = new Logger(FormAutofillAiService.name);

  constructor(
    private readonly userAiCredentials: UserAiCredentialsService,
    private readonly aiChat: AiChatGateway,
  ) {}

  async mapFieldsToResume(
    userId: number,
    params: {
      resumeParsedJson: string;
      applyProfileJson: string | null;
      fieldsJson: string;
    },
  ): Promise<FormAutofillFill[]> {
    const credentials = await this.userAiCredentials.requireForUser(userId);
    const userEmail = await this.userAiCredentials.getUserEmail(userId);
    const raw = await this.aiChat.completeJson({
      credentials,
      userId,
      userEmail,
      operation: 'form-autofill',
      systemPrompt: FORM_AUTOFILL_AI_SYSTEM_PROMPT,
      userContent: buildFormAutofillUserMessage(params),
      temperature: 0.12,
    });

    const provider =
      credentials.provider === RESUME_PARSE_AI_PROVIDER.GEMINI ? 'gemini' : 'openai';
    this.logger.debug(`${provider} form-autofill raw length=${raw.length}`);
    return this.validateAndExtract(raw);
  }

  private validateAndExtract(raw: string): FormAutofillFill[] {
    const cleaned = stripCodeFences(raw);
    let parsed: unknown;
    try {
      parsed = JSON.parse(cleaned);
    } catch (e) {
      throw new Error(
        `AI returned invalid JSON: ${e instanceof Error ? e.message : String(e)}`,
      );
    }

    const checked = formAutofillResultFromAiSchema.safeParse(parsed);
    if (!checked.success) {
      throw new Error(
        `Form autofill JSON failed validation: ${JSON.stringify(checked.error.flatten())}`,
      );
    }

    return checked.data.fills;
  }
}
