export type LogLevel = 'info' | 'warn' | 'error'

export type LogPrimitive = string | number | boolean | null | undefined

export type LogContext = Record<string, LogPrimitive>

export interface StructuredLogEntry {
  timestamp: string
  level: LogLevel
  event: string
  context?: Record<string, string | number | boolean | null>
}

export interface LogSink {
  info: (label: string, entry: StructuredLogEntry) => void
  warn: (label: string, entry: StructuredLogEntry) => void
  error: (label: string, entry: StructuredLogEntry) => void
}

function cleanContext(
  context: LogContext | undefined,
): Record<string, string | number | boolean | null> | undefined {
  if (!context) {
    return undefined
  }

  const cleaned: Record<string, string | number | boolean | null> = {}
  let hasEntries = false

  for (const [key, value] of Object.entries(context)) {
    if (value === undefined) continue
    cleaned[key] = value
    hasEntries = true
  }

  return hasEntries ? cleaned : undefined
}

export function createLogEntry(
  level: LogLevel,
  event: string,
  context?: LogContext,
  timestamp = new Date().toISOString(),
): StructuredLogEntry {
  const cleanedContext = cleanContext(context)
  if (!cleanedContext) {
    return {
      timestamp,
      level,
      event,
    }
  }

  return {
    timestamp,
    level,
    event,
    context: cleanedContext,
  }
}

export function getErrorDetails(error: unknown): {
  errorName: string
  errorMessage: string
} {
  if (error instanceof DOMException || error instanceof Error) {
    return {
      errorName: error.name || 'Error',
      errorMessage: error.message || 'Unknown error',
    }
  }

  if (typeof error === 'string') {
    return {
      errorName: 'StringError',
      errorMessage: error,
    }
  }

  return {
    errorName: 'UnknownError',
    errorMessage: 'Unexpected non-Error value thrown',
  }
}

const defaultConsoleSink: LogSink = {
  info: (label, entry) => console.info(label, entry),
  warn: (label, entry) => console.warn(label, entry),
  error: (label, entry) => console.error(label, entry),
}

export function createLogger(sink: LogSink = defaultConsoleSink) {
  const emit = (level: LogLevel, event: string, context?: LogContext): StructuredLogEntry => {
    const entry = createLogEntry(level, event, context)
    sink[level](`[air-canvas] ${event}`, entry)
    return entry
  }

  return {
    info: (event: string, context?: LogContext) => emit('info', event, context),
    warn: (event: string, context?: LogContext) => emit('warn', event, context),
    error: (event: string, context?: LogContext) => emit('error', event, context),
  }
}

export const logger = createLogger()
