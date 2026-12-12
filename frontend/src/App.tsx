import './App.css'
import { useCallback, useState } from 'react'
import { EMPTY_HAND_TRACKING_FRAME, type HandTrackingFrame } from './handLandmarks'
import { EMPTY_POSE_TRACKING_FRAME } from './poseLandmarks'
import { SYNTHETIC_TEST_STROKES, type StrokePath } from './strokeRenderer'
import { useCameraStream } from './useCameraStream'
import { useHandTracking } from './useHandTracking'
import { usePoseTracking } from './usePoseTracking'
import { useStageOverlay } from './useStageOverlay'

function App() {
  const [showCornerDots, setShowCornerDots] = useState(true)
  const [showFingerDots, setShowFingerDots] = useState(true)
  const [showPoseDots, setShowPoseDots] = useState(true)
  const [artworkStrokes, setArtworkStrokes] = useState<readonly StrokePath[]>(
    SYNTHETIC_TEST_STROKES,
  )

  const {
    videoRef,
    cameraState,
    videoDimensions,
    startCamera,
    retryCamera,
    stopCamera,
    handleLoadedMetadata,
  } = useCameraStream()

  const { stageRef, artworkCanvasRef, overlayCanvasRef, drawFrame } = useStageOverlay({
    videoDimensions,
    showCornerDots,
    showFingerDots,
    showPoseDots,
    artworkStrokes,
  })

  const { poseModelState, retryPoseModel, processPoseFrame, clearPoseFrame } =
    usePoseTracking()

  const handleTrackingFrame = useCallback(
    (handFrame: HandTrackingFrame, video: HTMLVideoElement, nowMs: number) => {
      const poseResult = processPoseFrame(video, nowMs)
      drawFrame({ handFrame, poseFrame: poseResult.frame })
      return { poseInferenceMs: poseResult.inferenceMs }
    },
    [processPoseFrame, drawFrame],
  )

  const handleTrackingReset = useCallback(() => {
    clearPoseFrame()
    drawFrame({
      handFrame: EMPTY_HAND_TRACKING_FRAME,
      poseFrame: EMPTY_POSE_TRACKING_FRAME,
    })
  }, [clearPoseFrame, drawFrame])

  const { modelState, retryHandModel, trackingStatsRef } = useHandTracking({
    videoRef,
    isCameraLive: cameraState.status === 'live',
    onFrame: handleTrackingFrame,
    onReset: handleTrackingReset,
  })

  const handleDrawTestPath = () => {
    setArtworkStrokes(SYNTHETIC_TEST_STROKES)
  }

  const handleClearArtwork = () => {
    setArtworkStrokes([])
  }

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
              onClick={handleDrawTestPath}
              disabled={artworkStrokes.length > 0}
            >
              draw test path
            </button>
            <button
              type="button"
              onClick={handleClearArtwork}
              disabled={artworkStrokes.length === 0}
            >
              clear artwork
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
