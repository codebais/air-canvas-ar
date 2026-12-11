import { useCallback, useEffect, useReducer, useRef } from 'react'
import {
  getHandModelErrorMessage,
  handModelReducer,
  initialHandModelState,
} from './handModelState'
import { getErrorDetails, logger } from './logger'

export interface UseVisionModelOptions<TModel> {
  modelLabel: string
  acquireModel: () => Promise<TModel>
  releaseModel: () => void
}

export function useVisionModel<TModel>({
  modelLabel,
  acquireModel,
  releaseModel,
}: UseVisionModelOptions<TModel>) {
  const modelRef = useRef<TModel | null>(null)
  const isMountedRef = useRef(false)
  const [modelState, dispatchModel] = useReducer(handModelReducer, initialHandModelState)

  const loadModel = useCallback(
    async (isStillActive: () => boolean) => {
      if (modelRef.current) return

      dispatchModel({ type: 'LOAD_START' })
      const loadStartMs = performance.now()
      logger.info('model.load.start', { model: modelLabel })

      try {
        const model = await acquireModel()
        if (!isStillActive()) return

        modelRef.current = model
        const durationMs = Math.round(performance.now() - loadStartMs)
        logger.info('model.load.ready', {
          model: modelLabel,
          durationMs,
        })
        dispatchModel({ type: 'LOAD_SUCCESS' })
      } catch (error) {
        if (!isStillActive()) return

        const durationMs = Math.round(performance.now() - loadStartMs)
        const message = getHandModelErrorMessage(error, modelLabel)
        const details = getErrorDetails(error)
        logger.error('model.load.failed', {
          model: modelLabel,
          durationMs,
          errorName: details.errorName,
          errorMessage: details.errorMessage,
          userMessage: message,
        })
        dispatchModel({
          type: 'LOAD_FAILED',
          message,
        })
      }
    },
    [acquireModel, modelLabel],
  )

  const retryModel = useCallback(() => {
    logger.info('model.load.retry', { model: modelLabel })
    void loadModel(() => isMountedRef.current)
  }, [loadModel, modelLabel])

  useEffect(() => {
    isMountedRef.current = true
    let isEffectActive = true

    const startInitialLoad = async () => {
      await Promise.resolve()
      if (!isEffectActive) return
      await loadModel(() => isEffectActive && isMountedRef.current)
    }

    void startInitialLoad()

    return () => {
      isMountedRef.current = false
      isEffectActive = false
      modelRef.current = null
      releaseModel()
    }
  }, [loadModel, releaseModel])

  return {
    modelRef,
    modelState,
    retryModel,
  }
}
