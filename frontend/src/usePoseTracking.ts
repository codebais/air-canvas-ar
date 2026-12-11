import { useCallback, useRef } from 'react'
import {
  getNextMonotonicTimestamp,
  POSE_INFERENCE_INTERVAL_MS,
  shouldRunAtInterval,
} from './frameLoop'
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
    (video: HTMLVideoElement, nowMs: number): PoseTrackingFrame => {
      const landmarker = poseLandmarkerRef.current
      if (!landmarker) {
        latestPoseFrameRef.current = EMPTY_POSE_TRACKING_FRAME
        return EMPTY_POSE_TRACKING_FRAME
      }

      if (!shouldRunAtInterval(nowMs, lastPoseRunMsRef.current, cadenceMs)) {
        return latestPoseFrameRef.current
      }

      lastPoseRunMsRef.current = nowMs
      const timestampMs = getNextMonotonicTimestamp(nowMs, lastPoseTimestampRef.current)
      lastPoseTimestampRef.current = timestampMs

      try {
        const result = landmarker.detectForVideo(video, timestampMs)
        const frame = extractPoseTrackingFrame(result, { poseIndex, minConfidence })
        latestPoseFrameRef.current = frame
        return frame
      } catch (error) {
        console.error('Pose inference error:', error)
        latestPoseFrameRef.current = EMPTY_POSE_TRACKING_FRAME
        return EMPTY_POSE_TRACKING_FRAME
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
