import { GoogleGenerativeAI } from '@google/generative-ai';
import { Injectable } from '@nestjs/common';
import OpenAI from 'openai';

import { RESUME_PARSE_AI_PROVIDER } from 'src/common/constant/resume-parse-ai.constant';
import { logUserAiOperationDev } from 'src/common/helpers/ai-dev-logger';
import { UserAiKeyInvalidException, isLikelyAiKeyError } from 'src/common/exceptions/user-ai-key.exceptions';
import type { ResolvedUserAiCredentials } from './user-ai-credentials.service';

export type AiJsonChatParams = {
  credentials: ResolvedUserAiCredentials;
  userId: number;
  userEmail: string | null;
  operation: string;
  systemPrompt: string;
  userContent: string;
  temperature: number;
};

@Injectable()
export class AiChatGateway {
  async completeJson(params: AiJsonChatParams): Promise<string> {
    const { credentials, userId, userEmail, operation } = params;
    logUserAiOperationDev({
      userId,
      userEmail,
      operation,
      aiProvider: credentials.provider,
      apiKey: credentials.apiKey,
    });

    try {
      if (credentials.provider === RESUME_PARSE_AI_PROVIDER.GEMINI) {
        return await this.withGemini(params);
      }
      return await this.withOpenAI(params);
    } catch (err) {
      if (isLikelyAiKeyError(err)) {
        throw new UserAiKeyInvalidException();
      }
      throw err;
    }
  }

  private async withOpenAI(params: AiJsonChatParams): Promise<string> {
    const openai = new OpenAI({ apiKey: params.credentials.apiKey });
    const completion = await openai.chat.completions.create({
      model: params.credentials.model,
      temperature: params.temperature,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: params.systemPrompt },
        { role: 'user', content: params.userContent },
      ],
    });
    const raw = completion.choices[0]?.message?.content;
    if (!raw) {
      throw new Error('OpenAI returned empty content');
    }
    return raw;
  }

  private async withGemini(params: AiJsonChatParams): Promise<string> {
    const genAI = new GoogleGenerativeAI(params.credentials.apiKey);
    const model = genAI.getGenerativeModel({
      model: params.credentials.model,
      systemInstruction: params.systemPrompt,
      generationConfig: {
        temperature: params.temperature,
        responseMimeType: 'application/json',
      },
    });
    const result = await model.generateContent(params.userContent);
    const raw = result.response.text();
    if (!raw) {
      throw new Error('Gemini returned empty content');
    }
    return raw;
  }
}
