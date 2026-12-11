import {
  acquireSharedPoseLandmarker,
  releaseSharedPoseLandmarker,
  type PoseLandmarker,
} from './poseTracker'
import { useVisionModel } from './useVisionModel'

export function usePoseTracking() {
  const {
    modelRef: poseLandmarkerRef,
    modelState: poseModelState,
    retryModel: retryPoseModel,
  } = useVisionModel<PoseLandmarker>({
    modelLabel: 'body-tracking',
    acquireModel: acquireSharedPoseLandmarker,
    releaseModel: releaseSharedPoseLandmarker,
  })

  return {
    poseLandmarkerRef,
    poseModelState,
    retryPoseModel,
  }
}
