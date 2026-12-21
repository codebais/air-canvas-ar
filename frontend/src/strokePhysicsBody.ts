import Matter from 'matter-js'
import {
  capPointsPreservingEndpoints,
  computeBrushSimplificationTolerance,
  simplifyPolylineRdp,
} from './pathSimplifier'
import {
  clampStrokeWidth,
  filterFinitePoints,
  sanitizeStrokeColor,
  scaleStrokeToStage,
  type StrokePath,
} from './strokeRenderer'
import type { Point2D, Size2D } from './videoGeometry'

export const MIN_SEGMENT_LENGTH_PX = 1
export const MAX_SEGMENTS_PER_COMPOUND = 64

export interface StrokeSegmentSpec {
  start: Point2D
  end: Point2D
  midpoint: Point2D
  length: number
  thickness: number
  angle: number
}

export interface OpenStrokeCompoundOptions {
  includeCaps?: boolean
  minSegmentLengthPx?: number
  maxSegments?: number
  simplify?: boolean
  simplificationTolerancePx?: number
  maxSimplifyInputPoints?: number
  restitution?: number
  friction?: number
  frictionAir?: number
}

export interface CompoundSubPart {
  body: Matter.Body
  kind: 'circle' | 'rectangle'
  width?: number
  height?: number
  radius?: number
}

export interface OpenStrokeCompoundBody {
  strokeId: string
  color: string
  width: number
  body: Matter.Body
  segments: readonly StrokeSegmentSpec[]
  parts: readonly CompoundSubPart[]
  capCount: number
  rawVertexCount: number
  simplifiedVertexCount: number
  tolerancePx: number
}

function isFinitePoint(point: Point2D): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y)
}

export function computeSegmentSpec(
  start: Point2D,
  end: Point2D,
  thickness: number,
  minLengthPx = MIN_SEGMENT_LENGTH_PX,
): StrokeSegmentSpec | null {
  if (!isFinitePoint(start) || !isFinitePoint(end)) {
    return null
  }

  const safeMinLength =
    Number.isFinite(minLengthPx) && minLengthPx > 0
      ? minLengthPx
      : MIN_SEGMENT_LENGTH_PX

  const dx = end.x - start.x
  const dy = end.y - start.y
  const length = Math.hypot(dx, dy)

  if (!Number.isFinite(length) || length < safeMinLength) {
    return null
  }

  return {
    start: { x: start.x, y: start.y },
    end: { x: end.x, y: end.y },
    midpoint: {
      x: (start.x + end.x) / 2,
      y: (start.y + end.y) / 2,
    },
    length,
    thickness: clampStrokeWidth(thickness),
    angle: Math.atan2(dy, dx),
  }
}

export function extractValidStrokeSegments(
  points: readonly Point2D[],
  thickness: number,
  minSegmentLengthPx = MIN_SEGMENT_LENGTH_PX,
): StrokeSegmentSpec[] {
  const finitePoints = filterFinitePoints(points)
  if (finitePoints.length < 2) {
    return []
  }

  const safeThickness = clampStrokeWidth(thickness)
  const segments: StrokeSegmentSpec[] = []
  let anchor = finitePoints[0]

  // Advance the anchor only on non-degenerate steps so micro-jitter bridges cleanly.
  for (let i = 1; i < finitePoints.length; i += 1) {
    const candidate = finitePoints[i]
    const spec = computeSegmentSpec(
      anchor,
      candidate,
      safeThickness,
      minSegmentLengthPx,
    )
    if (!spec) {
      continue
    }

    segments.push(spec)
    anchor = candidate
  }

  return segments
}

