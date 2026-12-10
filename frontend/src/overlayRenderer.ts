import type { HandTrackingFrame } from './handLandmarks'
import {
  getCanvasBackingSize,
  getContainedVideoRect,
  mapNormalizedPointToStage,
  type Point2D,
  type Size2D,
} from './videoGeometry'

interface CornerMarker {
  label: string
  point: Point2D
  color: string
}

export const CORNER_MARKERS: CornerMarker[] = [
  { label: '(0,0)', point: { x: 0, y: 0 }, color: '#ef4444' },
  { label: '(1,0)', point: { x: 1, y: 0 }, color: '#22c55e' },
  { label: '(0,1)', point: { x: 0, y: 1 }, color: '#3b82f6' },
  { label: '(1,1)', point: { x: 1, y: 1 }, color: '#eab308' },
]

export interface OverlayRenderOptions {
  stageSize: Size2D
  videoDimensions: Size2D | null
  showCornerDots: boolean
  showFingerDots: boolean
  handFrame: HandTrackingFrame
}

function drawTipDot(
  ctx: CanvasRenderingContext2D,
  point: Point2D,
  color: string,
  radius: number,
) {
  ctx.beginPath()
  ctx.arc(point.x, point.y, radius, 0, Math.PI * 2)
  ctx.fillStyle = color
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = '#ffffff'
  ctx.stroke()
}

export function renderOverlayCanvas(
  canvas: HTMLCanvasElement,
  options: OverlayRenderOptions,
): void {
  const { stageSize, videoDimensions, showCornerDots, showFingerDots, handFrame } = options
  const backing = getCanvasBackingSize(stageSize, window.devicePixelRatio)
  if (!backing) return

  if (canvas.width !== backing.width || canvas.height !== backing.height) {
    canvas.width = backing.width
    canvas.height = backing.height
  }

  const ctx = canvas.getContext('2d')
  if (!ctx) return

  ctx.setTransform(backing.dpr, 0, 0, backing.dpr, 0, 0)
  ctx.clearRect(0, 0, stageSize.width, stageSize.height)

  if (!videoDimensions) {
    return
  }

  if (showCornerDots) {
    const videoRect = getContainedVideoRect(videoDimensions, stageSize)
    if (videoRect) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)'
      ctx.lineWidth = 2
      ctx.strokeRect(videoRect.x, videoRect.y, videoRect.width, videoRect.height)
    }

    for (const marker of CORNER_MARKERS) {
      const mapped = mapNormalizedPointToStage(marker.point, videoDimensions, stageSize)
      if (!mapped) continue

      ctx.beginPath()
      ctx.arc(mapped.x, mapped.y, 7, 0, Math.PI * 2)
      ctx.fillStyle = marker.color
      ctx.fill()
    }
  }

  if (showFingerDots && handFrame.hand) {
    const thumbPoint = mapNormalizedPointToStage(handFrame.hand.thumbTip, videoDimensions, stageSize)
    const indexPoint = mapNormalizedPointToStage(handFrame.hand.indexTip, videoDimensions, stageSize)

    if (thumbPoint) {
      drawTipDot(ctx, thumbPoint, '#f97316', 8)
    }

    if (indexPoint) {
      drawTipDot(ctx, indexPoint, '#06b6d4', 9)
    }
  }
}
