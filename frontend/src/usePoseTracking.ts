import { useCallback, useRef } from 'react'
import {
  getNextMonotonicTimestamp,
  POSE_INFERENCE_INTERVAL_MS,
  shouldRunAtInterval,
} from './frameLoop'
import { getErrorDetails, logger } from './logger'
import {
  DEFAULT_MIN_POSE_CONFIDENCE,
  DEFAULT_POSE_INDEX,
  EMPTY_POSE_TRACKING_FRAME,
  extractPoseTrackingFrame,
  type PoseTrackingFrame,
} from './poseLandmarks'
import {
  acquireSharedPoseLandmarker,
  releaseSharedPoseLandmarker,
  type PoseLandmarker,
} from './poseTracker'
import { useVisionModel } from './useVisionModel'

export interface UsePoseTrackingOptions {
  poseIndex?: number
  minConfidence?: number
  cadenceMs?: number
}

export interface PoseProcessResult {
  frame: PoseTrackingFrame
  inferenceMs: number | null
}

export function usePoseTracking(options: UsePoseTrackingOptions = {}) {
  const poseIndex = options.poseIndex ?? DEFAULT_POSE_INDEX
  const minConfidence = options.minConfidence ?? DEFAULT_MIN_POSE_CONFIDENCE
  const cadenceMs = options.cadenceMs ?? POSE_INFERENCE_INTERVAL_MS

  const {
    modelRef: poseLandmarkerRef,
    modelState: poseModelState,
    retryModel: retryPoseModel,
  } = useVisionModel<PoseLandmarker>({
    modelLabel: 'body-tracking',
    acquireModel: acquireSharedPoseLandmarker,
    releaseModel: releaseSharedPoseLandmarker,
  })

  const latestPoseFrameRef = useRef<PoseTrackingFrame>(EMPTY_POSE_TRACKING_FRAME)
  const lastPoseRunMsRef = useRef(-1)
  const lastPoseTimestampRef = useRef(-1)

  const processPoseFrame = useCallback(
    (video: HTMLVideoElement, nowMs: number): PoseProcessResult => {
      const landmarker = poseLandmarkerRef.current
      if (!landmarker) {
        latestPoseFrameRef.current = EMPTY_POSE_TRACKING_FRAME
        return { frame: EMPTY_POSE_TRACKING_FRAME, inferenceMs: null }
      }

      if (!shouldRunAtInterval(nowMs, lastPoseRunMsRef.current, cadenceMs)) {
        return { frame: latestPoseFrameRef.current, inferenceMs: null }
      }

      lastPoseRunMsRef.current = nowMs
      const timestampMs = getNextMonotonicTimestamp(nowMs, lastPoseTimestampRef.current)
      lastPoseTimestampRef.current = timestampMs

      const startMs = performance.now()
      try {
        const result = landmarker.detectForVideo(video, timestampMs)
        const inferenceMs = performance.now() - startMs
        const frame = extractPoseTrackingFrame(result, { poseIndex, minConfidence })
        latestPoseFrameRef.current = frame
        return { frame, inferenceMs }
      } catch (error) {
        const details = getErrorDetails(error)
        logger.error('tracking.pose.inference_error', {
          errorName: details.errorName,
          errorMessage: details.errorMessage,
        })
        latestPoseFrameRef.current = EMPTY_POSE_TRACKING_FRAME
        return { frame: EMPTY_POSE_TRACKING_FRAME, inferenceMs: null }
      }
    },
    [poseLandmarkerRef, poseIndex, minConfidence, cadenceMs],
  )

  const clearPoseFrame = useCallback(() => {
    latestPoseFrameRef.current = EMPTY_POSE_TRACKING_FRAME
    lastPoseRunMsRef.current = -1
  }, [])

  return {
    poseModelState,
    retryPoseModel,
    latestPoseFrameRef,
    processPoseFrame,
    clearPoseFrame,
  }
}
