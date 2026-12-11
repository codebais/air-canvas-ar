import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import {
  CAMERA_ENDED_MESSAGE,
  CAMERA_UNAVAILABLE_MESSAGE,
  cameraReducer,
  getCameraErrorMessage,
  hasGetUserMedia,
  initialCameraState,
} from './cameraState'
import { getErrorDetails, logger } from './logger'
import type { Size2D } from './videoGeometry'

function stopStreamTracks(stream: MediaStream) {
  const tracks = stream.getTracks()
  for (const track of tracks) {
    track.stop()
  }
}

export function useCameraStream() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const cleanupTrackListenersRef = useRef<(() => void) | null>(null)
  const cameraRequestRef = useRef(false)
  const requestIdRef = useRef(0)
  const isMountedRef = useRef(false)

  const [cameraState, dispatch] = useReducer(cameraReducer, initialCameraState)
  const [videoDimensions, setVideoDimensions] = useState<Size2D | null>(null)

  const isRequestStale = (requestId: number) => {
    return !isMountedRef.current || requestId !== requestIdRef.current
  }

  const clearActiveStream = useCallback(() => {
    if (cleanupTrackListenersRef.current) {
      cleanupTrackListenersRef.current()
      cleanupTrackListenersRef.current = null
    }

    if (streamRef.current) {
      stopStreamTracks(streamRef.current)
      streamRef.current = null
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
  }, [])

  const attachTrackEndedListeners = (stream: MediaStream) => {
    const tracks = stream.getTracks()

    const handleTrackEnded = () => {
      if (!isMountedRef.current || streamRef.current !== stream) {
        return
      }

      clearActiveStream()
      setVideoDimensions(null)
      logger.warn('camera.track.ended', { reason: 'device_ended' })
      dispatch({ type: 'TRACK_ENDED' })
    }

    for (const track of tracks) {
      track.addEventListener('ended', handleTrackEnded)
    }

    return () => {
      for (const track of tracks) {
        track.removeEventListener('ended', handleTrackEnded)
      }
    }
  }

  const requestCameraStream = async (actionType: 'REQUEST_START' | 'RETRY_START') => {
    if (cameraRequestRef.current || streamRef.current) return

    dispatch({ type: actionType })
    setVideoDimensions(null)
    logger.info('camera.request.start', { action: actionType })

    const mediaDevices = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
    if (!hasGetUserMedia(mediaDevices)) {
      logger.error('camera.api.unavailable', { userMessage: CAMERA_UNAVAILABLE_MESSAGE })
      dispatch({
        type: 'REQUEST_FAILED',
        message: CAMERA_UNAVAILABLE_MESSAGE,
      })
      return
    }

    cameraRequestRef.current = true
    requestIdRef.current += 1
    const currentRequestId = requestIdRef.current

    try {
      const stream = await mediaDevices.getUserMedia({
        video: true,
      })

      if (isRequestStale(currentRequestId)) {
        logger.warn('camera.request.stale', { requestId: currentRequestId })
        stopStreamTracks(stream)
        return
      }

      const tracks = stream.getTracks()
      if (tracks.length === 0 || tracks.some((track) => track.readyState === 'ended')) {
        stopStreamTracks(stream)
        logger.error('camera.track.invalid', { trackCount: tracks.length })
        dispatch({
          type: 'REQUEST_FAILED',
          message: CAMERA_ENDED_MESSAGE,
        })
        return
      }

      if (!videoRef.current) {
        stopStreamTracks(stream)
        logger.warn('camera.video.missing', { requestId: currentRequestId })
        dispatch({ type: 'STOP' })
        return
      }

      clearActiveStream()
      streamRef.current = stream
      cleanupTrackListenersRef.current = attachTrackEndedListeners(stream)
      videoRef.current.srcObject = stream
      logger.info('camera.stream.live', { trackCount: tracks.length })
      dispatch({ type: 'STREAM_READY' })
    } catch (error) {
      if (isRequestStale(currentRequestId)) {
        return
      }

      const message = getCameraErrorMessage(error)
      const details = getErrorDetails(error)
      logger.error('camera.request.failed', {
        errorName: details.errorName,
        errorMessage: details.errorMessage,
        userMessage: message,
      })
      dispatch({
        type: 'REQUEST_FAILED',
        message,
      })
    } finally {
      if (currentRequestId === requestIdRef.current) {
        cameraRequestRef.current = false
      }
    }
  }

  const startCamera = () => {
    void requestCameraStream('REQUEST_START')
  }

  const retryCamera = () => {
    void requestCameraStream('RETRY_START')
  }

  const stopCamera = () => {
    requestIdRef.current += 1
    cameraRequestRef.current = false
    clearActiveStream()
    setVideoDimensions(null)
    logger.info('camera.stream.stop', { reason: 'user_stop' })
    dispatch({ type: 'STOP' })
  }

  const handleLoadedMetadata = () => {
    const video = videoRef.current
    if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) {
      return
    }

    logger.info('camera.metadata.loaded', {
      width: video.videoWidth,
      height: video.videoHeight,
    })

    setVideoDimensions({
      width: video.videoWidth,
      height: video.videoHeight,
    })
  }

  useEffect(() => {
    isMountedRef.current = true

    return () => {
      isMountedRef.current = false
      requestIdRef.current += 1
      cameraRequestRef.current = false
      clearActiveStream()
    }
  }, [clearActiveStream])

  return {
    videoRef,
    cameraState,
    videoDimensions,
    startCamera,
    retryCamera,
    stopCamera,
    handleLoadedMetadata,
  }
}
