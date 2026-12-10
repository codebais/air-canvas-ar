import type { HandLandmarkerResult } from './handTracker'
import type { Point2D } from './videoGeometry'

export const HAND_LANDMARK_COUNT = 21
export const THUMB_TIP_INDEX = 4
export const INDEX_FINGER_TIP_INDEX = 8

export interface HandTipSample {
  thumbTip: Point2D
  indexTip: Point2D
  handedness: string
  confidence: number | null
}

function isValidPoint(point: { x: number; y: number } | undefined): point is Point2D {
  return (
    point !== undefined &&
    Number.isFinite(point.x) &&
    Number.isFinite(point.y)
  )
}

export function extractHandDebugSample(
  result: HandLandmarkerResult | null | undefined,
): HandTipSample | null {
  const landmarks = result?.landmarks[0]
  if (!landmarks || landmarks.length < HAND_LANDMARK_COUNT) {
    return null
  }

  const thumb = landmarks[THUMB_TIP_INDEX]
  const index = landmarks[INDEX_FINGER_TIP_INDEX]
  if (!isValidPoint(thumb) || !isValidPoint(index)) {
    return null
  }

  const topCategory = result.handedness?.[0]?.[0]
  const handedness = topCategory?.categoryName || 'Unknown'
  const confidence =
    topCategory && Number.isFinite(topCategory.score) ? topCategory.score : null

  return {
    thumbTip: { x: thumb.x, y: thumb.y },
    indexTip: { x: index.x, y: index.y },
    handedness,
    confidence,
  }
}
