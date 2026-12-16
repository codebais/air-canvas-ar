import {
  clampStrokeWidth,
  DEFAULT_STROKE_COLOR,
  DEFAULT_STROKE_WIDTH,
  sanitizeStrokeColor,
  type StrokePath,
} from './strokeRenderer'
import type { Point2D } from './videoGeometry'

export interface ActiveStrokeBuffer {
  id: string
  color: string
  width: number
  points: Point2D[]
}

export interface StrokeStyleOptions {
  color?: string
  width?: number
}

export interface ClearStrokeSessionResult {
  clearedCompletedCount: number
  hadActiveStroke: boolean
}

export const SYNTHETIC_BUFFER_POINTS: readonly Point2D[] = [
  { x: 0.2, y: 0.3 },
  { x: 0.35, y: 0.55 },
  { x: 0.5, y: 0.3 },
  { x: 0.65, y: 0.6 },
  { x: 0.8, y: 0.35 },
]

export function createStrokeId(sequenceNumber: number): string {
  return `stroke-${sequenceNumber}`
}

export function startActiveStroke(
  id: string,
  options: StrokeStyleOptions = {},
): ActiveStrokeBuffer {
  return {
    id,
    color: sanitizeStrokeColor(options.color ?? DEFAULT_STROKE_COLOR),
    width: clampStrokeWidth(options.width ?? DEFAULT_STROKE_WIDTH),
    points: [],
  }
}

export function appendPointToBuffer(
  buffer: ActiveStrokeBuffer | null,
  point: Point2D,
): boolean {
  if (!buffer) {
    return false
  }

  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    return false
  }

  // Store a fresh point object so caller mutations never leak into the buffer.
  buffer.points.push({ x: point.x, y: point.y })
  return true
}

export function cloneActiveStrokeSnapshot(
  buffer: ActiveStrokeBuffer | null,
): StrokePath | null {
  if (!buffer || buffer.points.length === 0) {
    return null
  }

  return {
    id: buffer.id,
    color: buffer.color,
    width: buffer.width,
    points: buffer.points.map((point) => ({ x: point.x, y: point.y })),
  }
}

export function finalizeActiveStroke(
  buffer: ActiveStrokeBuffer | null,
): StrokePath | null {
  return cloneActiveStrokeSnapshot(buffer)
}

export function createStrokeSession() {
  let nextStrokeNumber = 1
  let activeStroke: ActiveStrokeBuffer | null = null
  let completedStrokes: StrokePath[] = []

  const finalizeStroke = (): StrokePath | null => {
    const finalized = finalizeActiveStroke(activeStroke)
    activeStroke = null

    if (!finalized) {
      return null
    }

    completedStrokes = [...completedStrokes, finalized]
    return finalized
  }

  const beginStroke = (options: StrokeStyleOptions = {}): ActiveStrokeBuffer => {
    if (activeStroke) {
      finalizeStroke()
    }

    const id = createStrokeId(nextStrokeNumber)
    nextStrokeNumber += 1
    activeStroke = startActiveStroke(id, options)
    return activeStroke
  }

  const appendPoint = (point: Point2D): boolean => {
    return appendPointToBuffer(activeStroke, point)
  }

  const getActiveStroke = (): StrokePath | null => {
    return cloneActiveStrokeSnapshot(activeStroke)
  }

  const getCompletedStrokes = (): readonly StrokePath[] => {
    return completedStrokes
  }

  const getAllDrawableStrokes = (): StrokePath[] => {
    const activeSnapshot = cloneActiveStrokeSnapshot(activeStroke)
    return activeSnapshot ? [...completedStrokes, activeSnapshot] : [...completedStrokes]
  }

  const clearAll = (): ClearStrokeSessionResult => {
    const result: ClearStrokeSessionResult = {
      clearedCompletedCount: completedStrokes.length,
      hadActiveStroke: activeStroke !== null,
    }
    activeStroke = null
    completedStrokes = []
    nextStrokeNumber = 1
    return result
  }

  return {
    beginStroke,
    appendPoint,
    finalizeStroke,
    getActiveStroke,
    getCompletedStrokes,
    getAllDrawableStrokes,
    clearAll,
  }
}
