import { distance2D } from './pinchGesture'
import type { Point2D } from './videoGeometry'

export const DEFAULT_SMOOTHING_WINDOW = 4
export const MIN_SMOOTHING_WINDOW = 1
export const MAX_SMOOTHING_WINDOW = 12
export const DEFAULT_MIN_POINT_DISTANCE = 0.005
export const MAX_MIN_POINT_DISTANCE = 0.1

export interface PointSmoothingConfig {
  windowSize?: number
  minDistance?: number
}

export interface RingBufferStats {
  capacity: number
  count: number
  writeIndex: number
}

export function clampSmoothingWindow(windowSize: number): number {
  if (!Number.isFinite(windowSize)) {
    return DEFAULT_SMOOTHING_WINDOW
  }

  return Math.min(
    MAX_SMOOTHING_WINDOW,
    Math.max(MIN_SMOOTHING_WINDOW, Math.round(windowSize)),
  )
}

export function clampMinPointDistance(minDistance: number): number {
  if (!Number.isFinite(minDistance) || minDistance < 0) {
    return DEFAULT_MIN_POINT_DISTANCE
  }

  return Math.min(MAX_MIN_POINT_DISTANCE, minDistance)
}

function isFinitePoint(point: Point2D | null | undefined): point is Point2D {
  return (
    point !== null &&
    point !== undefined &&
    Number.isFinite(point.x) &&
    Number.isFinite(point.y)
  )
}

export function createPointRingSmoother(initialWindowSize = DEFAULT_SMOOTHING_WINDOW) {
  const capacity = clampSmoothingWindow(initialWindowSize)
  const slots: Array<Point2D | undefined> = new Array<Point2D | undefined>(capacity)

  let writeIndex = 0
  let count = 0
  let sumX = 0
  let sumY = 0

  const push = (point: Point2D): Point2D | null => {
    if (!isFinitePoint(point)) {
      return null
    }

    // O(1) rolling update: subtract oldest slot when full before overwriting it.
    if (count === capacity) {
      const oldest = slots[writeIndex]
      if (oldest) {
        sumX -= oldest.x
        sumY -= oldest.y
      }
    } else {
      count += 1
    }

    slots[writeIndex] = { x: point.x, y: point.y }
    sumX += point.x
    sumY += point.y
    writeIndex = (writeIndex + 1) % capacity

    return {
      x: sumX / count,
      y: sumY / count,
    }
  }

  const reset = (): void => {
    slots.fill(undefined)
    writeIndex = 0
    count = 0
    sumX = 0
    sumY = 0
  }

  const getBufferStats = (): RingBufferStats => ({
    capacity,
    count,
    writeIndex,
  })

  return {
    push,
    reset,
    getBufferStats,
  }
}

export function createStrokeSampler(initialConfig: PointSmoothingConfig = {}) {
  let windowSize = clampSmoothingWindow(
    initialConfig.windowSize ?? DEFAULT_SMOOTHING_WINDOW,
  )
  let minDistance = clampMinPointDistance(
    initialConfig.minDistance ?? DEFAULT_MIN_POINT_DISTANCE,
  )
  let smoother = createPointRingSmoother(windowSize)
  let lastAcceptedPoint: Point2D | null = null

  const push = (rawPoint: Point2D): Point2D | null => {
    const smoothed = smoother.push(rawPoint)
    if (!smoothed) {
      return null
    }

    if (lastAcceptedPoint !== null && minDistance > 0) {
      const stepDistance = distance2D(lastAcceptedPoint, smoothed)
      if (!Number.isFinite(stepDistance) || stepDistance < minDistance) {
        return null
      }
    }

    lastAcceptedPoint = { x: smoothed.x, y: smoothed.y }
    return { x: smoothed.x, y: smoothed.y }
  }

  const reset = (): void => {
    smoother.reset()
    lastAcceptedPoint = null
  }

  const reconfigure = (nextConfig: PointSmoothingConfig): void => {
    const nextWindowSize = clampSmoothingWindow(nextConfig.windowSize ?? windowSize)
    const nextMinDistance = clampMinPointDistance(
      nextConfig.minDistance ?? minDistance,
    )

    if (nextWindowSize !== windowSize) {
      windowSize = nextWindowSize
      smoother = createPointRingSmoother(windowSize)
      lastAcceptedPoint = null
    } else {
      smoother.reset()
      lastAcceptedPoint = null
    }

    minDistance = nextMinDistance
  }

  const getConfig = () => ({
    windowSize,
    minDistance,
  })

  const getBufferStats = () => smoother.getBufferStats()

  return {
    push,
    reset,
    reconfigure,
    getConfig,
    getBufferStats,
  }
}
