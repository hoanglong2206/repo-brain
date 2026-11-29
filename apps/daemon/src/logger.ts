import pino from 'pino';

export const logger = pino({
  name: 'repo-brain-daemon',
  level: process.env.REPO_BRAIN_LOG_LEVEL ?? 'info',
  redact: {
    paths: [
      'OPENAI_API_KEY',
      'ANTHROPIC_API_KEY',
      'GOOGLE_GENERATIVE_AI_API_KEY',
      '*.apiKey',
      'req.headers.authorization',
    ],
    censor: '[REDACTED]',
  },
});

export function createCorrelationId(prefix = 'rb'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
