import './App.css'
import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import {
  CAMERA_ENDED_MESSAGE,
  CAMERA_UNAVAILABLE_MESSAGE,
  cameraReducer,
  getCameraErrorMessage,
  hasGetUserMedia,
  initialCameraState,
} from './cameraState'

import {
  getCanvasBackingSize,
  getContainedVideoRect,
  mapNormalizedPointToStage,
  type Point2D,
  type Size2D,
} from './videoGeometry'

import {
  getHandModelErrorMessage,
  handModelReducer,
  initialHandModelState,
} from './handModelState'

import {
  acquireSharedHandLandmarker,
  releaseSharedHandLandmarker,
  type HandLandmarker,
} from './handTracker'

import {
  extractHandDebugSample,
  type HandTipSample,
} from './handLandmarks'

import {
  getNextMonotonicTimestamp,
  shouldProcessVideoFrame,
} from './frameLoop'


interface CornerMarker {
  label: string
  point: { x: number; y: number }
  color: string
}

const CORNER_MARKERS: CornerMarker[] = [
  { label: '(0,0)', point: { x: 0, y: 0 }, color: '#ef4444' },
  { label: '(1,0)', point: { x: 1, y: 0 }, color: '#22c55e' },
  { label: '(0,1)', point: { x: 0, y: 1 }, color: '#3b82f6' },
  { label: '(1,1)', point: { x: 1, y: 1 }, color: '#eab308' },
]

interface OverlayRenderOptions {
  stageSize: Size2D
  videoDimensions: Size2D | null
  showCornerDots: boolean
  showFingerDots: boolean
  handSample: HandTipSample | null
}

function drawTipDot(
  ctx: CanvasRenderingContext2D,
  point: Point2D,
  color: string,
  radius: number,
) {
  ctx.beginPath()
  ctx.arc(point.x, point.y, radius, 0, Math.PI * 2)
  ctx.fillStyle = color
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = '#ffffff'
  ctx.stroke()
}

function renderOverlayCanvas(
  canvas: HTMLCanvasElement,
  options: OverlayRenderOptions,
): void {
  const { stageSize, videoDimensions, showCornerDots, showFingerDots, handSample } = options
  const backing = getCanvasBackingSize(stageSize, window.devicePixelRatio)
  if (!backing) return

  if (canvas.width !== backing.width || canvas.height !== backing.height) {
    canvas.width = backing.width
    canvas.height = backing.height
  }

  const ctx = canvas.getContext('2d')
  if (!ctx) return

  ctx.setTransform(backing.dpr, 0, 0, backing.dpr, 0, 0)
  ctx.clearRect(0, 0, stageSize.width, stageSize.height)

  if (!videoDimensions) {
    return
  }

  if (showCornerDots) {
    const videoRect = getContainedVideoRect(videoDimensions, stageSize)
    if (videoRect) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)'
      ctx.lineWidth = 2
      ctx.strokeRect(videoRect.x, videoRect.y, videoRect.width, videoRect.height)
    }

    for (const marker of CORNER_MARKERS) {
      const mapped = mapNormalizedPointToStage(marker.point, videoDimensions, stageSize)
      if (!mapped) continue

      ctx.beginPath()
      ctx.arc(mapped.x, mapped.y, 7, 0, Math.PI * 2)
      ctx.fillStyle = marker.color
      ctx.fill()
    }
  }

  if (showFingerDots && handSample) {
    const thumbPoint = mapNormalizedPointToStage(handSample.thumbTip, videoDimensions, stageSize)
    const indexPoint = mapNormalizedPointToStage(handSample.indexTip, videoDimensions, stageSize)

    if (thumbPoint) {
      drawTipDot(ctx, thumbPoint, '#f97316', 8)
    }

    if (indexPoint) {
      drawTipDot(ctx, indexPoint, '#06b6d4', 9)
    }
  }
}

function formatHandSummary(sample: HandTipSample | null): string {
  if (!sample) {
    return 'no hand'
  }

  if (sample.confidence === null) {
    return sample.handedness
  }

  return `${sample.handedness} ${Math.round(sample.confidence * 100)}%`
}
function stopStreamTracks(stream: MediaStream) {
  const tracks = stream.getTracks()
  for (const track of tracks) {
    track.stop()
  }
}

