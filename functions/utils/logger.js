import pino from 'pino';

/**
 * Central logger: JSON to stdout for Cloud Logging. Each log should include
 * a `step` field for milestones inside a function (the deployment shows which
 * function emitted the line).
 */
export const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  base: undefined,
  serializers: {
    err: pino.stdSerializers.err,
  },
});
