import './App.css'
import { useState } from 'react'
import { useCameraStream } from './useCameraStream'
import { useHandTracking } from './useHandTracking'
import { usePoseTracking } from './usePoseTracking'
import { useStageOverlay } from './useStageOverlay'

function App() {
  const [showCornerDots, setShowCornerDots] = useState(true)
  const [showFingerDots, setShowFingerDots] = useState(true)

  const {
    videoRef,
    cameraState,
    videoDimensions,
    startCamera,
    retryCamera,
    stopCamera,
    handleLoadedMetadata,
  } = useCameraStream()

  const { stageRef, overlayCanvasRef, drawFrame } = useStageOverlay({
    videoDimensions,
    showCornerDots,
    showFingerDots,
  })

  const { modelState, retryHandModel, trackingStatsRef } = useHandTracking({
    videoRef,
    isCameraLive: cameraState.status === 'live',
    onFrame: drawFrame,
  })

  const { poseModelState, retryPoseModel } = usePoseTracking()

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
