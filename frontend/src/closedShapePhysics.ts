import Matter from 'matter-js'
import { simplifyPolylineRdp } from './pathSimplifier'
import {
  createOpenStrokeCompoundBody,
  type OpenStrokeCompoundBody,
  type OpenStrokeCompoundOptions,
} from './strokePhysicsBody'
import {
  clampStrokeWidth,
  filterFinitePoints,
  sanitizeStrokeColor,
  scaleStrokeToStage,
  type StrokePath,
} from './strokeRenderer'
import type { Point2D, Size2D } from './videoGeometry'

export const DEFAULT_CLOSURE_TOLERANCE_PX = 24
export const MIN_POLYGON_AREA_PX2 = 100
export const MAX_POLYGON_VERTICES = 64
const COLLINEAR_EPSILON = 1e-3

export type ShapeClassification =
  | 'convex-polygon'
  | 'concave-fallback'
  | 'self-intersecting-fallback'
  | 'degenerate-fallback'
  | 'open-stroke'

export type PolygonWinding = 'cw' | 'ccw' | 'none'

export interface ClosedShapeAnalysis {
  isClosed: boolean
  classification: ShapeClassification
  ring: Point2D[]
  signedArea: number
  absArea: number
  winding: PolygonWinding
  isConvex: boolean
  hasSelfIntersection: boolean
}

export interface ClosedShapeBodyOptions extends OpenStrokeCompoundOptions {
  closureTolerancePx?: number
  minAreaPx2?: number
}

export type StrokePhysicsBuildResult =
  | {
      kind: 'polygon'
      strokeId: string
      color: string
      width: number
      body: Matter.Body
      localVertices: Point2D[]
      rawVertexCount: number
      simplifiedVertexCount: number
      analysis: ClosedShapeAnalysis
    }
  | {
      kind: 'compound'
      strokeId: string
      color: string
      width: number
      compound: OpenStrokeCompoundBody
      analysis: ClosedShapeAnalysis
    }

export function computeClosureTolerancePx(
  brushWidth: number,
  customTolerancePx?: number,
): number {
  if (
    customTolerancePx !== undefined &&
    Number.isFinite(customTolerancePx) &&
    customTolerancePx >= 0
  ) {
    return customTolerancePx
  }

  return Math.max(DEFAULT_CLOSURE_TOLERANCE_PX, clampStrokeWidth(brushWidth) * 2)
}

/**
 * Shoelace formula: positive in screen space (Y-down) indicates clockwise winding.
 */
export function computePolygonSignedArea(vertices: readonly Point2D[]): number {
  if (vertices.length < 3) {
    return 0
  }

  let twiceArea = 0
  for (let i = 0; i < vertices.length; i += 1) {
    const a = vertices[i]
    const b = vertices[(i + 1) % vertices.length]
    twiceArea += a.x * b.y - b.x * a.y
  }

  return twiceArea / 2
}

function crossProduct(o: Point2D, a: Point2D, b: Point2D): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
}

function pointOnBoundingBox(p: Point2D, a: Point2D, b: Point2D): boolean {
  return (
    p.x <= Math.max(a.x, b.x) + COLLINEAR_EPSILON &&
    p.x >= Math.min(a.x, b.x) - COLLINEAR_EPSILON &&
    p.y <= Math.max(a.y, b.y) + COLLINEAR_EPSILON &&
    p.y >= Math.min(a.y, b.y) - COLLINEAR_EPSILON
  )
}

function segmentsIntersect(
  a1: Point2D,
  a2: Point2D,
  b1: Point2D,
  b2: Point2D,
): boolean {
  const d1 = crossProduct(a1, a2, b1)
  const d2 = crossProduct(a1, a2, b2)
  const d3 = crossProduct(b1, b2, a1)
  const d4 = crossProduct(b1, b2, a2)

  if (
    ((d1 > COLLINEAR_EPSILON && d2 < -COLLINEAR_EPSILON) ||
      (d1 < -COLLINEAR_EPSILON && d2 > COLLINEAR_EPSILON)) &&
    ((d3 > COLLINEAR_EPSILON && d4 < -COLLINEAR_EPSILON) ||
      (d3 < -COLLINEAR_EPSILON && d4 > COLLINEAR_EPSILON))
  ) {
    return true
  }

  if (Math.abs(d1) <= COLLINEAR_EPSILON && pointOnBoundingBox(b1, a1, a2)) {
    return true
  }
  if (Math.abs(d2) <= COLLINEAR_EPSILON && pointOnBoundingBox(b2, a1, a2)) {
    return true
  }
  if (Math.abs(d3) <= COLLINEAR_EPSILON && pointOnBoundingBox(a1, b1, b2)) {
    return true
  }
  if (Math.abs(d4) <= COLLINEAR_EPSILON && pointOnBoundingBox(a2, b1, b2)) {
    return true
  }

  return false
}

