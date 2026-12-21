import { clampStrokeWidth, filterFinitePoints } from './strokeRenderer'
import type { Point2D } from './videoGeometry'

export const MAX_SIMPLIFY_INPUT_POINTS = 1000
export const MIN_SIMPLIFY_TOLERANCE_PX = 1.5
export const MAX_SIMPLIFY_TOLERANCE_PX = 12
export const DEFAULT_TOLERANCE_WIDTH_RATIO = 0.25

export interface SimplifyPathOptions {
  brushWidth?: number
  tolerancePx?: number
  maxInputPoints?: number
}

export interface SimplifyPathResult {
  points: Point2D[]
  beforeCount: number
  boundedInputCount: number
  afterCount: number
  removedCount: number
  reductionPercent: number
  tolerancePx: number
  wasInputBounded: boolean
}

export function computeBrushSimplificationTolerance(
  brushWidth: number,
  widthRatio = DEFAULT_TOLERANCE_WIDTH_RATIO,
): number {
  const safeWidth = clampStrokeWidth(brushWidth)
  const safeRatio =
    Number.isFinite(widthRatio) && widthRatio > 0
      ? widthRatio
      : DEFAULT_TOLERANCE_WIDTH_RATIO

  const raw = safeWidth * safeRatio
  return Math.min(
    MAX_SIMPLIFY_TOLERANCE_PX,
    Math.max(MIN_SIMPLIFY_TOLERANCE_PX, raw),
  )
}

/**
 * Computes shortest Euclidean distance from a point to a finite line segment [a, b].
 */
export function pointToSegmentDistance(
  point: Point2D,
  segmentStart: Point2D,
  segmentEnd: Point2D,
): number {
  if (
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y) ||
    !Number.isFinite(segmentStart.x) ||
    !Number.isFinite(segmentStart.y) ||
    !Number.isFinite(segmentEnd.x) ||
    !Number.isFinite(segmentEnd.y)
  ) {
    return Number.NaN
  }

  const dx = segmentEnd.x - segmentStart.x
  const dy = segmentEnd.y - segmentStart.y
  const lengthSq = dx * dx + dy * dy

  if (lengthSq === 0) {
    return Math.hypot(point.x - segmentStart.x, point.y - segmentStart.y)
  }

  const projection =
    ((point.x - segmentStart.x) * dx + (point.y - segmentStart.y) * dy) /
    lengthSq
  const clampedT = Math.max(0, Math.min(1, projection))
  const closestX = segmentStart.x + clampedT * dx
  const closestY = segmentStart.y + clampedT * dy

  return Math.hypot(point.x - closestX, point.y - closestY)
}

export function capPointsPreservingEndpoints(
  points: readonly Point2D[],
  maxPoints: number,
): { points: Point2D[]; wasBounded: boolean } {
  if (points.length <= maxPoints) {
    return {
      points: points.map((p) => ({ x: p.x, y: p.y })),
      wasBounded: false,
    }
  }

  const sampled: Point2D[] = []
  const lastIndex = points.length - 1
  const step = lastIndex / (maxPoints - 1)

  for (let i = 0; i < maxPoints - 1; i += 1) {
    const src = points[Math.round(i * step)]
    sampled.push({ x: src.x, y: src.y })
  }

  // Always preserve the exact closing endpoint.
  const end = points[lastIndex]
  sampled.push({ x: end.x, y: end.y })

  return {
    points: sampled,
    wasBounded: true,
  }
}

function markRdpKeptIndices(
  points: readonly Point2D[],
  startIndex: number,
  endIndex: number,
  tolerancePx: number,
  keep: Uint8Array,
): void {
  if (endIndex - startIndex <= 1) {
    return
  }

  const startPoint = points[startIndex]
  const endPoint = points[endIndex]

  let maxDistance = -1
  let furthestIndex = -1

  for (let i = startIndex + 1; i < endIndex; i += 1) {
    const distance = pointToSegmentDistance(points[i], startPoint, endPoint)
    if (distance > maxDistance) {
      maxDistance = distance
      furthestIndex = i
    }
  }

  if (furthestIndex !== -1 && maxDistance > tolerancePx) {
    keep[furthestIndex] = 1
    markRdpKeptIndices(points, startIndex, furthestIndex, tolerancePx, keep)
    markRdpKeptIndices(points, furthestIndex, endIndex, tolerancePx, keep)
  }
}

/**
 * Simplifies an open polyline with Ramer-Douglas-Peucker while bounding input size.
 * Naive RDP runs O(n log n) on average and O(n^2) worst-case when splits are 1 vs n-1.
 */
export function simplifyPolylineRdp(
  rawPoints: readonly Point2D[],
  options: SimplifyPathOptions = {},
): SimplifyPathResult {
  const finitePoints = filterFinitePoints(rawPoints)
  const beforeCount = finitePoints.length

  const tolerancePx =
    options.tolerancePx !== undefined &&
    Number.isFinite(options.tolerancePx) &&
    options.tolerancePx >= 0
      ? options.tolerancePx
      : computeBrushSimplificationTolerance(options.brushWidth ?? 10)

  const maxInputPoints =
    options.maxInputPoints !== undefined &&
    Number.isFinite(options.maxInputPoints) &&
    options.maxInputPoints >= 2
      ? Math.round(options.maxInputPoints)
      : MAX_SIMPLIFY_INPUT_POINTS

  if (beforeCount === 0) {
    return {
      points: [],
      beforeCount: 0,
      boundedInputCount: 0,
      afterCount: 0,
      removedCount: 0,
      reductionPercent: 0,
      tolerancePx,
      wasInputBounded: false,
    }
  }

  if (beforeCount <= 2) {
    return {
      points: finitePoints.map((p) => ({ x: p.x, y: p.y })),
      beforeCount,
      boundedInputCount: beforeCount,
      afterCount: beforeCount,
      removedCount: 0,
      reductionPercent: 0,
      tolerancePx,
      wasInputBounded: false,
    }
  }

  const { points: boundedPoints, wasBounded } = capPointsPreservingEndpoints(
    finitePoints,
    maxInputPoints,
  )

  const keep = new Uint8Array(boundedPoints.length)
  keep[0] = 1
  keep[boundedPoints.length - 1] = 1

  markRdpKeptIndices(
    boundedPoints,
    0,
    boundedPoints.length - 1,
    tolerancePx,
    keep,
  )

  const simplified: Point2D[] = []
  for (let i = 0; i < boundedPoints.length; i += 1) {
    if (keep[i] === 1) {
      simplified.push({ x: boundedPoints[i].x, y: boundedPoints[i].y })
    }
  }

  const afterCount = simplified.length
  const removedCount = beforeCount - afterCount
  const reductionPercent = Math.round((removedCount / beforeCount) * 1000) / 10

  return {
    points: simplified,
    beforeCount,
    boundedInputCount: boundedPoints.length,
    afterCount,
    removedCount,
    reductionPercent,
    tolerancePx,
    wasInputBounded: wasBounded,
  }
}
