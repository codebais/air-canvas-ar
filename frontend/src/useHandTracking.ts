import { useEffect, useRef, type RefObject } from 'react'
import { getNextMonotonicTimestamp, shouldProcessVideoFrame } from './frameLoop'
import {
  DEFAULT_HAND_INDEX,
  EMPTY_HAND_TRACKING_FRAME,
  extractHandTrackingFrame,
  type HandTrackingFrame,
} from './handLandmarks'
import {
  acquireSharedHandLandmarker,
  releaseSharedHandLandmarker,
  type HandLandmarker,
} from './handTracker'
import { useVisionModel } from './useVisionModel'

export interface UseHandTrackingOptions {
  videoRef: RefObject<HTMLVideoElement | null>
  isCameraLive: boolean
  handIndex?: number
  onFrame?: (frame: HandTrackingFrame, video: HTMLVideoElement, nowMs: number) => void
  onReset?: () => void
}

function formatHandSummary(frame: HandTrackingFrame): string {
  if (!frame.hand) {
    return 'no hand'
  }

  if (frame.hand.confidence === null) {
    return frame.hand.handedness
  }

  return `${frame.hand.handedness} ${Math.round(frame.hand.confidence * 100)}%`
}

export function useHandTracking({
  videoRef,
  isCameraLive,
  handIndex = DEFAULT_HAND_INDEX,
  onFrame,
  onReset,
}: UseHandTrackingOptions) {
  const {
    modelRef: handLandmarkerRef,
    modelState,
    retryModel: retryHandModel,
  } = useVisionModel<HandLandmarker>({
    modelLabel: 'hand-tracking',
    acquireModel: acquireSharedHandLandmarker,
    releaseModel: releaseSharedHandLandmarker,
  })

  const latestFrameRef = useRef<HandTrackingFrame>(EMPTY_HAND_TRACKING_FRAME)
  const lastVideoTimeRef = useRef(-1)
  const lastInferenceTimestampRef = useRef(-1)
  const rafIdRef = useRef<number | null>(null)
  const trackingStatsRef = useRef<HTMLParagraphElement>(null)
  const onFrameRef = useRef(onFrame)
  const onResetRef = useRef(onReset)

  useEffect(() => {
    onFrameRef.current = onFrame
    onResetRef.current = onReset
  }, [onFrame, onReset])

  const isModelReady = modelState.status === 'ready'

  useEffect(() => {
    if (!isCameraLive || !isModelReady) {
      return
    }

    let isLoopActive = true
    const statsElement = trackingStatsRef.current
    lastVideoTimeRef.current = -1
    let processedCount = 0
    let skippedCount = 0
    let lastStatsUpdateMs = 0

    const processFrame = () => {
      if (!isLoopActive) return

      const video = videoRef.current
      const landmarker = handLandmarkerRef.current

      if (video && landmarker) {
        const nowMs = performance.now()
        if (
          shouldProcessVideoFrame({
            readyState: video.readyState,
            videoWidth: video.videoWidth,
            videoHeight: video.videoHeight,
            currentTime: video.currentTime,
            lastProcessedTime: lastVideoTimeRef.current,
          })
        ) {
          lastVideoTimeRef.current = video.currentTime
          const timestampMs = getNextMonotonicTimestamp(
            nowMs,
            lastInferenceTimestampRef.current,
          )
          lastInferenceTimestampRef.current = timestampMs

          try {
            const result = landmarker.detectForVideo(video, timestampMs)
            const frame = extractHandTrackingFrame(result, handIndex)
            latestFrameRef.current = frame
            processedCount += 1
            onFrameRef.current?.(frame, video, nowMs)
          } catch (error) {
            console.error('Hand inference error:', error)
          }
        } else {
          skippedCount += 1
        }

        if (statsElement && nowMs - lastStatsUpdateMs >= 250) {
          lastStatsUpdateMs = nowMs
          const handSummary = formatHandSummary(latestFrameRef.current)
          statsElement.textContent =
            `Frames: ${processedCount} processed, ${skippedCount} skipped (${handSummary})`
        }
      }

      if (isLoopActive) {
        rafIdRef.current = requestAnimationFrame(processFrame)
      }
    }

    rafIdRef.current = requestAnimationFrame(processFrame)

    return () => {
      isLoopActive = false
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current)
        rafIdRef.current = null
      }
      latestFrameRef.current = EMPTY_HAND_TRACKING_FRAME
      lastVideoTimeRef.current = -1
      onResetRef.current?.()
      if (statsElement) {
        statsElement.textContent = 'Frames: idle'
      }
    }
  }, [videoRef, handLandmarkerRef, isCameraLive, isModelReady, handIndex])

  return {
    modelState,
    retryHandModel,
    latestFrameRef,
    trackingStatsRef,
  }
}
