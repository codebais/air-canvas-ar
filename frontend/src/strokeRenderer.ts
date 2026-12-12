import { prepareCanvas2D } from './canvas2d'
import type { Point2D, Size2D } from './videoGeometry'

export const DEFAULT_STROKE_COLOR = '#14b8a6'
export const DEFAULT_STROKE_WIDTH = 8
export const MIN_STROKE_WIDTH = 1
export const MAX_STROKE_WIDTH = 64

export interface StrokePath {
  id: string
  points: Point2D[]
  color: string
  width: number
}

export const SYNTHETIC_TEST_STROKES: readonly StrokePath[] = [
  {
    id: 'synthetic-zigzag',
    color: '#14b8a6',
    width: 12,
    points: [
      { x: 0.2, y: 0.3 },
      { x: 0.35, y: 0.65 },
      { x: 0.5, y: 0.28 },
      { x: 0.65, y: 0.65 },
      { x: 0.8, y: 0.32 },
    ],
  },
  {
    id: 'synthetic-dot',
    color: '#f97316',
    width: 14,
    points: [{ x: 0.5, y: 0.78 }],
  },
]

export function clampStrokeWidth(width: number): number {
  if (!Number.isFinite(width) || width <= 0) {
    return DEFAULT_STROKE_WIDTH
  }

  return Math.min(MAX_STROKE_WIDTH, Math.max(MIN_STROKE_WIDTH, width))
}

export function sanitizeStrokeColor(color: string): string {
  const trimmed = color.trim()
  return trimmed.length > 0 ? trimmed : DEFAULT_STROKE_COLOR
}

export function filterFinitePoints(points: readonly Point2D[]): Point2D[] {
  const valid: Point2D[] = []
  for (const point of points) {
    if (Number.isFinite(point.x) && Number.isFinite(point.y)) {
      valid.push({ x: point.x, y: point.y })
    }
  }
  return valid
}

export function scaleStrokeToStage(
  stroke: StrokePath,
  stageSize: Size2D,
): StrokePath | null {
  if (
    !Number.isFinite(stageSize.width) ||
    !Number.isFinite(stageSize.height) ||
    stageSize.width <= 0 ||
    stageSize.height <= 0
  ) {
    return null
  }

  const validPoints = filterFinitePoints(stroke.points)
  if (validPoints.length === 0) {
    return null
  }

  return {
    id: stroke.id,
    color: sanitizeStrokeColor(stroke.color),
    width: clampStrokeWidth(stroke.width),
    points: validPoints.map((point) => ({
      x: point.x * stageSize.width,
      y: point.y * stageSize.height,
    })),
  }
}

export function renderStrokePath(
  ctx: CanvasRenderingContext2D,
  stroke: StrokePath,
): boolean {
  const points = filterFinitePoints(stroke.points)
  if (points.length === 0) {
    return false
  }

  const color = sanitizeStrokeColor(stroke.color)
  const width = clampStrokeWidth(stroke.width)

  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  if (points.length === 1) {
    ctx.beginPath()
    ctx.arc(points[0].x, points[0].y, width / 2, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.fill()
    ctx.restore()
    return true
  }

  ctx.beginPath()
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.moveTo(points[0].x, points[0].y)

  for (let i = 1; i < points.length; i += 1) {
    ctx.lineTo(points[i].x, points[i].y)
  }

  ctx.stroke()
  ctx.restore()
  return true
}

export function renderArtworkStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: readonly StrokePath[],
  stageSize: Size2D,
): void {
  ctx.clearRect(0, 0, stageSize.width, stageSize.height)

  for (const stroke of strokes) {
    const scaled = scaleStrokeToStage(stroke, stageSize)
    if (!scaled) continue
    renderStrokePath(ctx, scaled)
  }
}

export function renderArtworkCanvas(
  canvas: HTMLCanvasElement,
  stageSize: Size2D,
  strokes: readonly StrokePath[],
): void {
  const ctx = prepareCanvas2D(canvas, stageSize)
  if (!ctx) return

  renderArtworkStrokes(ctx, strokes, stageSize)
}