function App() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null)
  const [stageSize, setStageSize] = useState<Size2D>({ width: 0, height: 0 })
  const [videoDimensions, setVideoDimensions] = useState<Size2D | null>(null)
  const [showCornerDots, setShowCornerDots] = useState(true)
  const [showFingerDots, setShowFingerDots] = useState(true)
  const stageSizeRef = useRef<Size2D>({ width: 0, height: 0 })
  const videoDimensionsRef = useRef<Size2D | null>(null)
  const showCornerDotsRef = useRef(true)
  const showFingerDotsRef = useRef(true)
  const cleanupTrackListenersRef = useRef<(() => void) | null>(null)
  const cameraRequestRef = useRef(false)
  const handLandmarkerRef = useRef<HandLandmarker | null>(null)
  const [modelState, dispatchModel] = useReducer(handModelReducer, initialHandModelState)
  const requestIdRef = useRef(0)
  const isMountedRef = useRef(false)
  const [cameraState, dispatch] = useReducer(cameraReducer, initialCameraState)
  const latestHandSampleRef = useRef<HandTipSample | null>(null)
  const lastVideoTimeRef = useRef(-1)
  const lastInferenceTimestampRef = useRef(-1)
  const rafIdRef = useRef<number | null>(null)
  const trackingStatsRef = useRef<HTMLParagraphElement>(null)

    useEffect(() => {
    const stage = stageRef.current
    if (!stage) return

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (!entry) return

      const width = Math.round(entry.contentRect.width)
      const height = Math.round(entry.contentRect.height)

      setStageSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height },
      )
    })

    observer.observe(stage)

    return () => {
      observer.disconnect()
    }
  }, [])

  useEffect(() => {
    stageSizeRef.current = stageSize
    videoDimensionsRef.current = videoDimensions
    showCornerDotsRef.current = showCornerDots
    showFingerDotsRef.current = showFingerDots

    const canvas = overlayCanvasRef.current
    if (!canvas) return

    renderOverlayCanvas(canvas, {
      stageSize,
      videoDimensions,
      showCornerDots,
      showFingerDots,
      handSample: latestHandSampleRef.current,
    })
  }, [stageSize, videoDimensions, showCornerDots, showFingerDots])


    const loadHandModel = useCallback(async (isStillActive: () => boolean) => {
    if (handLandmarkerRef.current) return

    dispatchModel({ type: 'LOAD_START' })

    try {
      const landmarker = await acquireSharedHandLandmarker()
      if (!isStillActive()) return

      handLandmarkerRef.current = landmarker
      dispatchModel({ type: 'LOAD_SUCCESS' })
    } catch (error) {
      if (!isStillActive()) return

      const message = getHandModelErrorMessage(error)
      console.error('Hand model error:', message, error)
      dispatchModel({
        type: 'LOAD_FAILED',
        message,
      })
    }
  }, [])

  const retryHandModel = () => {
    void loadHandModel(() => isMountedRef.current)
  }

  useEffect(() => {
    let isEffectActive = true

    const startInitialLoad = async () => {
      await Promise.resolve()
      if (!isEffectActive) return
      await loadHandModel(() => isEffectActive && isMountedRef.current)
    }

    void startInitialLoad()

    return () => {
      isEffectActive = false
    }
  }, [loadHandModel])

    const isCameraLive = cameraState.status === 'live'
  const isModelReady = modelState.status === 'ready'

  useEffect(() => {
    if (!isCameraLive || !isModelReady) {
      return
    }

    let isLoopActive = true
    const statsElement = trackingStatsRef.current
    const canvas = overlayCanvasRef.current
    lastVideoTimeRef.current = -1
    let processedCount = 0
    let skippedCount = 0
    let lastStatsUpdateMs = 0

    const processFrame = () => {
      if (!isLoopActive) return

      const video = videoRef.current
      const landmarker = handLandmarkerRef.current

      if (video && landmarker) {
        if (
          shouldProcessVideoFrame({
            readyState: video.readyState,
            videoWidth: video.videoWidth,
            videoHeight: video.videoHeight,
            currentTime: video.currentTime,
            lastProcessedTime: lastVideoTimeRef.current,
          })
        ) {
          lastVideoTimeRef.current = video.currentTime
          const timestampMs = getNextMonotonicTimestamp(
            performance.now(),
            lastInferenceTimestampRef.current,
          )
          lastInferenceTimestampRef.current = timestampMs
          try {
            const result = landmarker.detectForVideo(video, timestampMs)
            latestHandSampleRef.current = extractHandDebugSample(result)
            processedCount += 1

            if (canvas) {
              renderOverlayCanvas(canvas, {
                stageSize: stageSizeRef.current,
                videoDimensions: videoDimensionsRef.current,
                showCornerDots: showCornerDotsRef.current,
                showFingerDots: showFingerDotsRef.current,
                handSample: latestHandSampleRef.current,
              })
            }
          } catch (error) {
            console.error('Hand inference error:', error)
          }
        } else {
          skippedCount += 1
        }

        const nowMs = performance.now()
        if (statsElement && nowMs - lastStatsUpdateMs >= 250) {
          lastStatsUpdateMs = nowMs
          const handSummary = formatHandSummary(latestHandSampleRef.current)
          statsElement.textContent =
            `Frames: ${processedCount} processed, ${skippedCount} skipped (${handSummary})`
        }
      }

      if (isLoopActive) {
        rafIdRef.current = requestAnimationFrame(processFrame)
      }
    }

    rafIdRef.current = requestAnimationFrame(processFrame)

    return () => {
      isLoopActive = false
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current)
        rafIdRef.current = null
      }
      latestHandSampleRef.current = null
      lastVideoTimeRef.current = -1
      if (canvas) {
        renderOverlayCanvas(canvas, {
          stageSize: stageSizeRef.current,
          videoDimensions: videoDimensionsRef.current,
          showCornerDots: showCornerDotsRef.current,
          showFingerDots: showFingerDotsRef.current,
          handSample: null,
        })
      }
      if (statsElement) {
        statsElement.textContent = 'Frames: idle'
      }
    }
  }, [isCameraLive, isModelReady])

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

    const mediaDevices = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
    if (!hasGetUserMedia(mediaDevices)) {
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
        stopStreamTracks(stream)
        return
      }

      const tracks = stream.getTracks()
      if (tracks.length === 0 || tracks.some((track) => track.readyState === 'ended')) {
        stopStreamTracks(stream)
        dispatch({
          type: 'REQUEST_FAILED',
          message: CAMERA_ENDED_MESSAGE,
        })
        return
      }

      if (!videoRef.current) {
        stopStreamTracks(stream)
        dispatch({ type: 'STOP' })
        return
      }

      clearActiveStream()
      streamRef.current = stream
      cleanupTrackListenersRef.current = attachTrackEndedListeners(stream)
      videoRef.current.srcObject = stream
      dispatch({ type: 'STREAM_READY' })
    } catch (error) {
      if (isRequestStale(currentRequestId)) {
        return
      }

      const message = getCameraErrorMessage(error)
      console.error('Camera error:', message, error)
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
    dispatch({ type: 'STOP' })
  }
  const handleLoadedMetadata = () => {
    const video = videoRef.current
    if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) {
      return
    }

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
      handLandmarkerRef.current = null
      releaseSharedHandLandmarker()
    }
  }, [clearActiveStream])

  const isError = cameraState.status === 'error'
  const isRequestingOrLive =
    cameraState.status === 'requesting' || cameraState.status === 'live'

  return (
    <main className="app-shell">
      <header className="topbar">
        <h1>Air Canvas</h1>
        <p className="camera-status" role="status" aria-live="polite">
          Camera Status: {cameraState.status}
        </p>
      </header>

      <div className="workspace">
        <aside className="sidebar" aria-busy={cameraState.status === 'requesting'}>
          <h2>Workspace</h2>
          <p>Camera controls will appear here.</p>
          <div className="camera-controls">
            <button
              type="button"
              onClick={isError ? retryCamera : startCamera}
              disabled={isRequestingOrLive}
            >
              {isError ? 'retry camera' : 'start camera'}
            </button>
            <button
              type="button"
              onClick={stopCamera}
              disabled={!isRequestingOrLive}
            >
              stop camera
            </button>
          </div>
          <p className="video-meta">
            Video Size:{' '}
            {videoDimensions
              ? `${videoDimensions.width} x ${videoDimensions.height}`
              : 'Not loaded'}
          </p>
          <label className="corner-toggle">
            <input
              type="checkbox"
              checked={showCornerDots}
              onChange={(event) => setShowCornerDots(event.target.checked)}
            />
            Show corner dots
          </label>
          <label className="corner-toggle">
            <input
              type="checkbox"
              checked={showFingerDots}
              onChange={(event) => setShowFingerDots(event.target.checked)}
            />
            Show index &amp; thumb dots
          </label>

                  <p className="model-status" role="status" aria-live="polite">
          Hand Model: {modelState.status}
        </p>

        <p className="tracking-stats" ref={trackingStatsRef}>
          Frames: idle
        </p>

        {modelState.errorMessage && (
          <div className="camera-error" role="alert">
            <p>{modelState.errorMessage}</p>
            <button
              type="button"
              className="retry-model-button"
              onClick={retryHandModel}
            >
              retry model
            </button>
          </div>
        )}

          {cameraState.errorMessage && (
            <div className="camera-error" role="alert">
              <p>{cameraState.errorMessage}</p>
            </div>
          )}
        </aside>

        <section className="studio" >
          <h2>Camera Preview</h2>
          <div className="camera-stage" ref={stageRef}>
            <video
              ref={videoRef}
              className="camera-video"
              onLoadedMetadata={handleLoadedMetadata}
              autoPlay
              playsInline
              muted
            />
          <canvas
            ref={overlayCanvasRef}
            className="camera-overlay"
            aria-hidden="true"
          />
          </div>
        </section>
      </div>
    </main>
  )
}

export default App