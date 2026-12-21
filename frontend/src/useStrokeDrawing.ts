import { useCallback, useEffect, useRef, useState } from 'react'
import {
  appendPointToBuffer,
  cloneActiveStrokeSnapshot,
  createStrokeId,
  finalizeActiveStroke,
  startActiveStroke,
  SYNTHETIC_BUFFER_POINTS,
  type ActiveStrokeBuffer,
  type StrokeStyleOptions,
} from './strokeModel'
import { SYNTHETIC_TEST_STROKES, type StrokePath } from './strokeRenderer'
import type { Point2D } from './videoGeometry'

const SAMPLE_COLORS = ['#14b8a6', '#f97316', '#3b82f6', '#ec4899']

export interface UseStrokeDrawingOptions {
  onActiveStrokeChange?: (activeStroke: StrokePath | null) => void
  onStrokeFinalized?: (stroke: StrokePath) => boolean
}

export function useStrokeDrawing(options: UseStrokeDrawingOptions = {}) {
  const activeStrokeRef = useRef<ActiveStrokeBuffer | null>(null)
  const nextStrokeNumberRef = useRef(1)
  const syntheticPointIndexRef = useRef(0)
  const [completedStrokes, setCompletedStrokes] = useState<readonly StrokePath[]>([])
  const [isStrokeActive, setIsStrokeActive] = useState(false)
  const completedStrokesRef = useRef<readonly StrokePath[]>(completedStrokes)

  const onActiveStrokeChangeRef = useRef(options.onActiveStrokeChange)
  const onStrokeFinalizedRef = useRef(options.onStrokeFinalized)
  useEffect(() => {
    onActiveStrokeChangeRef.current = options.onActiveStrokeChange
    onStrokeFinalizedRef.current = options.onStrokeFinalized
  }, [options.onActiveStrokeChange, options.onStrokeFinalized])

  useEffect(() => {
    completedStrokesRef.current = completedStrokes
  }, [completedStrokes])

  const beginStroke = useCallback((style?: StrokeStyleOptions) => {
    if (activeStrokeRef.current) {
      const previous = finalizeActiveStroke(activeStrokeRef.current)
      activeStrokeRef.current = null
      if (previous) {
        const transferred = onStrokeFinalizedRef.current?.(previous) === true
        if (!transferred) {
          const nextCompleted = [...completedStrokesRef.current, previous]
          completedStrokesRef.current = nextCompleted
          setCompletedStrokes(nextCompleted)
        }
      }
    }

    const sequence = nextStrokeNumberRef.current
    nextStrokeNumberRef.current += 1
    const fallbackColor = SAMPLE_COLORS[(sequence - 1) % SAMPLE_COLORS.length]

    const buffer = startActiveStroke(createStrokeId(sequence), {
      color: style?.color ?? fallbackColor,
      width: style?.width ?? 10,
    })

    activeStrokeRef.current = buffer
    syntheticPointIndexRef.current = 0
    setIsStrokeActive(true)
    onActiveStrokeChangeRef.current?.(null)
  }, [])

  const appendPoint = useCallback((point: Point2D): boolean => {
    const added = appendPointToBuffer(activeStrokeRef.current, point)
    if (!added) {
      return false
    }

    onActiveStrokeChangeRef.current?.(cloneActiveStrokeSnapshot(activeStrokeRef.current))
    return true
  }, [])

  const appendSyntheticPoint = useCallback(() => {
    const index = syntheticPointIndexRef.current
    const basePoint = SYNTHETIC_BUFFER_POINTS[index % SYNTHETIC_BUFFER_POINTS.length]
    const strokeOffset = ((nextStrokeNumberRef.current - 1) % 3) * 0.05
    syntheticPointIndexRef.current += 1

    return appendPoint({
      x: Math.min(0.92, basePoint.x + (index >= SYNTHETIC_BUFFER_POINTS.length ? 0.05 : 0)),
      y: Math.min(0.9, basePoint.y + strokeOffset),
    })
  }, [appendPoint])

  const finalizeStroke = useCallback((): StrokePath | null => {
    const finalized = finalizeActiveStroke(activeStrokeRef.current)
    activeStrokeRef.current = null
    setIsStrokeActive(false)
    onActiveStrokeChangeRef.current?.(null)

    if (!finalized) {
      return null
    }

    const transferred = onStrokeFinalizedRef.current?.(finalized) === true
    if (!transferred) {
      const nextCompleted = [...completedStrokesRef.current, finalized]
      completedStrokesRef.current = nextCompleted
      setCompletedStrokes(nextCompleted)
    }
    return finalized
  }, [])

  const removeCompletedStrokes = useCallback((strokeIds: readonly string[]) => {
    if (strokeIds.length === 0) return

    const idSet = new Set(strokeIds)
    const remaining = completedStrokesRef.current.filter(
      (stroke) => !idSet.has(stroke.id),
    )
    completedStrokesRef.current = remaining
    setCompletedStrokes(remaining)
  }, [])

  const loadTestPath = useCallback(() => {
    activeStrokeRef.current = null
    syntheticPointIndexRef.current = 0
    setIsStrokeActive(false)
    onActiveStrokeChangeRef.current?.(null)
    const testStrokes = SYNTHETIC_TEST_STROKES.map((stroke) => ({
      ...stroke,
      points: stroke.points.map((p) => ({ x: p.x, y: p.y })),
    }))
    completedStrokesRef.current = testStrokes
    setCompletedStrokes(testStrokes)
  }, [])

  const clearArtwork = useCallback(() => {
    const hadActiveStroke = activeStrokeRef.current !== null
    const clearedCompletedCount = completedStrokesRef.current.length

    activeStrokeRef.current = null
    syntheticPointIndexRef.current = 0
    nextStrokeNumberRef.current = 1
    completedStrokesRef.current = []
    setIsStrokeActive(false)
    onActiveStrokeChangeRef.current?.(null)
    setCompletedStrokes([])

    return {
      clearedCompletedCount,
      hadActiveStroke,
    }
  }, [])

  return {
    completedStrokes,
    isStrokeActive,
    beginStroke,
    appendPoint,
    appendSyntheticPoint,
    finalizeStroke,
    removeCompletedStrokes,
    loadTestPath,
    clearArtwork,
  }
}
