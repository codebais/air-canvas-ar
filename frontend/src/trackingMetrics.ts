import { logger, type StructuredLogEntry } from './logger'

export const DEFAULT_METRICS_WINDOW = 30
export const DEFAULT_SAMPLE_LOG_INTERVAL_MS = 5000

export interface TrackingMetricsOptions {
  maxSamples?: number
  logIntervalMs?: number
  onLogSample?: (event: string, context: Record<string, number>) => StructuredLogEntry | void
}

export interface FrameTimingSample {
  nowMs: number
  handInferenceMs: number
  poseInferenceMs?: number | null
}

export interface TrackingPerformanceSnapshot {
  processingFps: number
  avgHandInferenceMs: number
  avgPoseInferenceMs: number
  processedFrames: number
  skippedFrames: number
  poseRuns: number
}

function pushBounded(buffer: number[], value: number, maxSamples: number) {
  if (!Number.isFinite(value)) return
  buffer.push(value)
  if (buffer.length > maxSamples) {
    buffer.shift()
  }
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10
}

function average(values: number[]): number {
  if (values.length === 0) return 0
  let total = 0
  for (const value of values) {
    total += value
  }
  return roundOneDecimal(total / values.length)
}

function computeFps(timestamps: number[]): number {
  if (timestamps.length < 2) return 0
  const elapsedMs = timestamps[timestamps.length - 1] - timestamps[0]
  if (elapsedMs <= 0) return 0
  return roundOneDecimal(((timestamps.length - 1) / elapsedMs) * 1000)
}

export function createTrackingMetricsSampler(options: TrackingMetricsOptions = {}) {
  const maxSamples = Math.max(2, options.maxSamples ?? DEFAULT_METRICS_WINDOW)
  const logIntervalMs = Math.max(500, options.logIntervalMs ?? DEFAULT_SAMPLE_LOG_INTERVAL_MS)
  const logSample =
    options.onLogSample ?? ((event, context) => logger.info(event, context))

  const frameTimestamps: number[] = []
  const handDurations: number[] = []
  const poseDurations: number[] = []

  let processedFrames = 0
  let skippedFrames = 0
  let poseRuns = 0
  let lastLoggedMs = -1

  const recordProcessedFrame = ({
    nowMs,
    handInferenceMs,
    poseInferenceMs = null,
  }: FrameTimingSample) => {
    processedFrames += 1
    pushBounded(frameTimestamps, nowMs, maxSamples)
    pushBounded(handDurations, Math.max(0, handInferenceMs), maxSamples)

    if (poseInferenceMs !== null && Number.isFinite(poseInferenceMs)) {
      poseRuns += 1
      pushBounded(poseDurations, Math.max(0, poseInferenceMs), maxSamples)
    }
  }

  const recordSkippedFrame = () => {
    skippedFrames += 1
  }

  const getSnapshot = (): TrackingPerformanceSnapshot => ({
    processingFps: computeFps(frameTimestamps),
    avgHandInferenceMs: average(handDurations),
    avgPoseInferenceMs: average(poseDurations),
    processedFrames,
    skippedFrames,
    poseRuns,
  })

  const maybeLogSample = (nowMs: number) => {
    if (processedFrames === 0 || !Number.isFinite(nowMs)) {
      return null
    }

    if (lastLoggedMs >= 0 && nowMs - lastLoggedMs < logIntervalMs) {
      return null
    }

    lastLoggedMs = nowMs
    const snapshot = getSnapshot()
    return logSample('tracking.performance.sample', {
      processingFps: snapshot.processingFps,
      avgHandInferenceMs: snapshot.avgHandInferenceMs,
      avgPoseInferenceMs: snapshot.avgPoseInferenceMs,
      processedFrames: snapshot.processedFrames,
      skippedFrames: snapshot.skippedFrames,
      poseRuns: snapshot.poseRuns,
    })
  }

  const reset = () => {
    frameTimestamps.length = 0
    handDurations.length = 0
    poseDurations.length = 0
    processedFrames = 0
    skippedFrames = 0
    poseRuns = 0
    lastLoggedMs = -1
  }

  return {
    recordProcessedFrame,
    recordSkippedFrame,
    getSnapshot,
    maybeLogSample,
    reset,
  }
}
