export interface Point2D {
  x: number
  y: number
}

export interface Size2D {
  width: number
  height: number
}

export interface VideoRect {
  x: number
  y: number
  width: number
  height: number
}

export interface MapVideoOptions {
  mirrored?: boolean
}

export interface CanvasBackingSize {
  width: number
  height: number
  dpr: number
}

function isPositiveSize(size: Size2D): boolean {
  return (
    Number.isFinite(size.width) &&
    Number.isFinite(size.height) &&
    size.width > 0 &&
    size.height > 0
  )
}

export function getContainedVideoRect(
  videoSize: Size2D,
  stageSize: Size2D,
): VideoRect | null {
  if (!isPositiveSize(videoSize) || !isPositiveSize(stageSize)) {
    return null
  }

  const scale = Math.min(
    stageSize.width / videoSize.width,
    stageSize.height / videoSize.height,
  )

  const width = videoSize.width * scale
  const height = videoSize.height * scale
  const x = (stageSize.width - width) / 2
  const y = (stageSize.height - height) / 2

  return { x, y, width, height }
}

export function mapNormalizedPointToStage(
  point: Point2D,
  videoSize: Size2D,
  stageSize: Size2D,
  options: MapVideoOptions = {},
): Point2D | null {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    return null
  }

  const rect = getContainedVideoRect(videoSize, stageSize)
  if (!rect) {
    return null
  }

  const mirrored = options.mirrored ?? true
  const effectiveX = mirrored ? 1 - point.x : point.x

  return {
    x: rect.x + effectiveX * rect.width,
    y: rect.y + point.y * rect.height,
  }
}

export function mapVideoPointToNormalizedStage(
  point: Point2D,
  videoSize: Size2D | null,
  stageSize: Size2D,
  options: MapVideoOptions = {},
): Point2D | null {
  if (!videoSize || !isPositiveSize(stageSize)) {
    return null
  }

  const stagePoint = mapNormalizedPointToStage(point, videoSize, stageSize, options)
  if (!stagePoint) {
    return null
  }

  return {
    x: stagePoint.x / stageSize.width,
    y: stagePoint.y / stageSize.height,
  }
}

export function getCanvasBackingSize(
  cssSize: Size2D,
  rawDpr = 1,
): CanvasBackingSize | null {
  if (!isPositiveSize(cssSize)) {
    return null
  }

  const dpr = Number.isFinite(rawDpr) && rawDpr > 0 ? rawDpr : 1

  return {
    width: Math.max(1, Math.round(cssSize.width * dpr)),
    height: Math.max(1, Math.round(cssSize.height * dpr)),
    dpr,
  }
}