export function createOpenStrokeCompoundBody(
  pixelStroke: StrokePath,
  options: OpenStrokeCompoundOptions = {},
): OpenStrokeCompoundBody | null {
  const color = sanitizeStrokeColor(pixelStroke.color)
  const width = clampStrokeWidth(pixelStroke.width)
  const includeCaps = options.includeCaps ?? true
  const minSegmentLengthPx =
    options.minSegmentLengthPx ?? MIN_SEGMENT_LENGTH_PX
  const maxSegments =
    options.maxSegments !== undefined &&
    Number.isFinite(options.maxSegments) &&
    options.maxSegments >= 1
      ? Math.floor(options.maxSegments)
      : MAX_SEGMENTS_PER_COMPOUND
  const shouldSimplify = options.simplify ?? true

  let candidatePoints: readonly Point2D[]
  let rawVertexCount: number
  let simplifiedVertexCount: number
  let tolerancePx: number

  if (shouldSimplify) {
    const simplified = simplifyPolylineRdp(pixelStroke.points, {
      brushWidth: width,
      tolerancePx:
        options.simplificationTolerancePx ??
        computeBrushSimplificationTolerance(width),
      maxInputPoints: options.maxSimplifyInputPoints,
    })
    candidatePoints = simplified.points
    rawVertexCount = simplified.beforeCount
    simplifiedVertexCount = simplified.afterCount
    tolerancePx = simplified.tolerancePx
  } else {
    const filtered = filterFinitePoints(pixelStroke.points)
    candidatePoints = filtered
    rawVertexCount = filtered.length
    simplifiedVertexCount = filtered.length
    tolerancePx = 0
  }

  // Bound per-stroke vertex count before Matter body construction so dense zigzags stay fast.
  if (candidatePoints.length > maxSegments + 1) {
    candidatePoints = capPointsPreservingEndpoints(
      candidatePoints,
      maxSegments + 1,
    ).points
  }

  const extractedSegments = extractValidStrokeSegments(
    candidatePoints,
    width,
    minSegmentLengthPx,
  )
  const segments =
    extractedSegments.length > maxSegments
      ? extractedSegments.slice(0, maxSegments)
      : extractedSegments
  if (segments.length === 0) {
    return null
  }

  const parts: CompoundSubPart[] = []

  for (const seg of segments) {
    const rect = Matter.Bodies.rectangle(
      seg.midpoint.x,
      seg.midpoint.y,
      seg.length,
      seg.thickness,
      {
        angle: seg.angle,
        label: `stroke-seg-${pixelStroke.id}`,
      },
    )
    parts.push({
      body: rect,
      kind: 'rectangle',
      width: seg.length,
      height: seg.thickness,
    })
  }

  let capCount = 0
  if (includeCaps) {
    const capCenters: Point2D[] = [segments[0].start]
    for (const seg of segments) {
      capCenters.push(seg.end)
    }

    const capRadius = width / 2
    for (const center of capCenters) {
      const cap = Matter.Bodies.circle(center.x, center.y, capRadius, {
        label: `stroke-cap-${pixelStroke.id}`,
      })
      parts.push({
        body: cap,
        kind: 'circle',
        radius: capRadius,
      })
      capCount += 1
    }
  }

  const compoundBody = Matter.Body.create({
    parts: parts.map((item) => item.body),
    restitution: options.restitution ?? 0.35,
    friction: options.friction ?? 0.3,
    frictionAir: options.frictionAir ?? 0.006,
    label: `stroke-compound-${pixelStroke.id}`,
  })

  if (
    !Number.isFinite(compoundBody.position.x) ||
    !Number.isFinite(compoundBody.position.y) ||
    !Number.isFinite(compoundBody.mass) ||
    compoundBody.mass <= 0 ||
    !Number.isFinite(compoundBody.inertia)
  ) {
    return null
  }

  return {
    strokeId: pixelStroke.id,
    color,
    width,
    body: compoundBody,
    segments,
    parts,
    capCount,
    rawVertexCount,
    simplifiedVertexCount,
    tolerancePx,
  }
}

export function createNormalizedStrokeCompoundBody(
  normalizedStroke: StrokePath,
  stageSize: Size2D,
  options: OpenStrokeCompoundOptions = {},
): OpenStrokeCompoundBody | null {
  const scaled = scaleStrokeToStage(normalizedStroke, stageSize)
  if (!scaled) {
    return null
  }

  return createOpenStrokeCompoundBody(scaled, options)
}
