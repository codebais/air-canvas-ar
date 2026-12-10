import { useCallback, useEffect, useReducer, useRef, type RefObject } from 'react'
import { getNextMonotonicTimestamp, shouldProcessVideoFrame } from './frameLoop'
import {
  DEFAULT_HAND_INDEX,
  EMPTY_HAND_TRACKING_FRAME,
  extractHandTrackingFrame,
  type HandTrackingFrame,
} from './handLandmarks'
import {
  getHandModelErrorMessage,
  handModelReducer,
  initialHandModelState,
} from './handModelState'
import {
  acquireSharedHandLandmarker,
  releaseSharedHandLandmarker,
  type HandLandmarker,
} from './handTracker'

export interface UseHandTrackingOptions {
  videoRef: RefObject<HTMLVideoElement | null>
  isCameraLive: boolean
  handIndex?: number
  onFrame?: (frame: HandTrackingFrame) => void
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
}: UseHandTrackingOptions) {
  const handLandmarkerRef = useRef<HandLandmarker | null>(null)
  const latestFrameRef = useRef<HandTrackingFrame>(EMPTY_HAND_TRACKING_FRAME)
  const lastVideoTimeRef = useRef(-1)
  const lastInferenceTimestampRef = useRef(-1)
  const rafIdRef = useRef<number | null>(null)
  const trackingStatsRef = useRef<HTMLParagraphElement>(null)
  const isMountedRef = useRef(false)
  const onFrameRef = useRef(onFrame)

  const [modelState, dispatchModel] = useReducer(handModelReducer, initialHandModelState)

  useEffect(() => {
    onFrameRef.current = onFrame
  }, [onFrame])

  const loadHandModel = useCallback(async (isStillActive: () => boolean) => {
    if (handLandmarkerRef.current) return

    dispatchModel({ type: 'LOAD_START' })

    try {
      const landmarker = await acquireSharedHandLandmarker()
      if (!isStillActive()) return

      handLandmarkerRef.current = landmarker
      dispatchModel({ type: 'LOAD_SUCCESS' })
    } catch (error) {
      if (!isStillActive()) return

      const message = getHandModelErrorMessage(error)
      console.error('Hand model error:', message, error)
      dispatchModel({
        type: 'LOAD_FAILED',
        message,
      })
    }
  }, [])

  const retryHandModel = () => {
    void loadHandModel(() => isMountedRef.current)
  }

  useEffect(() => {
    isMountedRef.current = true
    let isEffectActive = true

    const startInitialLoad = async () => {
      await Promise.resolve()
      if (!isEffectActive) return
      await loadHandModel(() => isEffectActive && isMountedRef.current)
    }

    void startInitialLoad()

    return () => {
      isMountedRef.current = false
      isEffectActive = false
      handLandmarkerRef.current = null
      releaseSharedHandLandmarker()
    }
  }, [loadHandModel])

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
            performance.now(),
            lastInferenceTimestampRef.current,
          )
          lastInferenceTimestampRef.current = timestampMs

          try {
            const result = landmarker.detectForVideo(video, timestampMs)
            const frame = extractHandTrackingFrame(result, handIndex)
            latestFrameRef.current = frame
            processedCount += 1
            onFrameRef.current?.(frame)
          } catch (error) {
            console.error('Hand inference error:', error)
          }
        } else {
          skippedCount += 1
        }

        const nowMs = performance.now()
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
      onFrameRef.current?.(EMPTY_HAND_TRACKING_FRAME)
      if (statsElement) {
        statsElement.textContent = 'Frames: idle'
      }
    }
  }, [videoRef, isCameraLive, isModelReady, handIndex])

  return {
    modelState,
    retryHandModel,
    latestFrameRef,
    trackingStatsRef,
  }
}
