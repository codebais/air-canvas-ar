import './App.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import { EMPTY_HAND_TRACKING_FRAME, type HandTrackingFrame } from './handLandmarks'
import { createPinchDrawingController } from './pinchDrawingController'
import {
  DEFAULT_MIN_POINT_DISTANCE,
  DEFAULT_SMOOTHING_WINDOW,
  MAX_MIN_POINT_DISTANCE,
  MAX_SMOOTHING_WINDOW,
  MIN_SMOOTHING_WINDOW,
} from './pointSmoother'
import { EMPTY_POSE_TRACKING_FRAME } from './poseLandmarks'
import { type StrokePath } from './strokeRenderer'
import { useCameraStream } from './useCameraStream'
import { useHandTracking } from './useHandTracking'
import { usePoseTracking } from './usePoseTracking'
import { useStageOverlay } from './useStageOverlay'
import { useStrokeDrawing } from './useStrokeDrawing'

function App() {
  const [showCornerDots, setShowCornerDots] = useState(true)
  const [showFingerDots, setShowFingerDots] = useState(true)
  const [showPoseDots, setShowPoseDots] = useState(true)
  const [isPinchDrawingEnabled, setIsPinchDrawingEnabled] = useState(true)
  const [smoothingWindow, setSmoothingWindow] = useState(DEFAULT_SMOOTHING_WINDOW)
  const [minPointDistance, setMinPointDistance] = useState(DEFAULT_MIN_POINT_DISTANCE)
  const drawActiveStrokeRef = useRef<((stroke: StrokePath | null) => void) | null>(null)
  const pinchControllerRef = useRef(createPinchDrawingController())
  const isPinchDrawingEnabledRef = useRef(isPinchDrawingEnabled)

  useEffect(() => {
    isPinchDrawingEnabledRef.current = isPinchDrawingEnabled
  }, [isPinchDrawingEnabled])

  const handleActiveStrokeChange = useCallback((activeStroke: StrokePath | null) => {
    drawActiveStrokeRef.current?.(activeStroke)
  }, [])

  const {
    completedStrokes,
    isStrokeActive,
    beginStroke,
    appendPoint,
    appendSyntheticPoint,
    finalizeStroke,
    loadTestPath,
    clearArtwork,
  } = useStrokeDrawing({
    onActiveStrokeChange: handleActiveStrokeChange,
  })

  const {
    videoRef,
    cameraState,
    videoDimensions,
    startCamera,
    retryCamera,
    stopCamera,
    handleLoadedMetadata,
  } = useCameraStream()

  const {
    stageRef,
    artworkCanvasRef,
    overlayCanvasRef,
    drawFrame,
    drawActiveStroke,
    mapHandPointToArtwork,
  } = useStageOverlay({
    videoDimensions,
    showCornerDots,
    showFingerDots,
    showPoseDots,
    artworkStrokes: completedStrokes,
  })

  useEffect(() => {
    drawActiveStrokeRef.current = drawActiveStroke
  }, [drawActiveStroke])

  const { poseModelState, retryPoseModel, processPoseFrame, clearPoseFrame } =
    usePoseTracking()

  const handleTrackingFrame = useCallback(
    (handFrame: HandTrackingFrame, video: HTMLVideoElement, nowMs: number) => {
      const poseResult = processPoseFrame(video, nowMs)

      let isPinching = false
      if (isPinchDrawingEnabledRef.current) {
        const artworkPoint = handFrame.hand
          ? mapHandPointToArtwork(handFrame.hand.indexTip)
          : null

        const pinchState = pinchControllerRef.current.step(
          handFrame.hand,
          artworkPoint,
          {
            beginStroke,
            appendPoint,
            finalizeStroke,
          },
        )
        isPinching = pinchState.phase === 'pinching'
      }

      drawFrame({ handFrame, poseFrame: poseResult.frame, isPinching })
      return { poseInferenceMs: poseResult.inferenceMs }
    },
    [processPoseFrame, mapHandPointToArtwork, beginStroke, appendPoint, finalizeStroke, drawFrame],
  )

  const handleTrackingReset = useCallback(() => {
    pinchControllerRef.current.interrupt({
      beginStroke,
      appendPoint,
      finalizeStroke,
    })
    clearPoseFrame()
    drawFrame({
      handFrame: EMPTY_HAND_TRACKING_FRAME,
      poseFrame: EMPTY_POSE_TRACKING_FRAME,
    })
  }, [beginStroke, appendPoint, finalizeStroke, clearPoseFrame, drawFrame])

  const handleDrawTestPath = () => {
    pinchControllerRef.current.reset()
    loadTestPath()
  }

  const handleClearArtwork = () => {
    pinchControllerRef.current.reset()
    clearArtwork()
  }

  const handleTogglePinchDrawing = (enabled: boolean) => {
    setIsPinchDrawingEnabled(enabled)
    if (!enabled) {
      pinchControllerRef.current.interrupt({
        beginStroke,
        appendPoint,
        finalizeStroke,
      })
    }
  }

  const handleSmoothingWindowChange = (windowSize: number) => {
    setSmoothingWindow(windowSize)
    pinchControllerRef.current.setSmoothingConfig({
      windowSize,
      minDistance: minPointDistance,
    })
  }

  const handleMinDistanceChange = (minDistance: number) => {
    setMinPointDistance(minDistance)
    pinchControllerRef.current.setSmoothingConfig({
      windowSize: smoothingWindow,
      minDistance,
    })
  }

  const { modelState, retryHandModel, trackingStatsRef } = useHandTracking({
    videoRef,
    isCameraLive: cameraState.status === 'live',
    onFrame: handleTrackingFrame,
    onReset: handleTrackingReset,
  })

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

          <div className="artwork-controls">
            <button
              type="button"
              onClick={() => beginStroke()}
              disabled={isStrokeActive}
            >
              start stroke
            </button>
            <button
              type="button"
              onClick={appendSyntheticPoint}
              disabled={!isStrokeActive}
            >
              append point
            </button>
            <button
              type="button"
              onClick={finalizeStroke}
              disabled={!isStrokeActive}
            >
              finalize stroke
            </button>
            <button
              type="button"
              onClick={handleDrawTestPath}
            >
              draw test path
            </button>
            <button
              type="button"
              onClick={handleClearArtwork}
              disabled={completedStrokes.length === 0 && !isStrokeActive}
            >
              clear artwork
            </button>
          </div>

          <p className="video-meta">
            Completed strokes: {completedStrokes.length}
            {isStrokeActive ? ' (drawing...)' : ''}
          </p>

          <p className="video-meta">
            Video Size:{' '}
            {videoDimensions
              ? `${videoDimensions.width} x ${videoDimensions.height}`
              : 'Not loaded'}
          </p>

          <label className="corner-toggle">
            <input
              type="checkbox"
              checked={isPinchDrawingEnabled}
              onChange={(event) => handleTogglePinchDrawing(event.target.checked)}
            />
            Enable pinch drawing
          </label>

          <label className="slider-control">
            <span>
              Smoothing window: {smoothingWindow}
              {smoothingWindow === 1 ? ' (raw)' : ''}
            </span>
            <input
              type="range"
              min={MIN_SMOOTHING_WINDOW}
              max={MAX_SMOOTHING_WINDOW}
              step={1}
              value={smoothingWindow}
              onChange={(event) => handleSmoothingWindowChange(Number(event.target.value))}
            />
          </label>

          <label className="slider-control">
            <span>Min point spacing: {minPointDistance.toFixed(3)}</span>
            <input
              type="range"
              min={0}
              max={MAX_MIN_POINT_DISTANCE}
              step={0.001}
              value={minPointDistance}
              onChange={(event) => handleMinDistanceChange(Number(event.target.value))}
            />
          </label>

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

          <label className="corner-toggle">
            <input
              type="checkbox"
              checked={showPoseDots}
              onChange={(event) => setShowPoseDots(event.target.checked)}
            />
            Show head &amp; arm dots
          </label>

          <p className="model-status" role="status" aria-live="polite">
            Hand Model: {modelState.status}
          </p>

          <p className="model-status" role="status" aria-live="polite">
            Body Model: {poseModelState.status}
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

          {poseModelState.errorMessage && (
            <div className="camera-error" role="alert">
              <p>{poseModelState.errorMessage}</p>
              <button
                type="button"
                className="retry-model-button"
                onClick={retryPoseModel}
              >
                retry body model
              </button>
            </div>
          )}

          {cameraState.errorMessage && (
            <div className="camera-error" role="alert">
              <p>{cameraState.errorMessage}</p>
            </div>
          )}
        </aside>

        <section className="studio">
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
              ref={artworkCanvasRef}
              className="camera-artwork"
              aria-hidden="true"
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
