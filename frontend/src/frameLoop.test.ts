import { describe, expect, it } from 'vitest'
import {
  getNextMonotonicTimestamp,
  POSE_INFERENCE_INTERVAL_MS,
  shouldProcessVideoFrame,
  shouldRunAtInterval,
  VIDEO_HAVE_CURRENT_DATA,
} from './frameLoop'

describe('shouldProcessVideoFrame', () => {
  const validFrame = {
    readyState: VIDEO_HAVE_CURRENT_DATA,
    videoWidth: 640,
    videoHeight: 480,
    currentTime: 1.5,
    lastProcessedTime: 1.4,
  }

  it('returns true for a ready frame with a new currentTime', () => {
    expect(shouldProcessVideoFrame(validFrame)).toBe(true)
  })

  it('returns false for duplicate frames with the same currentTime', () => {
    expect(
      shouldProcessVideoFrame({
        ...validFrame,
        lastProcessedTime: 1.5,
      }),
    ).toBe(false)
  })

  it('returns false when video metadata or frame data is not ready', () => {
    expect(shouldProcessVideoFrame({ ...validFrame, readyState: 1 })).toBe(false)
    expect(shouldProcessVideoFrame({ ...validFrame, videoWidth: 0 })).toBe(false)
    expect(shouldProcessVideoFrame({ ...validFrame, videoHeight: 0 })).toBe(false)
  })
})

describe('getNextMonotonicTimestamp', () => {
  it('uses nowMs when it is strictly larger than the last timestamp', () => {
    expect(getNextMonotonicTimestamp(100, -1)).toBe(100)
    expect(getNextMonotonicTimestamp(120.5, 100)).toBe(120.5)
  })

  it('bumps by 1ms when nowMs is equal to or smaller than the last timestamp', () => {
    expect(getNextMonotonicTimestamp(100, 100)).toBe(101)
    expect(getNextMonotonicTimestamp(50, 100)).toBe(101)
  })
})

describe('shouldRunAtInterval', () => {
  it('runs immediately when no previous run occurred', () => {
    expect(shouldRunAtInterval(100, -1, POSE_INFERENCE_INTERVAL_MS)).toBe(true)
  })

  it('skips until the cadence interval has elapsed', () => {
    expect(shouldRunAtInterval(133, 100, POSE_INFERENCE_INTERVAL_MS)).toBe(false)
    expect(shouldRunAtInterval(166, 100, POSE_INFERENCE_INTERVAL_MS)).toBe(true)
  })
})