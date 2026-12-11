export const VIDEO_HAVE_CURRENT_DATA = 2
export const POSE_INFERENCE_INTERVAL_MS = 66

export interface VideoFrameCheckInput {
  readyState: number
  videoWidth: number
  videoHeight: number
  currentTime: number
  lastProcessedTime: number
}

export function shouldProcessVideoFrame(input: VideoFrameCheckInput): boolean {
  if (input.readyState < VIDEO_HAVE_CURRENT_DATA) {
    return false
  }

  if (input.videoWidth <= 0 || input.videoHeight <= 0) {
    return false
  }

  if (!Number.isFinite(input.currentTime) || input.currentTime < 0) {
    return false
  }

  return input.currentTime !== input.lastProcessedTime
}

export function getNextMonotonicTimestamp(
  nowMs: number,
  lastTimestampMs: number,
): number {
  const safeNow = Number.isFinite(nowMs) ? nowMs : 0
  if (safeNow > lastTimestampMs) {
    return safeNow
  }

  return lastTimestampMs + 1
}

export function shouldRunAtInterval(
  nowMs: number,
  lastRunMs: number,
  intervalMs: number,
): boolean {
  if (!Number.isFinite(nowMs) || !Number.isFinite(intervalMs) || intervalMs < 0) {
    return false
  }

  if (!Number.isFinite(lastRunMs) || lastRunMs < 0) {
    return true
  }

  return nowMs - lastRunMs >= intervalMs
}