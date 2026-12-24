import { useCallback, useEffect, useRef, useState } from 'react'
import { EMPTY_HAND_TRACKING_FRAME, type HandTrackingFrame } from './handLandmarks'
import { renderOverlayCanvas } from './overlayRenderer'
import { EMPTY_POSE_TRACKING_FRAME, type PoseTrackingFrame } from './poseLandmarks'
import type {
  BodySegmentColliderSnapshot,
  HandColliderSnapshot,
  HeadColliderSnapshot,
  PhysicsBodyRenderSnapshot,
} from './stagePhysics'
import { renderArtworkCanvas, type StrokePath } from './strokeRenderer'
import {
  mapVideoPointToNormalizedStage,
  type Point2D,
  type Size2D,
} from './videoGeometry'

export interface UseStageOverlayOptions {
  videoDimensions: Size2D | null
  showCornerDots: boolean
  showFingerDots: boolean
  showPoseDots: boolean
  showHeadCollider?: boolean
  showBodyColliders?: boolean
  artworkStrokes: readonly StrokePath[]
  getPhysicsBodies?: () => readonly PhysicsBodyRenderSnapshot[]
  getHeadCollider?: () => HeadColliderSnapshot | null
  getBodySegmentColliders?: () => readonly BodySegmentColliderSnapshot[]
  getHandCollider?: () => HandColliderSnapshot | null
}

export interface OverlayFrameInput {
  handFrame: HandTrackingFrame
  poseFrame: PoseTrackingFrame
  isPinching?: boolean
}

export function useStageOverlay({
  videoDimensions,
  showCornerDots,
  showFingerDots,
  showPoseDots,
  showHeadCollider = false,
  showBodyColliders = false,
  artworkStrokes,
  getPhysicsBodies,
  getHeadCollider,
  getBodySegmentColliders,
  getHandCollider,
}: UseStageOverlayOptions) {
  const stageRef = useRef<HTMLDivElement>(null)
  const artworkCanvasRef = useRef<HTMLCanvasElement>(null)
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null)
  const [stageSize, setStageSize] = useState<Size2D>({ width: 0, height: 0 })

  const stageSizeRef = useRef<Size2D>({ width: 0, height: 0 })
  const videoDimensionsRef = useRef<Size2D | null>(null)
  const showCornerDotsRef = useRef(showCornerDots)
  const showFingerDotsRef = useRef(showFingerDots)
  const showPoseDotsRef = useRef(showPoseDots)
  const showHeadColliderRef = useRef(showHeadCollider)
  const showBodyCollidersRef = useRef(showBodyColliders)
  const artworkStrokesRef = useRef<readonly StrokePath[]>(artworkStrokes)
  const getPhysicsBodiesRef = useRef(getPhysicsBodies)
  const getHeadColliderRef = useRef(getHeadCollider)
  const getBodySegmentCollidersRef = useRef(getBodySegmentColliders)
  const getHandColliderRef = useRef(getHandCollider)
  const activeStrokeRef = useRef<StrokePath | null>(null)
  const latestHandFrameRef = useRef<HandTrackingFrame>(EMPTY_HAND_TRACKING_FRAME)
  const latestPoseFrameRef = useRef<PoseTrackingFrame>(EMPTY_POSE_TRACKING_FRAME)
  const isPinchingRef = useRef(false)

  useEffect(() => {
    getPhysicsBodiesRef.current = getPhysicsBodies
    getHeadColliderRef.current = getHeadCollider
    getBodySegmentCollidersRef.current = getBodySegmentColliders
    getHandColliderRef.current = getHandCollider
  }, [getPhysicsBodies, getHeadCollider, getBodySegmentColliders, getHandCollider])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (!entry) return

      const width = Math.round(entry.contentRect.width)
      const height = Math.round(entry.contentRect.height)

      setStageSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height },
      )
    })

    observer.observe(stage)

    return () => {
      observer.disconnect()
    }
  }, [])

  const redrawOverlay = useCallback(() => {
    const canvas = overlayCanvasRef.current
    if (!canvas) return

    renderOverlayCanvas(canvas, {
      stageSize: stageSizeRef.current,
      videoDimensions: videoDimensionsRef.current,
      showCornerDots: showCornerDotsRef.current,
      showFingerDots: showFingerDotsRef.current,
      showPoseDots: showPoseDotsRef.current,
      showHeadCollider: showHeadColliderRef.current,
      showBodyColliders: showBodyCollidersRef.current,
      isPinching: isPinchingRef.current,
      handFrame: latestHandFrameRef.current,
      poseFrame: latestPoseFrameRef.current,
      physicsBodies: getPhysicsBodiesRef.current?.() ?? [],
      headCollider: getHeadColliderRef.current?.() ?? null,
      bodySegmentColliders: getBodySegmentCollidersRef.current?.() ?? [],
      handCollider: getHandColliderRef.current?.() ?? null,
    })
  }, [])

  useEffect(() => {
    stageSizeRef.current = stageSize
    videoDimensionsRef.current = videoDimensions
    showCornerDotsRef.current = showCornerDots
    showFingerDotsRef.current = showFingerDots
    showPoseDotsRef.current = showPoseDots
    showHeadColliderRef.current = showHeadCollider
    showBodyCollidersRef.current = showBodyColliders

    redrawOverlay()
  }, [
    stageSize,
    videoDimensions,
    showCornerDots,
    showFingerDots,
    showPoseDots,
    showHeadCollider,
    showBodyColliders,
    redrawOverlay,
  ])

  useEffect(() => {
    artworkStrokesRef.current = artworkStrokes

    const artworkCanvas = artworkCanvasRef.current
    if (!artworkCanvas) return

    const strokesToRender = activeStrokeRef.current
      ? [...artworkStrokes, activeStrokeRef.current]
      : artworkStrokes
    renderArtworkCanvas(artworkCanvas, stageSize, strokesToRender)
  }, [stageSize, artworkStrokes])

  const drawActiveStroke = useCallback((activeStroke: StrokePath | null) => {
    activeStrokeRef.current = activeStroke

    const artworkCanvas = artworkCanvasRef.current
    if (!artworkCanvas) return

    const strokesToRender = activeStroke
      ? [...artworkStrokesRef.current, activeStroke]
      : artworkStrokesRef.current
    renderArtworkCanvas(artworkCanvas, stageSizeRef.current, strokesToRender)
  }, [])

  const drawFrame = useCallback(
    ({ handFrame, poseFrame, isPinching = false }: OverlayFrameInput) => {
      latestHandFrameRef.current = handFrame
      latestPoseFrameRef.current = poseFrame
      isPinchingRef.current = isPinching
      redrawOverlay()
    },
    [redrawOverlay],
  )

  const mapHandPointToArtwork = useCallback((videoPoint: Point2D): Point2D | null => {
    return mapVideoPointToNormalizedStage(
      videoPoint,
      videoDimensionsRef.current,
      stageSizeRef.current,
    )
  }, [])

  return {
    stageRef,
    artworkCanvasRef,
    overlayCanvasRef,
    stageSize,
    drawFrame,
    drawActiveStroke,
    redrawOverlay,
    mapHandPointToArtwork,
  }
}
