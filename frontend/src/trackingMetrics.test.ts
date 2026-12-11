import { describe, expect, it, vi } from 'vitest'
import { createTrackingMetricsSampler } from './trackingMetrics'

describe('createTrackingMetricsSampler', () => {
  it('computes processing FPS and average hand/pose inference times', () => {
    const sampler = createTrackingMetricsSampler({ maxSamples: 10 })

    // 4 frames spaced 50ms apart -> 20 FPS
    sampler.recordProcessedFrame({ nowMs: 1000, handInferenceMs: 6, poseInferenceMs: 10 })
    sampler.recordProcessedFrame({ nowMs: 1050, handInferenceMs: 8, poseInferenceMs: null })
    sampler.recordProcessedFrame({ nowMs: 1100, handInferenceMs: 10, poseInferenceMs: 14 })
    sampler.recordProcessedFrame({ nowMs: 1150, handInferenceMs: 8, poseInferenceMs: null })
    sampler.recordSkippedFrame()
    sampler.recordSkippedFrame()

    expect(sampler.getSnapshot()).toEqual({
      processingFps: 20,
      avgHandInferenceMs: 8,
      avgPoseInferenceMs: 12,
      processedFrames: 4,
      skippedFrames: 2,
      poseRuns: 2,
    })
  })

  it('keeps samples bounded to maxSamples', () => {
    const sampler = createTrackingMetricsSampler({ maxSamples: 3 })

    // Old slow sample at 0ms should be evicted once 4th sample arrives
    sampler.recordProcessedFrame({ nowMs: 0, handInferenceMs: 100 })
    sampler.recordProcessedFrame({ nowMs: 1000, handInferenceMs: 4 })
    sampler.recordProcessedFrame({ nowMs: 1020, handInferenceMs: 6 })
    sampler.recordProcessedFrame({ nowMs: 1040, handInferenceMs: 8 })

    const snapshot = sampler.getSnapshot()
    expect(snapshot.avgHandInferenceMs).toBe(6)
    expect(snapshot.processingFps).toBe(50)
    expect(snapshot.processedFrames).toBe(4)
  })

  it('logs performance samples only once per interval without logging landmarks', () => {
    const onLogSample = vi.fn()
    const sampler = createTrackingMetricsSampler({
      logIntervalMs: 5000,
      onLogSample,
    })

    // Does not log before any frames are processed
    expect(sampler.maybeLogSample(1000)).toBeNull()
    expect(onLogSample).not.toHaveBeenCalled()

    sampler.recordProcessedFrame({ nowMs: 1000, handInferenceMs: 7.5 })
    sampler.maybeLogSample(1000)
    sampler.maybeLogSample(3000)
    sampler.maybeLogSample(5999)
    expect(onLogSample).toHaveBeenCalledTimes(1)

    sampler.maybeLogSample(6000)
    expect(onLogSample).toHaveBeenCalledTimes(2)
    expect(onLogSample).toHaveBeenLastCalledWith('tracking.performance.sample', {
      processingFps: 0,
      avgHandInferenceMs: 7.5,
      avgPoseInferenceMs: 0,
      processedFrames: 1,
      skippedFrames: 0,
      poseRuns: 0,
    })
  })

  it('resets all counters and windows cleanly', () => {
    const sampler = createTrackingMetricsSampler()
    sampler.recordProcessedFrame({ nowMs: 100, handInferenceMs: 5, poseInferenceMs: 9 })
    sampler.recordSkippedFrame()

    sampler.reset()

    expect(sampler.getSnapshot()).toEqual({
      processingFps: 0,
      avgHandInferenceMs: 0,
      avgPoseInferenceMs: 0,
      processedFrames: 0,
      skippedFrames: 0,
      poseRuns: 0,
    })
  })
})
