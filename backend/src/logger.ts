import { pino } from 'pino';
import { config } from './config.js';

/** JSON logs in production (one line per event, easy to search); readable colours in development. */
export const logger = pino({
  // Tests stay quiet; otherwise the level comes from LOG_LEVEL.
  level: config.NODE_ENV === 'test' ? 'silent' : config.LOG_LEVEL,
  ...(config.NODE_ENV === 'development'
    ? { transport: { target: 'pino-pretty', options: { translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname' } } }
    : {}),
});
