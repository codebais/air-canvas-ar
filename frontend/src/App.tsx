import './App.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  BRUSH_COLOR_PRESETS,
  DEFAULT_BRUSH_COLOR,
  DEFAULT_BRUSH_WIDTH,
  MAX_BRUSH_WIDTH,
  MIN_BRUSH_WIDTH,
  clampBrushWidth,
  freezeBrushStyle,
  getBrushColorLabel,
  normalizeBrushColor,
} from './brushSettings'
import {
  EMPTY_HAND_TRACKING_FRAME,
  type HandTrackingFrame,
  type TrackedHand,
} from './handLandmarks'
import { createPinchDrawingController } from './pinchDrawingController'
import {
  DEFAULT_MIN_POINT_DISTANCE,
  DEFAULT_SMOOTHING_WINDOW,
  MAX_MIN_POINT_DISTANCE,
  MAX_SMOOTHING_WINDOW,
  MIN_SMOOTHING_WINDOW,
} from './pointSmoother'
import { EMPTY_POSE_TRACKING_FRAME, type PoseBodyLandmarks } from './poseLandmarks'
import { resolveStudioShortcut } from './keyboardShortcuts'
import { PhysicsSandboxPanel } from './PhysicsSandboxPanel'
import {
  captureStageSnapshot,
  formatSnapshotBytes,
  type CapturedSnapshot,
  type SnapshotCaptureMode,
} from './snapshotCapture'
import {
  MAX_SNAPSHOT_TITLE_LENGTH,
  SnapshotUploadError,
  uploadSnapshotWithConsent,
  type SnapshotUploadSuccess,
} from './snapshotUpload'
import type {
  BodySegmentColliderSnapshot,
  HandColliderSnapshot,
  HeadColliderSnapshot,
  PhysicsBodyRenderSnapshot,
} from './stagePhysics'
import { type StrokePath } from './strokeRenderer'
import { useCameraStream } from './useCameraStream'
import { useHandTracking } from './useHandTracking'
import { usePoseTracking } from './usePoseTracking'
import { useStageOverlay } from './useStageOverlay'
import { useStagePhysics } from './useStagePhysics'
import { useStrokeDrawing } from './useStrokeDrawing'

