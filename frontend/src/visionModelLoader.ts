import { FilesetResolver } from '@mediapipe/tasks-vision'

export type WasmFileset = Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>

export const MEDIAPIPE_VISION_VERSION = '1.3.0'

export const MEDIAPIPE_WASM_PATH =
  `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VISION_VERSION}/wasm`

const visionFilesetPromises = new Map<string, Promise<WasmFileset>>()

export function getSharedVisionFileset(wasmPath = MEDIAPIPE_WASM_PATH): Promise<WasmFileset> {
  const existing = visionFilesetPromises.get(wasmPath)
  if (existing) {
    return existing
  }

  const pending = FilesetResolver.forVisionTasks(wasmPath).catch((error) => {
    visionFilesetPromises.delete(wasmPath)
    throw error
  })
  visionFilesetPromises.set(wasmPath, pending)
  return pending
}

export interface SharedModelController<TModel extends { close: () => void }, TConfig> {
  getShared: (config?: TConfig) => Promise<TModel>
  acquireShared: (config?: TConfig) => Promise<TModel>
  releaseShared: () => void
  disposeShared: () => Promise<void>
}

export function createSharedModelLoader<
  TModel extends { close: () => void },
  TConfig = Record<string, never>,
>(
  createModel: (config?: TConfig) => Promise<TModel>,
): SharedModelController<TModel, TConfig> {
  let sharedPromise: Promise<TModel> | null = null
  let disposeTimerId: ReturnType<typeof setTimeout> | null = null

  const getShared = (config?: TConfig): Promise<TModel> => {
    if (!sharedPromise) {
      sharedPromise = createModel(config).catch((error) => {
        sharedPromise = null
        throw error
      })
    }

    return sharedPromise
  }

  const disposeShared = async (): Promise<void> => {
    if (disposeTimerId !== null) {
      clearTimeout(disposeTimerId)
      disposeTimerId = null
    }

    const currentPromise = sharedPromise
    sharedPromise = null

    if (!currentPromise) {
      return
    }

    try {
      const model = await currentPromise
      model.close()
    } catch {
      // Ignore errors from an already-failed load during cleanup.
    }
  }

  const acquireShared = (config?: TConfig): Promise<TModel> => {
    if (disposeTimerId !== null) {
      clearTimeout(disposeTimerId)
      disposeTimerId = null
    }

    return getShared(config)
  }

  const releaseShared = (): void => {
    if (disposeTimerId !== null) {
      return
    }

    disposeTimerId = setTimeout(() => {
      disposeTimerId = null
      void disposeShared()
    }, 0)
  }

  return {
    getShared,
    acquireShared,
    releaseShared,
    disposeShared,
  }
}
