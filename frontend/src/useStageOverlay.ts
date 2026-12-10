import { useCallback, useEffect, useRef, useState } from 'react'
import { EMPTY_HAND_TRACKING_FRAME, type HandTrackingFrame } from './handLandmarks'
import { renderOverlayCanvas } from './overlayRenderer'
import type { Size2D } from './videoGeometry'

export interface UseStageOverlayOptions {
  videoDimensions: Size2D | null
  showCornerDots: boolean
  showFingerDots: boolean
}

export function useStageOverlay({
  videoDimensions,
  showCornerDots,
  showFingerDots,
}: UseStageOverlayOptions) {
  const stageRef = useRef<HTMLDivElement>(null)
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null)
  const [stageSize, setStageSize] = useState<Size2D>({ width: 0, height: 0 })

  const stageSizeRef = useRef<Size2D>({ width: 0, height: 0 })
  const videoDimensionsRef = useRef<Size2D | null>(null)
  const showCornerDotsRef = useRef(showCornerDots)
  const showFingerDotsRef = useRef(showFingerDots)
  const latestHandFrameRef = useRef<HandTrackingFrame>(EMPTY_HAND_TRACKING_FRAME)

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

  useEffect(() => {
    stageSizeRef.current = stageSize
    videoDimensionsRef.current = videoDimensions
    showCornerDotsRef.current = showCornerDots
    showFingerDotsRef.current = showFingerDots

    const canvas = overlayCanvasRef.current
    if (!canvas) return

    renderOverlayCanvas(canvas, {
      stageSize,
      videoDimensions,
      showCornerDots,
      showFingerDots,
      handFrame: latestHandFrameRef.current,
    })
  }, [stageSize, videoDimensions, showCornerDots, showFingerDots])

  const drawFrame = useCallback((frame: HandTrackingFrame) => {
    latestHandFrameRef.current = frame

    const canvas = overlayCanvasRef.current
    if (!canvas) return

    renderOverlayCanvas(canvas, {
      stageSize: stageSizeRef.current,
      videoDimensions: videoDimensionsRef.current,
      showCornerDots: showCornerDotsRef.current,
      showFingerDots: showFingerDotsRef.current,
      handFrame: frame,
    })
  }, [])

  return {
    stageRef,
    overlayCanvasRef,
    drawFrame,
  }
}
