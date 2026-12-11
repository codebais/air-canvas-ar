import {
  PoseLandmarker,
  type PoseLandmarkerResult,
} from '@mediapipe/tasks-vision'
import {
  createSharedModelLoader,
  getSharedVisionFileset,
  MEDIAPIPE_WASM_PATH,
} from './visionModelLoader'

export type { PoseLandmarker, PoseLandmarkerResult }

export const POSE_LANDMARKER_MODEL_PATH =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'

export interface PoseLandmarkerConfig {
  wasmPath?: string
  modelAssetPath?: string
  numPoses?: number
  minPoseDetectionConfidence?: number
  minPosePresenceConfidence?: number
  minTrackingConfidence?: number
}

export async function createPoseLandmarker(
  config: PoseLandmarkerConfig = {},
): Promise<PoseLandmarker> {
  const wasmPath = config.wasmPath ?? MEDIAPIPE_WASM_PATH
  const modelAssetPath = config.modelAssetPath ?? POSE_LANDMARKER_MODEL_PATH
  const numPoses = config.numPoses ?? 1

  const vision = await getSharedVisionFileset(wasmPath)

  return PoseLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath,
      delegate: 'GPU',
    },
    runningMode: 'VIDEO',
    numPoses,
    minPoseDetectionConfidence: config.minPoseDetectionConfidence ?? 0.5,
    minPosePresenceConfidence: config.minPosePresenceConfidence ?? 0.5,
    minTrackingConfidence: config.minTrackingConfidence ?? 0.5,
    outputSegmentationMasks: false,
  })
}

export function closePoseLandmarker(landmarker: PoseLandmarker | null): void {
  if (landmarker) {
    landmarker.close()
  }
}

const poseLoader = createSharedModelLoader<PoseLandmarker, PoseLandmarkerConfig>(
  createPoseLandmarker,
)

export const acquireSharedPoseLandmarker = poseLoader.acquireShared
export const releaseSharedPoseLandmarker = poseLoader.releaseShared
export const disposeSharedPoseLandmarker = poseLoader.disposeShared
