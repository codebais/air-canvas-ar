import { describe, expect, it, vi } from 'vitest'
import {
  createLogEntry,
  createLogger,
  getErrorDetails,
  type LogSink,
} from './logger'

describe('createLogEntry', () => {
  it('builds a structured log entry and omits undefined context values', () => {
    const entry = createLogEntry(
      'info',
      'model.load.ready',
      { model: 'hand-tracking', durationMs: 420, optionalField: undefined },
      '2026-12-11T10:00:00.000Z',
    )

    expect(entry).toEqual({
      timestamp: '2026-12-11T10:00:00.000Z',
      level: 'info',
      event: 'model.load.ready',
      context: {
        model: 'hand-tracking',
        durationMs: 420,
      },
    })
  })

  it('omits context completely when no defined fields exist', () => {
    const entry = createLogEntry(
      'warn',
      'camera.stream.stop',
      { extra: undefined },
      '2026-12-11T10:00:00.000Z',
    )

    expect(entry).toEqual({
      timestamp: '2026-12-11T10:00:00.000Z',
      level: 'warn',
      event: 'camera.stream.stop',
    })
  })
})

describe('getErrorDetails', () => {
  it('extracts name and message from DOMException, Error, and unknown inputs', () => {
    expect(getErrorDetails(new DOMException('Permission denied', 'NotAllowedError'))).toEqual({
      errorName: 'NotAllowedError',
      errorMessage: 'Permission denied',
    })

    expect(getErrorDetails(new Error('HTTP 404'))).toEqual({
      errorName: 'Error',
      errorMessage: 'HTTP 404',
    })

    expect(getErrorDetails('network down')).toEqual({
      errorName: 'StringError',
      errorMessage: 'network down',
    })

    expect(getErrorDetails(123)).toEqual({
      errorName: 'UnknownError',
      errorMessage: 'Unexpected non-Error value thrown',
    })
  })
})

describe('createLogger', () => {
  it('routes info, warn, and error events with readable labels to the sink', () => {
    const sink: LogSink = {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    }

    const testLogger = createLogger(sink)
    testLogger.info('camera.stream.live', { tracks: 1 })
    testLogger.warn('camera.track.ended', { reason: 'device_ended' })
    testLogger.error('model.load.error', { model: 'body-tracking', durationMs: 85 })

    expect(sink.info).toHaveBeenCalledWith(
      '[air-canvas] camera.stream.live',
      expect.objectContaining({
        level: 'info',
        event: 'camera.stream.live',
        context: { tracks: 1 },
      }),
    )
    expect(sink.warn).toHaveBeenCalledWith(
      '[air-canvas] camera.track.ended',
      expect.objectContaining({
        level: 'warn',
        event: 'camera.track.ended',
        context: { reason: 'device_ended' },
      }),
    )
    expect(sink.error).toHaveBeenCalledWith(
      '[air-canvas] model.load.error',
      expect.objectContaining({
        level: 'error',
        event: 'model.load.error',
        context: { model: 'body-tracking', durationMs: 85 },
      }),
    )
  })
})