export function hasPolygonSelfIntersection(vertices: readonly Point2D[]): boolean {
  const n = vertices.length
  if (n < 4) {
    return false
  }

  for (let i = 0; i < n; i += 1) {
    const a1 = vertices[i]
    const a2 = vertices[(i + 1) % n]

    for (let j = i + 1; j < n; j += 1) {
      // Adjacent edges share a vertex and always meet there cleanly.
      const isAdjacent = j === i || j === (i + 1) % n || (i === 0 && j === n - 1)
      if (isAdjacent) {
        continue
      }

      const b1 = vertices[j]
      const b2 = vertices[(j + 1) % n]
      if (segmentsIntersect(a1, a2, b1, b2)) {
        return true
      }
    }
  }

  return false
}

export function isPolygonConvex(vertices: readonly Point2D[]): boolean {
  const n = vertices.length
  if (n < 3) {
    return false
  }

  let turnSign = 0
  for (let i = 0; i < n; i += 1) {
    const p0 = vertices[i]
    const p1 = vertices[(i + 1) % n]
    const p2 = vertices[(i + 2) % n]
    const cross = crossProduct(p0, p1, p2)

    if (Math.abs(cross) <= COLLINEAR_EPSILON) {
      continue
    }

    const currentSign = cross > 0 ? 1 : -1
    if (turnSign === 0) {
      turnSign = currentSign
    } else if (turnSign !== currentSign) {
      return false
    }
  }

  return turnSign !== 0
}

function dedupeRingVertices(
  points: readonly Point2D[],
  minSpacingPx = 1,
): Point2D[] {
  const ring: Point2D[] = []
  for (const point of points) {
    const prev = ring[ring.length - 1]
    if (!prev || Math.hypot(point.x - prev.x, point.y - prev.y) >= minSpacingPx) {
      ring.push({ x: point.x, y: point.y })
    }
  }

  // Remove closing duplicate if tail landed right on the first vertex.
  while (
    ring.length > 2 &&
    Math.hypot(
      ring[ring.length - 1].x - ring[0].x,
      ring[ring.length - 1].y - ring[0].y,
    ) < minSpacingPx
  ) {
    ring.pop()
  }

  return ring
}

