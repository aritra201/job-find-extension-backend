import { BadRequestException, HttpStatus } from '@nestjs/common';

export const AI_KEY_ERROR_CODES = {
  NOT_CONFIGURED: 'AI_KEY_NOT_CONFIGURED',
  INVALID: 'AI_KEY_INVALID',
} as const;

function aiKeyErrorBody(code: string, message: string) {
  return {
    is_error: true,
    status: HttpStatus.BAD_REQUEST,
    message,
    data: { code },
  };
}

export class UserAiKeyNotConfiguredException extends BadRequestException {
  constructor(
    message = 'Add your AI provider and API key under API Key Config before using AI features.',
  ) {
    super(aiKeyErrorBody(AI_KEY_ERROR_CODES.NOT_CONFIGURED, message));
  }
}

export class UserAiKeyInvalidException extends BadRequestException {
  constructor(
    message = 'Your AI API key was rejected by the provider. Check the key and try again.',
  ) {
    super(aiKeyErrorBody(AI_KEY_ERROR_CODES.INVALID, message));
  }
}

export function isLikelyAiKeyError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes('api key') ||
    msg.includes('api_key') ||
    msg.includes('incorrect api key') ||
    msg.includes('invalid api key') ||
    msg.includes('unauthorized') ||
    msg.includes('permission denied') ||
    msg.includes('401') ||
    msg.includes('invalid authentication')
  );
}
