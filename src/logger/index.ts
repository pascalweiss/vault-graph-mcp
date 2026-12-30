/**
 * Structured logger for Loki-compatible JSON output
 */

import winston from 'winston';

// ============================================================================
// Types
// ============================================================================

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogContext {
  component?: string;
  event?: string;
  vault?: string;
  [key: string]: unknown;
}

// ============================================================================
// Logger Factory
// ============================================================================

let globalLogger: winston.Logger | null = null;

export interface CreateLoggerOptions {
  level: LogLevel;
  jsonFormat: boolean;
  component?: string;
}

function createBaseLogger(options: CreateLoggerOptions): winston.Logger {
  const { level, jsonFormat } = options;

  const formats: winston.Logform.Format[] = [winston.format.timestamp()];

  if (jsonFormat) {
    formats.push(
      winston.format.printf(({ level, message, timestamp, ...meta }) => {
        const logEntry = {
          timestamp,
          level,
          message,
          ...meta,
        };
        return JSON.stringify(logEntry);
      })
    );
  } else {
    formats.push(
      winston.format.colorize(),
      winston.format.printf(({ level, message, timestamp, component, event, ...meta }) => {
        const prefix = component ? `[${String(component)}]` : '';
        const eventStr = event ? `(${String(event)})` : '';
        const metaStr = Object.keys(meta).length > 0 ? ` ${JSON.stringify(meta)}` : '';
        return `${timestamp as string} ${level} ${prefix}${eventStr} ${message as string}${metaStr}`;
      })
    );
  }

  return winston.createLogger({
    level,
    format: winston.format.combine(...formats),
    // Every level goes to stderr. This server speaks MCP over stdio, so stdout carries
    // the JSON-RPC frames and nothing else; winston's Console transport would otherwise
    // write info and debug to stdout and interleave log lines with the protocol.
    transports: [
      new winston.transports.Console({
        stderrLevels: ['error', 'warn', 'info', 'debug'],
      }),
    ],
  });
}

export function initLogger(options: CreateLoggerOptions): void {
  globalLogger = createBaseLogger(options);
}

export function getLogger(): winston.Logger {
  if (!globalLogger) {
    // Create a default logger if not initialized
    globalLogger = createBaseLogger({
      level: 'info',
      jsonFormat: false,
    });
  }
  return globalLogger;
}

// ============================================================================
// Component Logger
// ============================================================================

export class ComponentLogger {
  private logger: winston.Logger;
  private component: string;
  private defaultContext: LogContext;

  constructor(component: string, defaultContext: LogContext = {}) {
    this.logger = getLogger();
    this.component = component;
    this.defaultContext = defaultContext;
  }

  private log(level: LogLevel, message: string, context: LogContext = {}): void {
    this.logger.log(level, message, {
      component: this.component,
      ...this.defaultContext,
      ...context,
    });
  }

  debug(message: string, context?: LogContext): void {
    this.log('debug', message, context);
  }

  info(message: string, context?: LogContext): void {
    this.log('info', message, context);
  }

  warn(message: string, context?: LogContext): void {
    this.log('warn', message, context);
  }

  error(message: string, context?: LogContext): void {
    this.log('error', message, context);
  }

  /**
   * Create a child logger with additional default context
   */
  child(additionalContext: LogContext): ComponentLogger {
    const childLogger = new ComponentLogger(this.component, {
      ...this.defaultContext,
      ...additionalContext,
    });
    return childLogger;
  }

  /**
   * Log with timing information
   */
  timed<T>(
    event: string,
    fn: () => T,
    context?: LogContext
  ): T {
    const start = performance.now();
    try {
      const result = fn();
      const duration_ms = Math.round(performance.now() - start);
      this.info(`${event} completed`, { event, duration_ms, ...context });
      return result;
    } catch (error) {
      const duration_ms = Math.round(performance.now() - start);
      this.error(`${event} failed`, {
        event,
        duration_ms,
        error: error instanceof Error ? error.message : String(error),
        ...context,
      });
      throw error;
    }
  }

  /**
   * Log with timing information (async version)
   */
  async timedAsync<T>(
    event: string,
    fn: () => Promise<T>,
    context?: LogContext
  ): Promise<T> {
    const start = performance.now();
    try {
      const result = await fn();
      const duration_ms = Math.round(performance.now() - start);
      this.info(`${event} completed`, { event, duration_ms, ...context });
      return result;
    } catch (error) {
      const duration_ms = Math.round(performance.now() - start);
      this.error(`${event} failed`, {
        event,
        duration_ms,
        error: error instanceof Error ? error.message : String(error),
        ...context,
      });
      throw error;
    }
  }
}

// ============================================================================
// Convenience Loggers
// ============================================================================

export function createLogger(component: string, context?: LogContext): ComponentLogger {
  return new ComponentLogger(component, context);
}

// Pre-defined component loggers
export const loggers = {
  scanner: (): ComponentLogger => createLogger('scanner'),
  parser: (): ComponentLogger => createLogger('parser'),
  graph: (): ComponentLogger => createLogger('graph'),
  ranking: (): ComponentLogger => createLogger('ranking'),
  cache: (): ComponentLogger => createLogger('cache'),
  server: (): ComponentLogger => createLogger('mcp.server'),
  tools: (): ComponentLogger => createLogger('mcp.tools'),
  resources: (): ComponentLogger => createLogger('mcp.resources'),
};

// Re-export metrics
export { metrics, timedOperation, timedOperationAsync, MetricNames } from './metrics.js';
export type { MetricsSnapshot, MetricValue } from './metrics.js';