export function analyzeClosedStrokeShape(
  rawPoints: readonly Point2D[],
  brushWidth: number,
  options: ClosedShapeBodyOptions = {},
): ClosedShapeAnalysis {
  const finite = filterFinitePoints(rawPoints)
  if (finite.length < 3) {
    return {
      isClosed: false,
      classification: 'open-stroke',
      ring: [],
      signedArea: 0,
      absArea: 0,
      winding: 'none',
      isConvex: false,
      hasSelfIntersection: false,
    }
  }

  const closureTolerance = computeClosureTolerancePx(
    brushWidth,
    options.closureTolerancePx,
  )
  const minAreaPx2 =
    options.minAreaPx2 !== undefined &&
    Number.isFinite(options.minAreaPx2) &&
    options.minAreaPx2 > 0
      ? options.minAreaPx2
      : MIN_POLYGON_AREA_PX2

  const simplified = simplifyPolylineRdp(finite, {
    brushWidth,
    tolerancePx: options.simplificationTolerancePx,
    maxInputPoints: options.maxSimplifyInputPoints,
  }).points

  if (simplified.length < 3) {
    return {
      isClosed: false,
      classification: 'open-stroke',
      ring: [],
      signedArea: 0,
      absArea: 0,
      winding: 'none',
      isConvex: false,
      hasSelfIntersection: false,
    }
  }

  const first = simplified[0]
  const last = simplified[simplified.length - 1]
  const gapPx = Math.hypot(last.x - first.x, last.y - first.y)

  if (gapPx > closureTolerance) {
    return {
      isClosed: false,
      classification: 'open-stroke',
      ring: [],
      signedArea: 0,
      absArea: 0,
      winding: 'none',
      isConvex: false,
      hasSelfIntersection: false,
    }
  }

  // Strip the nearly-overlapping closing vertex so edge count equals corner count.
  const withoutClosingTail =
    gapPx <= closureTolerance ? simplified.slice(0, -1) : simplified
  const ring = dedupeRingVertices(
    withoutClosingTail.length >= 3 ? withoutClosingTail : simplified,
  )

  if (ring.length < 3 || ring.length > MAX_POLYGON_VERTICES) {
    return {
      isClosed: true,
      classification: 'degenerate-fallback',
      ring,
      signedArea: 0,
      absArea: 0,
      winding: 'none',
      isConvex: false,
      hasSelfIntersection: false,
    }
  }

  const signedArea = computePolygonSignedArea(ring)
  const absArea = Math.abs(signedArea)
  const winding: PolygonWinding =
    signedArea > 0 ? 'cw' : signedArea < 0 ? 'ccw' : 'none'

  // Check edge crossings before area cutoff so symmetric figure-8 loops report self-intersection.
  const selfIntersects = hasPolygonSelfIntersection(ring)
  if (selfIntersects) {
    return {
      isClosed: true,
      classification: 'self-intersecting-fallback',
      ring,
      signedArea,
      absArea,
      winding,
      isConvex: false,
      hasSelfIntersection: true,
    }
  }

  if (absArea < minAreaPx2) {
    return {
      isClosed: true,
      classification: 'degenerate-fallback',
      ring,
      signedArea,
      absArea,
      winding,
      isConvex: false,
      hasSelfIntersection: false,
    }
  }

  const convex = isPolygonConvex(ring)
  return {
    isClosed: true,
    classification: convex ? 'convex-polygon' : 'concave-fallback',
    ring,
    signedArea,
    absArea,
    winding,
    isConvex: convex,
    hasSelfIntersection: false,
  }
}

export function createStrokePhysicsBody(
  pixelStroke: StrokePath,
  options: ClosedShapeBodyOptions = {},
): StrokePhysicsBuildResult | null {
  const color = sanitizeStrokeColor(pixelStroke.color)
  const width = clampStrokeWidth(pixelStroke.width)
  const analysis = analyzeClosedStrokeShape(pixelStroke.points, width, options)

  if (analysis.classification === 'convex-polygon') {
    const centre = Matter.Vertices.centre(analysis.ring)
    const polygonBody = Matter.Bodies.fromVertices(
      centre.x,
      centre.y,
      [analysis.ring.map((p) => ({ x: p.x, y: p.y }))],
      {
        restitution: options.restitution ?? 0.38,
        friction: options.friction ?? 0.25,
        frictionAir: options.frictionAir ?? 0.006,
        label: `stroke-polygon-${pixelStroke.id}`,
      },
    )

    if (
      polygonBody &&
      polygonBody.vertices.length >= 3 &&
      Number.isFinite(polygonBody.position.x) &&
      Number.isFinite(polygonBody.position.y) &&
      Number.isFinite(polygonBody.mass) &&
      polygonBody.mass > 0 &&
      Number.isFinite(polygonBody.inertia)
    ) {
      const localVertices = polygonBody.vertices.map((vertex) => ({
        x: vertex.x - polygonBody.position.x,
        y: vertex.y - polygonBody.position.y,
      }))

      return {
        kind: 'polygon',
        strokeId: pixelStroke.id,
        color,
        width,
        body: polygonBody,
        localVertices,
        rawVertexCount: pixelStroke.points.length,
        simplifiedVertexCount: analysis.ring.length,
        analysis,
      }
    }
  }

  // Open paths, concave loops, self-intersecting strokes, or invalid polygons fall back cleanly.
  const compound = createOpenStrokeCompoundBody(pixelStroke, options)
  if (!compound) {
    return null
  }

  return {
    kind: 'compound',
    strokeId: pixelStroke.id,
    color,
    width,
    compound,
    analysis,
  }
}

export function createNormalizedStrokePhysicsBody(
  normalizedStroke: StrokePath,
  stageSize: Size2D,
  options: ClosedShapeBodyOptions = {},
): StrokePhysicsBuildResult | null {
  const scaled = scaleStrokeToStage(normalizedStroke, stageSize)
  if (!scaled) {
    return null
  }

  return createStrokePhysicsBody(scaled, options)
}
