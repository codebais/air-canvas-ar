import type { HandLandmarkerResult } from './handTracker'
import type { Point2D } from './videoGeometry'

export const HAND_LANDMARK_COUNT = 21
export const THUMB_TIP_INDEX = 4
export const INDEX_FINGER_TIP_INDEX = 8
export const DEFAULT_HAND_INDEX = 0

export interface TrackedHand {
  landmarks: Point2D[]
  thumbTip: Point2D
  indexTip: Point2D
  handedness: string
  confidence: number | null
}

export interface HandTrackingFrame {
  hand: TrackedHand | null
  hasHand: boolean
}

export const EMPTY_HAND_TRACKING_FRAME: HandTrackingFrame = {
  hand: null,
  hasHand: false,
}

function isValidPoint(point: { x: number; y: number } | undefined): point is Point2D {
  return (
    point !== undefined &&
    Number.isFinite(point.x) &&
    Number.isFinite(point.y)
  )
}

export function extractHandTrackingFrame(
  result: HandLandmarkerResult | null | undefined,
  handIndex = DEFAULT_HAND_INDEX,
): HandTrackingFrame {
  if (!result || !Number.isInteger(handIndex) || handIndex < 0) {
    return EMPTY_HAND_TRACKING_FRAME
  }

  const rawLandmarks = result.landmarks?.[handIndex]
  if (!rawLandmarks || rawLandmarks.length < HAND_LANDMARK_COUNT) {
    return EMPTY_HAND_TRACKING_FRAME
  }

  const landmarks: Point2D[] = []
  for (let i = 0; i < HAND_LANDMARK_COUNT; i += 1) {
    const point = rawLandmarks[i]
    if (!isValidPoint(point)) {
      return EMPTY_HAND_TRACKING_FRAME
    }
    landmarks.push({ x: point.x, y: point.y })
  }

  const topCategory = result.handedness?.[handIndex]?.[0]
  const handedness = topCategory?.categoryName || 'Unknown'
  const confidence =
    topCategory && Number.isFinite(topCategory.score) ? topCategory.score : null

  return {
    hand: {
      landmarks,
      thumbTip: landmarks[THUMB_TIP_INDEX],
      indexTip: landmarks[INDEX_FINGER_TIP_INDEX],
      handedness,
      confidence,
    },
    hasHand: true,
  }
}
