import { HAND_LANDMARK_COUNT, type TrackedHand } from './handLandmarks'
import type { Point2D } from './videoGeometry'

export const WRIST_INDEX = 0
export const MIDDLE_MCP_INDEX = 9

export const DEFAULT_PINCH_START_RATIO = 0.35
export const DEFAULT_PINCH_RELEASE_RATIO = 0.5
export const MIN_HAND_SCALE = 1e-3

export type PinchPhase = 'open' | 'pinching' | 'lost'
export type PinchEvent = 'none' | 'start' | 'hold' | 'release' | 'lost'

export interface PinchThresholds {
  startRatio?: number
  releaseRatio?: number
  minHandScale?: number
}

export interface PinchMetrics {
  tipDistance: number
  handScale: number
  normalizedDistance: number
}

export interface PinchState {
  phase: PinchPhase
  event: PinchEvent
  metrics: PinchMetrics | null
}

export function distance2D(a: Point2D, b: Point2D): number {
  if (
    !Number.isFinite(a.x) ||
    !Number.isFinite(a.y) ||
    !Number.isFinite(b.x) ||
    !Number.isFinite(b.y)
  ) {
    return Number.NaN
  }

  return Math.hypot(a.x - b.x, a.y - b.y)
}

export function computeHandScale(hand: TrackedHand | null | undefined): number | null {
  if (!hand || hand.landmarks.length < HAND_LANDMARK_COUNT) {
    return null
  }

  const wrist = hand.landmarks[WRIST_INDEX]
  const middleMcp = hand.landmarks[MIDDLE_MCP_INDEX]
  if (!wrist || !middleMcp) {
    return null
  }

  const scale = distance2D(wrist, middleMcp)
  if (!Number.isFinite(scale)) {
    return null
  }

  return scale
}

export function computePinchMetrics(
  hand: TrackedHand | null | undefined,
  minHandScale = MIN_HAND_SCALE,
): PinchMetrics | null {
  if (!hand) {
    return null
  }

  const handScale = computeHandScale(hand)
  if (handScale === null || handScale < minHandScale) {
    return null
  }

  const tipDistance = distance2D(hand.thumbTip, hand.indexTip)
  if (!Number.isFinite(tipDistance)) {
    return null
  }

  return {
    tipDistance,
    handScale,
    normalizedDistance: tipDistance / handScale,
  }
}

export function nextPinchState(
  previousPhase: PinchPhase,
  hand: TrackedHand | null | undefined,
  thresholds: PinchThresholds = {},
): PinchState {
  const startRatio = thresholds.startRatio ?? DEFAULT_PINCH_START_RATIO
  const rawReleaseRatio = thresholds.releaseRatio ?? DEFAULT_PINCH_RELEASE_RATIO
  const releaseRatio = Math.max(startRatio, rawReleaseRatio)
  const minHandScale = thresholds.minHandScale ?? MIN_HAND_SCALE

  const metrics = computePinchMetrics(hand, minHandScale)
  if (!metrics) {
    return {
      phase: 'lost',
      event: previousPhase === 'pinching' ? 'lost' : 'none',
      metrics: null,
    }
  }

  const ratio = metrics.normalizedDistance

  if (previousPhase === 'pinching') {
    if (ratio >= releaseRatio) {
      return {
        phase: 'open',
        event: 'release',
        metrics,
      }
    }

    return {
      phase: 'pinching',
      event: 'hold',
      metrics,
    }
  }

  if (ratio <= startRatio) {
    return {
      phase: 'pinching',
      event: 'start',
      metrics,
    }
  }

  return {
    phase: 'open',
    event: 'none',
    metrics,
  }
}
