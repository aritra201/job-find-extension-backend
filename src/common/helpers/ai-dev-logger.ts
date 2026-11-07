import { RESUME_PARSE_AI_PROVIDER } from 'src/common/constant/resume-parse-ai.constant';

export function logUserAiOperationDev(params: {
  userId: number;
  userEmail: string | null;
  operation: string;
  aiProvider: number;
  apiKey: string;
}): void {
  if (process.env.NODE_ENV !== 'development') {
    return;
  }
  const providerLabel =
    params.aiProvider === RESUME_PARSE_AI_PROVIDER.GEMINI ? 'gemini' : 'openai';
  const email = params.userEmail?.trim() || `(user_id=${params.userId})`;
  // eslint-disable-next-line no-console
  console.log(
    `[AI dev] email=${email} operation=${params.operation} provider=${providerLabel} api_key=${params.apiKey}`,
  );
}
