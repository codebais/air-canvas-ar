import { FilesetResolver, HandLandmarker, type HandLandmarkerResult, } from '@mediapipe/tasks-vision'

export type { HandLandmarker, HandLandmarkerResult }

export const MEDIAPIPE_VISION_VERSION = '1.3.0'

export const HAND_LANDMARKER_WASM_PATH =
  `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VISION_VERSION}/wasm`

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

  const vision = await FilesetResolver.forVisionTasks(wasmPath)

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

let sharedLandmarkerPromise: Promise<HandLandmarker> | null = null
let disposeTimerId: ReturnType<typeof setTimeout> | null = null

export function getSharedHandLandmarker(
  config: HandLandmarkerConfig = {},
): Promise<HandLandmarker> {
  if (!sharedLandmarkerPromise) {
    sharedLandmarkerPromise = createHandLandmarker(config).catch((error) => {
      sharedLandmarkerPromise = null
      throw error
    })
  }

  return sharedLandmarkerPromise
}

export async function disposeSharedHandLandmarker(): Promise<void> {
  if (disposeTimerId !== null) {
    clearTimeout(disposeTimerId)
    disposeTimerId = null
  }

  const currentPromise = sharedLandmarkerPromise
  sharedLandmarkerPromise = null

  if (!currentPromise) {
    return
  }

  try {
    const landmarker = await currentPromise
    closeHandLandmarker(landmarker)
  } catch {
    // Ignore errors from an already-failed load during cleanup.
  }
}

export function acquireSharedHandLandmarker(
  config: HandLandmarkerConfig = {},
): Promise<HandLandmarker> {
  if (disposeTimerId !== null) {
    clearTimeout(disposeTimerId)
    disposeTimerId = null
  }

  return getSharedHandLandmarker(config)
}

export function releaseSharedHandLandmarker(): void {
  if (disposeTimerId !== null) {
    return
  }

  disposeTimerId = setTimeout(() => {
    disposeTimerId = null
    void disposeSharedHandLandmarker()
  }, 0)
}