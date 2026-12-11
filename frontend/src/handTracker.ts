import {
  HandLandmarker,
  type HandLandmarkerResult,
} from '@mediapipe/tasks-vision'
import {
  createSharedModelLoader,
  getSharedVisionFileset,
  MEDIAPIPE_VISION_VERSION,
  MEDIAPIPE_WASM_PATH,
} from './visionModelLoader'

export { MEDIAPIPE_VISION_VERSION }
export type { HandLandmarker, HandLandmarkerResult }

export const HAND_LANDMARKER_WASM_PATH = MEDIAPIPE_WASM_PATH

export const HAND_LANDMARKER_MODEL_PATH =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'

export interface HandLandmarkerConfig {
  wasmPath?: string
  modelAssetPath?: string
  numHands?: number
}

export async function createHandLandmarker(
  config: HandLandmarkerConfig = {},
): Promise<HandLandmarker> {
  const wasmPath = config.wasmPath ?? HAND_LANDMARKER_WASM_PATH
  const modelAssetPath = config.modelAssetPath ?? HAND_LANDMARKER_MODEL_PATH
  const numHands = config.numHands ?? 1

  const vision = await getSharedVisionFileset(wasmPath)

  return HandLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath,
      delegate: 'GPU',
    },
    runningMode: 'VIDEO',
    numHands,
  })
}

export function closeHandLandmarker(landmarker: HandLandmarker | null): void {
  if (landmarker) {
    landmarker.close()
  }
}

const handLoader = createSharedModelLoader<HandLandmarker, HandLandmarkerConfig>(
  createHandLandmarker,
)

export const getSharedHandLandmarker = handLoader.getShared
export const acquireSharedHandLandmarker = handLoader.acquireShared
export const releaseSharedHandLandmarker = handLoader.releaseShared
export const disposeSharedHandLandmarker = handLoader.disposeShared
