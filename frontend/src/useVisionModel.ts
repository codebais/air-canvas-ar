import { useCallback, useEffect, useReducer, useRef } from 'react'
import {
  getHandModelErrorMessage,
  handModelReducer,
  initialHandModelState,
} from './handModelState'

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

      try {
        const model = await acquireModel()
        if (!isStillActive()) return

        modelRef.current = model
        dispatchModel({ type: 'LOAD_SUCCESS' })
      } catch (error) {
        if (!isStillActive()) return

        const message = getHandModelErrorMessage(error, modelLabel)
        console.error(`${modelLabel} model error:`, message, error)
        dispatchModel({
          type: 'LOAD_FAILED',
          message,
        })
      }
    },
    [acquireModel, modelLabel],
  )

  const retryModel = useCallback(() => {
    void loadModel(() => isMountedRef.current)
  }, [loadModel])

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
