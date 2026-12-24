import { prepareCanvas2D } from './canvas2d'
import type { HandTrackingFrame } from './handLandmarks'
import { type PoseBodyLandmarks, type PoseTrackingFrame } from './poseLandmarks'
import {
  renderPhysicsBodies,
  type BodySegmentColliderSnapshot,
  type HandColliderSnapshot,
  type HeadColliderSnapshot,
  type PhysicsBodyRenderSnapshot,
} from './stagePhysics'
import {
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
  showPoseDots: boolean
  showHeadCollider?: boolean
  showBodyColliders?: boolean
  isPinching?: boolean
  handFrame: HandTrackingFrame
  poseFrame: PoseTrackingFrame
  physicsBodies?: readonly PhysicsBodyRenderSnapshot[]
  headCollider?: HeadColliderSnapshot | null
  bodySegmentColliders?: readonly BodySegmentColliderSnapshot[]
  handCollider?: HandColliderSnapshot | null
}

const POSE_POINT_STYLES: Array<{
  key: keyof PoseBodyLandmarks
  color: string
  radius: number
}> = [
  { key: 'head', color: '#a855f7', radius: 9 },
  { key: 'leftShoulder', color: '#10b981', radius: 7 },
  { key: 'rightShoulder', color: '#10b981', radius: 7 },
  { key: 'leftElbow', color: '#fbbf24', radius: 7 },
  { key: 'rightElbow', color: '#fbbf24', radius: 7 },
  { key: 'leftWrist', color: '#f43f5e', radius: 7 },
  { key: 'rightWrist', color: '#f43f5e', radius: 7 },
]

const ARM_SEGMENTS: Array<[keyof PoseBodyLandmarks, keyof PoseBodyLandmarks]> = [
  ['leftShoulder', 'leftElbow'],
  ['leftElbow', 'leftWrist'],
  ['rightShoulder', 'rightElbow'],
  ['rightElbow', 'rightWrist'],
]

function drawDot(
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

function drawPoseOverlay(
  ctx: CanvasRenderingContext2D,
  pose: PoseBodyLandmarks,
  videoDimensions: Size2D,
  stageSize: Size2D,
) {
  const mappedPoints: Partial<Record<keyof PoseBodyLandmarks, Point2D>> = {}

  for (const style of POSE_POINT_STYLES) {
    const rawPoint = pose[style.key]
    if (!rawPoint) continue

    const mapped = mapNormalizedPointToStage(rawPoint, videoDimensions, stageSize)
    if (mapped) {
      mappedPoints[style.key] = mapped
    }
  }

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)'
  ctx.lineWidth = 3
  for (const [fromKey, toKey] of ARM_SEGMENTS) {
    const fromPoint = mappedPoints[fromKey]
    const toPoint = mappedPoints[toKey]
    if (!fromPoint || !toPoint) continue

    ctx.beginPath()
    ctx.moveTo(fromPoint.x, fromPoint.y)
    ctx.lineTo(toPoint.x, toPoint.y)
    ctx.stroke()
  }

  for (const style of POSE_POINT_STYLES) {
    const point = mappedPoints[style.key]
    if (point) {
      drawDot(ctx, point, style.color, style.radius)
    }
  }
}

export function renderOverlayCanvas(
  canvas: HTMLCanvasElement,
  options: OverlayRenderOptions,
): void {
  const {
    stageSize,
    videoDimensions,
    showCornerDots,
    showFingerDots,
    showPoseDots,
    showHeadCollider = false,
    showBodyColliders = false,
    isPinching = false,
    handFrame,
    poseFrame,
    physicsBodies = [],
    headCollider = null,
    bodySegmentColliders = [],
    handCollider = null,
  } = options

  const ctx = prepareCanvas2D(canvas, stageSize)
  if (!ctx) return

  if (videoDimensions) {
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

    if (showPoseDots && poseFrame.pose) {
      drawPoseOverlay(ctx, poseFrame.pose, videoDimensions, stageSize)
    }

    if (showFingerDots && handFrame.hand) {
      const thumbPoint = mapNormalizedPointToStage(handFrame.hand.thumbTip, videoDimensions, stageSize)
      const indexPoint = mapNormalizedPointToStage(handFrame.hand.indexTip, videoDimensions, stageSize)

      if (thumbPoint) {
        drawDot(ctx, thumbPoint, '#f97316', 8)
      }

      if (indexPoint) {
        drawDot(ctx, indexPoint, isPinching ? '#22c55e' : '#06b6d4', isPinching ? 10 : 9)
      }
    }
  }

  if (physicsBodies.length > 0) {
    renderPhysicsBodies(ctx, physicsBodies)
  }

  if ((showBodyColliders || showHeadCollider) && headCollider) {
    ctx.save()
    ctx.setLineDash([6, 4])
    ctx.lineWidth = 2
    ctx.strokeStyle = '#a855f7'
    ctx.beginPath()
    ctx.arc(headCollider.x, headCollider.y, headCollider.radius, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  if (showBodyColliders && bodySegmentColliders.length > 0) {
    ctx.save()
    ctx.setLineDash([6, 4])
    ctx.lineWidth = 2
    ctx.strokeStyle = '#10b981'
    for (const segment of bodySegmentColliders) {
      ctx.save()
      ctx.translate(segment.x, segment.y)
      ctx.rotate(segment.angle)
      ctx.strokeRect(
        -segment.width / 2,
        -segment.height / 2,
        segment.width,
        segment.height,
      )
      ctx.restore()
    }
    ctx.restore()
  }

  if (showBodyColliders && handCollider) {
    ctx.save()
    ctx.setLineDash([6, 4])
    ctx.lineWidth = 2
    ctx.strokeStyle = '#f59e0b'
    ctx.translate(handCollider.x, handCollider.y)
    ctx.rotate(handCollider.angle)
    ctx.strokeRect(
      -handCollider.width / 2,
      -handCollider.height / 2,
      handCollider.width,
      handCollider.height,
    )
    ctx.restore()
  }
}