function App() {
  const [showCornerDots, setShowCornerDots] = useState(true)
  const [showFingerDots, setShowFingerDots] = useState(true)
  const [showPoseDots, setShowPoseDots] = useState(true)
  const [showBodyColliders, setShowBodyColliders] = useState(false)
  const [isPinchDrawingEnabled, setIsPinchDrawingEnabled] = useState(true)
  const [spawnPhysicsOnRelease, setSpawnPhysicsOnRelease] = useState(true)
  const [brushColor, setBrushColor] = useState(DEFAULT_BRUSH_COLOR)
  const [brushWidth, setBrushWidth] = useState(DEFAULT_BRUSH_WIDTH)
  const [studioStatus, setStudioStatus] = useState(
    `Brush ready: ${getBrushColorLabel(DEFAULT_BRUSH_COLOR)}, ${DEFAULT_BRUSH_WIDTH}px`,
  )
  const [smoothingWindow, setSmoothingWindow] = useState(DEFAULT_SMOOTHING_WINDOW)
  const [minPointDistance, setMinPointDistance] = useState(DEFAULT_MIN_POINT_DISTANCE)
  const [snapshotCaptureMode, setSnapshotCaptureMode] =
    useState<SnapshotCaptureMode>('composite')
  const [capturedSnapshot, setCapturedSnapshot] =
    useState<CapturedSnapshot | null>(null)
  const [isCapturingSnapshot, setIsCapturingSnapshot] = useState(false)
  const [snapshotError, setSnapshotError] = useState<string | null>(null)
  const [hasUploadConsent, setHasUploadConsent] = useState(false)
  const [snapshotTitle, setSnapshotTitle] = useState('')
  const [isUploadingSnapshot, setIsUploadingSnapshot] = useState(false)
  const [uploadErrorMessage, setUploadErrorMessage] = useState<string | null>(null)
  const [uploadedSnapshotResult, setUploadedSnapshotResult] =
    useState<SnapshotUploadSuccess | null>(null)
  const activeSnapshotUrlRef = useRef<string | null>(null)
  const uploadAbortControllerRef = useRef<AbortController | null>(null)
  const drawActiveStrokeRef = useRef<((stroke: StrokePath | null) => void) | null>(null)
  const handleStrokeFinalizedRef = useRef<((stroke: StrokePath) => boolean) | null>(null)
  const getPhysicsBodiesRef = useRef<(() => readonly PhysicsBodyRenderSnapshot[]) | null>(null)
  const getHeadColliderRef = useRef<(() => HeadColliderSnapshot | null) | null>(null)
  const getBodySegmentCollidersRef = useRef<
    (() => readonly BodySegmentColliderSnapshot[]) | null
  >(null)
  const getHandColliderRef = useRef<(() => HandColliderSnapshot | null) | null>(null)
  const stepPhysicsAtRef = useRef<((nowMs: number) => boolean) | null>(null)
  const syncBodyProxiesFromTrackingRef = useRef<
    ((pose: PoseBodyLandmarks | null, hand: TrackedHand | null, nowMs?: number) => void) | null
  >(null)
  const clearTrackingProxiesRef = useRef<(() => void) | null>(null)
  const pinchControllerRef = useRef(createPinchDrawingController())
  const isPinchDrawingEnabledRef = useRef(isPinchDrawingEnabled)
  const spawnPhysicsOnReleaseRef = useRef(spawnPhysicsOnRelease)
  const brushColorRef = useRef(brushColor)
  const brushWidthRef = useRef(brushWidth)
  const dropBallButtonRef = useRef<HTMLButtonElement>(null)
  const undoPhysicsButtonRef = useRef<HTMLButtonElement>(null)
  const resetSimulationButtonRef = useRef<HTMLButtonElement>(null)
  const clearArtworkButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    isPinchDrawingEnabledRef.current = isPinchDrawingEnabled
  }, [isPinchDrawingEnabled])

  useEffect(() => {
    spawnPhysicsOnReleaseRef.current = spawnPhysicsOnRelease
  }, [spawnPhysicsOnRelease])

  useEffect(() => {
    brushColorRef.current = brushColor
  }, [brushColor])

  useEffect(() => {
    brushWidthRef.current = brushWidth
  }, [brushWidth])

  const handleActiveStrokeChange = useCallback((activeStroke: StrokePath | null) => {
    drawActiveStrokeRef.current?.(activeStroke)
  }, [])

  const handleStrokeFinalized = useCallback((stroke: StrokePath): boolean => {
    return handleStrokeFinalizedRef.current?.(stroke) ?? false
  }, [])

  const {
    completedStrokes,
    isStrokeActive,
    beginStroke,
    appendPoint,
    appendSyntheticPoint,
    finalizeStroke,
    removeCompletedStrokes,
    loadTestPath,
    clearArtwork,
  } = useStrokeDrawing({
    onActiveStrokeChange: handleActiveStrokeChange,
    onStrokeFinalized: handleStrokeFinalized,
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

  const readPhysicsBodies = useCallback(() => {
    return getPhysicsBodiesRef.current?.() ?? []
  }, [])

  const readHeadCollider = useCallback(() => {
    return getHeadColliderRef.current?.() ?? null
  }, [])

  const readBodySegmentColliders = useCallback(() => {
    return getBodySegmentCollidersRef.current?.() ?? []
  }, [])

  const readHandCollider = useCallback(() => {
    return getHandColliderRef.current?.() ?? null
  }, [])

  const {
    stageRef,
    artworkCanvasRef,
    overlayCanvasRef,
    stageSize,
    drawFrame,
    drawActiveStroke,
    redrawOverlay,
    mapHandPointToArtwork,
  } = useStageOverlay({
    videoDimensions,
    showCornerDots,
    showFingerDots,
    showPoseDots,
    showBodyColliders,
    artworkStrokes: completedStrokes,
    getPhysicsBodies: readPhysicsBodies,
    getHeadCollider: readHeadCollider,
    getBodySegmentColliders: readBodySegmentColliders,
    getHandCollider: readHandCollider,
  })

  useEffect(() => {
    drawActiveStrokeRef.current = drawActiveStroke
  }, [drawActiveStroke])

  const { poseModelState, retryPoseModel, processPoseFrame, clearPoseFrame } =
    usePoseTracking()

  const beginBrushStroke = useCallback(() => {
    const frozenBrush = freezeBrushStyle({
      color: brushColorRef.current,
      width: brushWidthRef.current,
    })
    beginStroke(frozenBrush)
  }, [beginStroke])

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
            beginStroke: beginBrushStroke,
            appendPoint,
            finalizeStroke,
          },
        )
        isPinching = pinchState.phase === 'pinching'
      }

      syncBodyProxiesFromTrackingRef.current?.(
        poseResult.frame.pose,
        handFrame.hand,
        nowMs,
      )
      stepPhysicsAtRef.current?.(nowMs)
      drawFrame({ handFrame, poseFrame: poseResult.frame, isPinching })
      return { poseInferenceMs: poseResult.inferenceMs }
    },
    [
      processPoseFrame,
      mapHandPointToArtwork,
      beginBrushStroke,
      appendPoint,
      finalizeStroke,
      drawFrame,
    ],
  )

  const handleTrackingAnimationTick = useCallback(
    (nowMs: number) => {
      if (stepPhysicsAtRef.current?.(nowMs)) {
        redrawOverlay()
      }
    },
    [redrawOverlay],
  )

  const handleTrackingReset = useCallback(() => {
    pinchControllerRef.current.interrupt({
      beginStroke: beginBrushStroke,
      appendPoint,
      finalizeStroke,
    })
    clearPoseFrame()
    clearTrackingProxiesRef.current?.()
    drawFrame({
      handFrame: EMPTY_HAND_TRACKING_FRAME,
      poseFrame: EMPTY_POSE_TRACKING_FRAME,
    })
  }, [beginBrushStroke, appendPoint, finalizeStroke, clearPoseFrame, drawFrame])

  const handleManualBeginStroke = () => {
    beginBrushStroke()
    setStudioStatus(
      `Started stroke with ${getBrushColorLabel(brushColor)}, ${brushWidth}px`,
    )
  }

  const handleManualFinalizeStroke = () => {
    const finalized = finalizeStroke()
    setStudioStatus(
      finalized ? 'Stroke completed and saved' : 'Discarded empty stroke',
    )
  }

  const handleDrawTestPath = () => {
    pinchControllerRef.current.reset()
    loadTestPath()
    setStudioStatus('Loaded sample test path')
  }

  const handleClearArtwork = () => {
    const wasClearFocused =
      document.activeElement === clearArtworkButtonRef.current
    pinchControllerRef.current.reset({ waitForOpen: true })
    const { clearedCompletedCount, hadActiveStroke } = clearArtwork()
    const { clearedDynamicCount } = clearStagePhysics()

    if (clearedCompletedCount > 0 || clearedDynamicCount > 0) {
      setStudioStatus(
        `Cleared ${clearedCompletedCount} static stroke(s) and ${clearedDynamicCount} physics body(ies)`,
      )
    } else if (hadActiveStroke) {
      setStudioStatus('Cleared active stroke')
    } else {
      setStudioStatus('Canvas is already clear')
    }

    // Keep keyboard users from losing focus when Clear disables itself.
    if (wasClearFocused) {
      window.requestAnimationFrame(() => {
        dropBallButtonRef.current?.focus()
      })
    }
  }

  const handleBrushColorChange = (rawColor: string) => {
    const nextColor = normalizeBrushColor(rawColor)
    brushColorRef.current = nextColor
    setBrushColor(nextColor)
    setStudioStatus(
      `Brush color set to ${getBrushColorLabel(nextColor)} (${brushWidth}px)`,
    )
  }

  const handleBrushWidthChange = (rawWidth: number) => {
    const nextWidth = clampBrushWidth(rawWidth)
    brushWidthRef.current = nextWidth
    setBrushWidth(nextWidth)
    setStudioStatus(
      `Brush size set to ${nextWidth} pixels (${getBrushColorLabel(brushColor)})`,
    )
  }

  const handleTogglePinchDrawing = (enabled: boolean) => {
    setIsPinchDrawingEnabled(enabled)
    if (enabled) {
      pinchControllerRef.current.reset({ waitForOpen: true })
    } else {
      pinchControllerRef.current.interrupt({
        beginStroke: beginBrushStroke,
        appendPoint,
        finalizeStroke,
      })
    }
    setStudioStatus(enabled ? 'Pinch drawing enabled' : 'Pinch drawing paused')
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
    onAnimationTick: handleTrackingAnimationTick,
    onReset: handleTrackingReset,
  })

  const {
    stepPhysicsAt,
    getPhysicsBodies,
    getHeadCollider,
    getBodySegmentColliders,
    getHandCollider,
    syncBodyProxiesFromTracking,
    clearTrackingProxies,
    dropStageBall,
    spawnStrokeToStage,
    dropStrokesToStage,
    undoLatestStrokeFromStage,
    clearStagePhysics,
    togglePauseSimulation,
    resetStageSimulation,
    dynamicBodyCount,
    undoableStrokeCount,
    isPhysicsPaused,
    physicsStatsRef,
  } = useStagePhysics({
    stageSize,
    videoDimensions,
    isExternalLoopActive:
      cameraState.status === 'live' && modelState.status === 'ready',
    onOverlayNeedsDraw: redrawOverlay,
  })

  useEffect(() => {
    stepPhysicsAtRef.current = stepPhysicsAt
    getPhysicsBodiesRef.current = getPhysicsBodies
    getHeadColliderRef.current = getHeadCollider
    getBodySegmentCollidersRef.current = getBodySegmentColliders
    getHandColliderRef.current = getHandCollider
    syncBodyProxiesFromTrackingRef.current = syncBodyProxiesFromTracking
    clearTrackingProxiesRef.current = clearTrackingProxies
    handleStrokeFinalizedRef.current = (stroke: StrokePath): boolean => {
      if (!spawnPhysicsOnReleaseRef.current) {
        return false
      }
      return spawnStrokeToStage(stroke) !== null
    }
  }, [
    stepPhysicsAt,
    getPhysicsBodies,
    getHeadCollider,
    getBodySegmentColliders,
    getHandCollider,
    syncBodyProxiesFromTracking,
    clearTrackingProxies,
    spawnStrokeToStage,
  ])

  const handleDropStageBall = () => {
    dropStageBall()
    setStudioStatus('Dropped test ball into stage world')
  }

  const handleDropStrokes = () => {
    const { spawnedStrokeIds, spawnedCount, verticesBefore, verticesAfter } =
      dropStrokesToStage(completedStrokes)
    if (spawnedCount > 0) {
      removeCompletedStrokes(spawnedStrokeIds)
    }
    setStudioStatus(
      spawnedCount > 0
        ? `Transferred ${spawnedCount} stroke ${spawnedCount === 1 ? 'body' : 'bodies'} to physics (vertices: ${verticesBefore} -> ${verticesAfter})`
        : 'Draw a multi-point stroke first to drop into physics',
    )
  }

  const handleUndoLatestPhysicsStroke = () => {
    const wasUndoFocused =
      document.activeElement === undoPhysicsButtonRef.current
    const result = undoLatestStrokeFromStage()

    if (result.undone) {
      setStudioStatus(
        result.remainingUndoCount > 0
          ? `Removed latest physics stroke (${result.remainingUndoCount} remaining in undo stack)`
          : 'Removed latest physics stroke',
      )
    } else if (result.skippedStaleIds > 0) {
      setStudioStatus('No live physics stroke left to undo (cleared stale history)')
    } else {
      setStudioStatus('No spawned physics stroke to undo')
    }

    if (wasUndoFocused && result.remainingUndoCount === 0) {
      window.requestAnimationFrame(() => {
        dropBallButtonRef.current?.focus()
      })
    }
  }

  const handleClearStagePhysics = () => {
    clearStagePhysics()
    setStudioStatus('Cleared stage physics bodies')
  }

  const handleToggleSimulationPause = () => {
    const paused = togglePauseSimulation()
    setStudioStatus(
      paused
        ? 'Simulation paused — physics objects held in place'
        : 'Simulation resumed',
    )
  }

  const handleResetSimulation = () => {
    const wasResetFocused =
      document.activeElement === resetSimulationButtonRef.current
    const { clearedDynamicCount } = resetStageSimulation()
    setStudioStatus(
      clearedDynamicCount > 0
        ? `Reset simulation (cleared ${clearedDynamicCount} physics body(ies))`
        : 'Simulation reset cleanly',
    )

    if (wasResetFocused) {
      window.requestAnimationFrame(() => {
        dropBallButtonRef.current?.focus()
      })
    }
  }

  useEffect(() => {
    return () => {
      uploadAbortControllerRef.current?.abort()
      uploadAbortControllerRef.current = null
      if (activeSnapshotUrlRef.current) {
        URL.revokeObjectURL(activeSnapshotUrlRef.current)
        activeSnapshotUrlRef.current = null
      }
    }
  }, [])

  const replaceCapturedSnapshot = useCallback((next: CapturedSnapshot | null) => {
    uploadAbortControllerRef.current?.abort()
    uploadAbortControllerRef.current = null
    if (activeSnapshotUrlRef.current) {
      URL.revokeObjectURL(activeSnapshotUrlRef.current)
    }
    activeSnapshotUrlRef.current = next?.objectUrl ?? null
    setCapturedSnapshot(next)
    // Require fresh explicit confirmation for every new capture.
    setHasUploadConsent(false)
    setUploadErrorMessage(null)
    setUploadedSnapshotResult(null)
  }, [])

  const handleCaptureSnapshot = async () => {
    if (isCapturingSnapshot) return

    setSnapshotError(null)
    setIsCapturingSnapshot(true)

    try {
      const snapshot = await captureStageSnapshot({
        stageSize,
        captureMode: snapshotCaptureMode,
        video: videoRef.current,
        videoDimensions,
        artworkCanvas: artworkCanvasRef.current,
        overlayCanvas: overlayCanvasRef.current,
        physicsBodies: readPhysicsBodies(),
        strokeCount: completedStrokes.length + (isStrokeActive ? 1 : 0),
        physicsBodyCount: dynamicBodyCount,
      })
      replaceCapturedSnapshot(snapshot)
      setStudioStatus(
        snapshot.captureMode === 'artwork-only'
          ? `Captured artwork-only preview (${snapshot.width} x ${snapshot.height}, ${formatSnapshotBytes(snapshot.byteSize)})`
          : `Captured camera + artwork preview (${snapshot.width} x ${snapshot.height}, ${formatSnapshotBytes(snapshot.byteSize)})`,
      )
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to capture snapshot.'
      setSnapshotError(message)
      setStudioStatus(message)
    } finally {
      setIsCapturingSnapshot(false)
    }
  }

  const handleDiscardSnapshot = () => {
    replaceCapturedSnapshot(null)
    setSnapshotTitle('')
    setSnapshotError(null)
    setIsUploadingSnapshot(false)
    setStudioStatus('Discarded local snapshot preview')
  }

  const handleConfirmUploadSnapshot = async () => {
    if (!capturedSnapshot || !hasUploadConsent || isUploadingSnapshot) {
      return
    }

    const controller = new AbortController()
    uploadAbortControllerRef.current = controller
    setIsUploadingSnapshot(true)
    setUploadErrorMessage(null)

    try {
      const uploaded = await uploadSnapshotWithConsent({
        snapshot: capturedSnapshot,
        hasExplicitConsent: hasUploadConsent,
        title: snapshotTitle,
        signal: controller.signal,
      })
      if (uploadAbortControllerRef.current !== controller) {
        return
      }
      setUploadedSnapshotResult(uploaded)
      setStudioStatus(`Snapshot uploaded (${uploaded.snapshot.id})`)
    } catch (error) {
      if (uploadAbortControllerRef.current !== controller) {
        return
      }
      const message =
        error instanceof SnapshotUploadError && error.requestId
          ? `${error.message} (Request ID: ${error.requestId})`
          : error instanceof Error
            ? error.message
            : 'Snapshot upload failed.'
      setUploadErrorMessage(message)
      setStudioStatus(message)
    } finally {
      if (uploadAbortControllerRef.current === controller) {
        uploadAbortControllerRef.current = null
        setIsUploadingSnapshot(false)
      }
    }
  }

  const toggleCameraShortcutRef = useRef<() => void>(() => {})
  const dropStageBallShortcutRef = useRef<() => void>(() => {})
  const undoStrokeShortcutRef = useRef<() => void>(() => {})
  const togglePauseShortcutRef = useRef<() => void>(() => {})
  const resetSimulationShortcutRef = useRef<() => void>(() => {})

  useEffect(() => {
    toggleCameraShortcutRef.current = () => {
      if (cameraState.status === 'requesting' || cameraState.status === 'live') {
        stopCamera()
      } else if (cameraState.status === 'error') {
        retryCamera()
      } else {
        startCamera()
      }
    }
    dropStageBallShortcutRef.current = () => {
      dropStageBall()
      setStudioStatus('Dropped test ball into stage world')
    }
    undoStrokeShortcutRef.current = () => {
      const result = undoLatestStrokeFromStage()
      if (result.undone) {
        setStudioStatus(
          result.remainingUndoCount > 0
            ? `Removed latest physics stroke (${result.remainingUndoCount} remaining in undo stack)`
            : 'Removed latest physics stroke',
        )
      } else if (result.skippedStaleIds > 0) {
        setStudioStatus('No live physics stroke left to undo (cleared stale history)')
      } else {
        setStudioStatus('No spawned physics stroke to undo')
      }
    }
    togglePauseShortcutRef.current = () => {
      const paused = togglePauseSimulation()
      setStudioStatus(
        paused
          ? 'Simulation paused — physics objects held in place'
          : 'Simulation resumed',
      )
    }
    resetSimulationShortcutRef.current = () => {
      const { clearedDynamicCount } = resetStageSimulation()
      setStudioStatus(
        clearedDynamicCount > 0
          ? `Reset simulation (cleared ${clearedDynamicCount} physics body(ies))`
          : 'Simulation reset cleanly',
      )
    }
  }, [
    cameraState.status,
    stopCamera,
    retryCamera,
    startCamera,
    dropStageBall,
    undoLatestStrokeFromStage,
    togglePauseSimulation,
    resetStageSimulation,
  ])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const action = resolveStudioShortcut({
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        targetTagName: target?.tagName ?? null,
        isContentEditable: Boolean(target?.isContentEditable),
      })
      if (!action) {
        return
      }

      event.preventDefault()
      if (action === 'toggle-camera') {
        toggleCameraShortcutRef.current()
      } else if (action === 'drop-ball') {
        dropStageBallShortcutRef.current()
      } else if (action === 'undo-stroke') {
        undoStrokeShortcutRef.current()
      } else if (action === 'toggle-pause') {
        togglePauseShortcutRef.current()
      } else if (action === 'reset-simulation') {
        resetSimulationShortcutRef.current()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [])

  const isError = cameraState.status === 'error'
  const isRequestingOrLive =
    cameraState.status === 'requesting' || cameraState.status === 'live'
  const physicsStatusLabel = isPhysicsPaused
    ? 'paused'
    : dynamicBodyCount > 0
      ? 'running'
      : 'ready'

  return (
    <main className="app-shell">
      <header className="topbar">
        <h1>Air Canvas</h1>
        <div className="topbar-badges">
          <p className="camera-status" role="status" aria-live="polite">
            Camera: {cameraState.status}
          </p>
          <p className="camera-status" role="status" aria-live="polite">
            Physics: {physicsStatusLabel}
          </p>
        </div>
      </header>

      <div className="workspace">
        <aside className="sidebar" aria-busy={cameraState.status === 'requesting'}>
          <section className="control-card" aria-label="Camera controls">
            <h2 className="control-card-title">Camera</h2>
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
          </section>

          <p className="studio-status" role="status" aria-live="polite">
            {studioStatus}
          </p>

          <section className="control-card" aria-label="Drawing and physics controls">
            <h2 className="control-card-title">Canvas &amp; Physics</h2>
            <div className="artwork-controls">
              <button
                ref={dropBallButtonRef}
                type="button"
                onClick={handleDropStageBall}
              >
                drop stage ball
              </button>
              <button
                type="button"
                onClick={handleToggleSimulationPause}
                aria-pressed={isPhysicsPaused}
              >
                {isPhysicsPaused ? 'resume physics' : 'pause physics'}
              </button>
              <button
                ref={undoPhysicsButtonRef}
                type="button"
                onClick={handleUndoLatestPhysicsStroke}
                disabled={undoableStrokeCount === 0}
              >
                undo physics stroke
              </button>
              <button
                ref={resetSimulationButtonRef}
                type="button"
                onClick={handleResetSimulation}
                disabled={dynamicBodyCount === 0 && !isPhysicsPaused}
              >
                reset simulation
              </button>
              <button
                type="button"
                onClick={handleDropStrokes}
                disabled={completedStrokes.length === 0}
              >
                drop strokes
              </button>
              <button
                type="button"
                onClick={handleClearStagePhysics}
                disabled={dynamicBodyCount === 0}
              >
                clear physics
              </button>
              <button
                ref={clearArtworkButtonRef}
                type="button"
                onClick={handleClearArtwork}
                disabled={
                  completedStrokes.length === 0 &&
                  !isStrokeActive &&
                  dynamicBodyCount === 0
                }
              >
                clear artwork
              </button>
            </div>

            <label className="corner-toggle">
              <input
                type="checkbox"
                checked={isPinchDrawingEnabled}
                onChange={(event) => handleTogglePinchDrawing(event.target.checked)}
              />
              Enable pinch drawing
            </label>

            <label className="corner-toggle">
              <input
                type="checkbox"
                checked={spawnPhysicsOnRelease}
                onChange={(event) => {
                  const enabled = event.target.checked
                  spawnPhysicsOnReleaseRef.current = enabled
                  setSpawnPhysicsOnRelease(enabled)
                  setStudioStatus(
                    enabled
                      ? 'Strokes drop to physics on release'
                      : 'Strokes stay static until dropped',
                  )
                }}
              />
              Release strokes to physics
            </label>

            <p className="video-meta">
              Completed strokes: {completedStrokes.length}
              {isStrokeActive ? ' (drawing...)' : ''} | Physics bodies: {dynamicBodyCount}
            </p>
          </section>

          <section className="control-card" aria-label="Snapshot capture">
            <h2 className="control-card-title">Snapshot</h2>
            <fieldset className="snapshot-mode-group">
              <legend>Capture mode</legend>
              <label className="snapshot-radio-row">
                <input
                  type="radio"
                  name="snapshot-capture-mode"
                  value="composite"
                  checked={snapshotCaptureMode === 'composite'}
                  onChange={() => setSnapshotCaptureMode('composite')}
                />
                Video + visible artwork
              </label>
              <label className="snapshot-radio-row">
                <input
                  type="radio"
                  name="snapshot-capture-mode"
                  value="artwork-only"
                  checked={snapshotCaptureMode === 'artwork-only'}
                  onChange={() => setSnapshotCaptureMode('artwork-only')}
                />
                Artwork only (no camera)
              </label>
            </fieldset>
            <button
              type="button"
              className="snapshot-capture-button"
              onClick={handleCaptureSnapshot}
              disabled={
                isCapturingSnapshot ||
                stageSize.width <= 0 ||
                stageSize.height <= 0
              }
            >
              {isCapturingSnapshot ? 'Capturing...' : 'Capture snapshot'}
            </button>
            {snapshotError && (
              <div className="camera-error" role="alert">
                <p>{snapshotError}</p>
              </div>
            )}
          </section>

          <section className="control-card brush-section" aria-label="Brush controls">
            <fieldset className="brush-fieldset">
              <legend>Brush &amp; Smoothing</legend>
              <div className="brush-swatches">
                {BRUSH_COLOR_PRESETS.map((preset) => {
                  const isSelected = brushColor === preset.value
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      className="brush-swatch"
                      style={{ backgroundColor: preset.value }}
                      aria-label={`Select ${preset.label} brush`}
                      aria-pressed={isSelected}
                      title={preset.label}
                      onClick={() => handleBrushColorChange(preset.value)}
                    >
                      {isSelected && (
                        <span className="brush-swatch-indicator" aria-hidden="true" />
                      )}
                    </button>
                  )
                })}
              </div>
            </fieldset>

            <div className="brush-color-picker-row">
              <label htmlFor="brush-color-input">
                Custom color ({getBrushColorLabel(brushColor)})
              </label>
              <input
                id="brush-color-input"
                type="color"
                value={brushColor}
                onChange={(event) => handleBrushColorChange(event.target.value)}
              />
            </div>

            <div className="slider-control">
              <label htmlFor="brush-size-range">
                Brush size: {brushWidth}px
              </label>
              <input
                id="brush-size-range"
                type="range"
                min={MIN_BRUSH_WIDTH}
                max={MAX_BRUSH_WIDTH}
                step={1}
                value={brushWidth}
                aria-valuetext={`${brushWidth} pixels`}
                onChange={(event) =>
                  handleBrushWidthChange(Number(event.target.value))
                }
              />
            </div>

            <div className="brush-preview-row">
              <span className="brush-preview-box" aria-hidden="true">
                <span
                  className="brush-preview-dot"
                  style={{
                    width: `${brushWidth}px`,
                    height: `${brushWidth}px`,
                    backgroundColor: brushColor,
                  }}
                />
              </span>
              <span>
                Active brush: {getBrushColorLabel(brushColor)}, {brushWidth}px
              </span>
            </div>

            <div className="slider-control">
              <label htmlFor="smoothing-window-range">
                Smoothing window: {smoothingWindow}
                {smoothingWindow === 1 ? ' (raw)' : ''}
              </label>
              <input
                id="smoothing-window-range"
                type="range"
                min={MIN_SMOOTHING_WINDOW}
                max={MAX_SMOOTHING_WINDOW}
                step={1}
                value={smoothingWindow}
                aria-valuetext={`${smoothingWindow} samples`}
                onChange={(event) => handleSmoothingWindowChange(Number(event.target.value))}
              />
            </div>

            <div className="slider-control">
              <label htmlFor="min-distance-range">
                Min point spacing: {minPointDistance.toFixed(3)}
              </label>
              <input
                id="min-distance-range"
                type="range"
                min={0}
                max={MAX_MIN_POINT_DISTANCE}
                step={0.001}
                value={minPointDistance}
                aria-valuetext={`${minPointDistance.toFixed(3)} stage units`}
                onChange={(event) => handleMinDistanceChange(Number(event.target.value))}
              />
            </div>
          </section>

          <details className="control-card debug-details">
            <summary className="debug-summary">Debug Overlays &amp; Manual Tools</summary>
            <div className="debug-details-body">
              <div className="artwork-controls">
                <button
                  type="button"
                  onClick={handleManualBeginStroke}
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
                  onClick={handleManualFinalizeStroke}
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
              </div>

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

              <label className="corner-toggle">
                <input
                  type="checkbox"
                  checked={showBodyColliders}
                  onChange={(event) => setShowBodyColliders(event.target.checked)}
                />
                Show body collider outlines
              </label>
            </div>
          </details>

          <section className="control-card" aria-label="System telemetry">
            <h2 className="control-card-title">Tracking &amp; Models</h2>
            <p className="model-status" role="status" aria-live="polite">
              Hand Model: {modelState.status}
            </p>
            <p className="model-status" role="status" aria-live="polite">
              Body Model: {poseModelState.status}
            </p>
            <p className="tracking-stats" ref={trackingStatsRef}>
              Frames: idle
            </p>
            <p className="tracking-stats" ref={physicsStatsRef}>
              Stage physics: idle
            </p>
          </section>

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
          <div className="studio-heading-row">
            <h2>Camera Preview</h2>
            <p className="shortcut-hints">
              Shortcuts: K camera &middot; P pause &middot; R reset &middot; B drop ball &middot; U / Ctrl+Z undo
            </p>
          </div>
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

          {capturedSnapshot && (
            <section
              className="control-card snapshot-preview-card"
              aria-label="Snapshot preview"
            >
              <div className="snapshot-preview-header">
                <h3>Snapshot Preview</h3>
                <span className="snapshot-preview-meta">
                  {capturedSnapshot.captureMode === 'artwork-only'
                    ? 'Artwork only'
                    : 'Video + artwork'}{' '}
                  &middot; {capturedSnapshot.width} x {capturedSnapshot.height}{' '}
                  &middot; {formatSnapshotBytes(capturedSnapshot.byteSize)}
                </span>
              </div>
              <div className="snapshot-preview-frame">
                <img
                  src={capturedSnapshot.objectUrl}
                  alt="Local snapshot preview"
                  className="snapshot-preview-image"
                />
              </div>
              <div className="snapshot-preview-actions">
                <button type="button" onClick={handleCaptureSnapshot}>
                  Retake
                </button>
                <a
                  className="snapshot-download-link"
                  href={capturedSnapshot.objectUrl}
                  download={`air-canvas-${capturedSnapshot.captureMode}-${capturedSnapshot.capturedAtIso.slice(0, 19).replace(/[:T]/g, '-')}.png`}
                >
                  Save PNG
                </a>
                <button type="button" onClick={handleDiscardSnapshot}>
                  Cancel &amp; discard
                </button>
              </div>
              <div className="snapshot-upload-panel">
                <div className="snapshot-title-field">
                  <label htmlFor="snapshot-title-input">
                    Snapshot title (optional)
                  </label>
                  <input
                    id="snapshot-title-input"
                    type="text"
                    maxLength={MAX_SNAPSHOT_TITLE_LENGTH}
                    placeholder="e.g. Air wave sketch"
                    value={snapshotTitle}
                    onChange={(event) => setSnapshotTitle(event.target.value)}
                  />
                </div>
                <label className="corner-toggle">
                  <input
                    type="checkbox"
                    checked={hasUploadConsent}
                    onChange={(event) => {
                      setHasUploadConsent(event.target.checked)
                      setUploadErrorMessage(null)
                    }}
                  />
                  I confirm uploading this single snapshot (camera video stays local)
                </label>
                <div className="snapshot-preview-actions">
                  <button
                    type="button"
                    className="snapshot-upload-button"
                    onClick={handleConfirmUploadSnapshot}
                    disabled={!hasUploadConsent || isUploadingSnapshot}
                  >
                    {isUploadingSnapshot ? 'Uploading...' : 'Confirm & upload snapshot'}
                  </button>
                </div>
                {uploadErrorMessage && (
                  <div className="camera-error" role="alert">
                    <p>{uploadErrorMessage}</p>
                  </div>
                )}
                {uploadedSnapshotResult && (
                  <div className="snapshot-upload-success" role="status" aria-live="polite">
                    <p>
                      Uploaded snapshot {uploadedSnapshotResult.snapshot.id}. Share link:{' '}
                      <code>{uploadedSnapshotResult.snapshot.share_url}</code>
                    </p>
                  </div>
                )}
              </div>
              <p className="snapshot-privacy-note">
                Stored locally in your browser preview until you check consent and confirm
                upload.
              </p>
            </section>
          )}

          <PhysicsSandboxPanel />
        </section>
      </div>
    </main>
  )
}

export default App
