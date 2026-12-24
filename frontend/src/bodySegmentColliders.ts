import type { PoseBodyLandmarks } from './poseLandmarks'
import { mapNormalizedPointToStage, type Point2D, type Size2D } from './videoGeometry'

export const MIN_BODY_SEGMENT_LENGTH_PX = 8

export type BodySegmentId =
  | 'shoulder-line'
  | 'left-upper-arm'
  | 'left-forearm'
  | 'right-upper-arm'
  | 'right-forearm'

export interface BodySegmentWidthBounds {
  min: number
  max: number
  lengthRatio: number
}

export const BODY_SEGMENT_WIDTH_BOUNDS: Record<
  BodySegmentId,
  BodySegmentWidthBounds
> = {
  'shoulder-line': { min: 14, max: 38, lengthRatio: 0.16 },
  'left-upper-arm': { min: 12, max: 34, lengthRatio: 0.22 },
  'right-upper-arm': { min: 12, max: 34, lengthRatio: 0.22 },
  'left-forearm': { min: 10, max: 28, lengthRatio: 0.18 },
  'right-forearm': { min: 10, max: 28, lengthRatio: 0.18 },
}

export interface BodySegmentColliderSpec {
  id: BodySegmentId
  x: number
  y: number
  length: number
  thickness: number
  angle: number
  start: Point2D
  end: Point2D
}

export function clampSegmentThickness(
  rawThickness: number,
  bounds: BodySegmentWidthBounds,
): number {
  if (!Number.isFinite(rawThickness) || rawThickness <= 0) {
    return bounds.min
  }

  return Math.min(bounds.max, Math.max(bounds.min, rawThickness))
}

export function computeBodySegmentProxy(
  id: BodySegmentId,
  start: Point2D,
  end: Point2D,
  minLengthPx = MIN_BODY_SEGMENT_LENGTH_PX,
): BodySegmentColliderSpec | null {
  if (
    !Number.isFinite(start.x) ||
    !Number.isFinite(start.y) ||
    !Number.isFinite(end.x) ||
    !Number.isFinite(end.y)
  ) {
    return null
  }

  const dx = end.x - start.x
  const dy = end.y - start.y
  const length = Math.hypot(dx, dy)
  const safeMinLength =
    Number.isFinite(minLengthPx) && minLengthPx > 0
      ? minLengthPx
      : MIN_BODY_SEGMENT_LENGTH_PX

  if (!Number.isFinite(length) || length < safeMinLength) {
    return null
  }

  const bounds = BODY_SEGMENT_WIDTH_BOUNDS[id]
  const thickness = clampSegmentThickness(length * bounds.lengthRatio, bounds)

  return {
    id,
    x: (start.x + end.x) / 2,
    y: (start.y + end.y) / 2,
    length,
    thickness,
    angle: Math.atan2(dy, dx),
    start: { x: start.x, y: start.y },
    end: { x: end.x, y: end.y },
  }
}

const UPPER_BODY_EDGE_DEFS: ReadonlyArray<{
  id: BodySegmentId
  from: keyof PoseBodyLandmarks
  to: keyof PoseBodyLandmarks
}> = [
  { id: 'shoulder-line', from: 'leftShoulder', to: 'rightShoulder' },
  { id: 'left-upper-arm', from: 'leftShoulder', to: 'leftElbow' },
  { id: 'left-forearm', from: 'leftElbow', to: 'leftWrist' },
  { id: 'right-upper-arm', from: 'rightShoulder', to: 'rightElbow' },
  { id: 'right-forearm', from: 'rightElbow', to: 'rightWrist' },
]

/**
 * Builds shoulder and arm segment colliders from confident upper-body landmarks.
 * Intentionally excludes torso/hip proxies.
 */
export function computeUpperBodySegmentsFromPose(
  pose: PoseBodyLandmarks | null | undefined,
  videoDimensions: Size2D | null,
  stageSize: Size2D,
): BodySegmentColliderSpec[] {
  if (!pose || !videoDimensions) {
    return []
  }

  if (
    !Number.isFinite(stageSize.width) ||
    !Number.isFinite(stageSize.height) ||
    stageSize.width <= 0 ||
    stageSize.height <= 0
  ) {
    return []
  }

  const mappedCache: Partial<Record<keyof PoseBodyLandmarks, Point2D | null>> =
    {}
  const resolvePoint = (key: keyof PoseBodyLandmarks): Point2D | null => {
    if (key in mappedCache) {
      return mappedCache[key] ?? null
    }
    const raw = pose[key]
    const mapped = raw
      ? mapNormalizedPointToStage(raw, videoDimensions, stageSize)
      : null
    mappedCache[key] = mapped
    return mapped
  }

  const segments: BodySegmentColliderSpec[] = []
  for (const def of UPPER_BODY_EDGE_DEFS) {
    const start = resolvePoint(def.from)
    const end = resolvePoint(def.to)
    if (!start || !end) {
      continue
    }

    const proxy = computeBodySegmentProxy(def.id, start, end)
    if (proxy) {
      segments.push(proxy)
    }
  }

  return segments
}
