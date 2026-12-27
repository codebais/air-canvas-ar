import { useCallback, useEffect, useRef, useState } from 'react'
import { createColliderActivationController } from './colliderActivation'
import type { TrackedHand } from './handLandmarks'
import { logger } from './logger'
import type { PoseBodyLandmarks } from './poseLandmarks'
import {
  STAGE_RESIZE_POLICY,
  createStagePhysicsWorld,
  getVideoAlignedSpawnPoint,
  type BodySegmentColliderSnapshot,
  type HandColliderSnapshot,
  type HeadColliderSnapshot,
  type PhysicsBodyRenderSnapshot,
  type StagePhysicsDiagnostics,
  type UndoStrokeBodyResult,
} from './stagePhysics'
import { transferExistingStrokesToPhysics } from './strokeOwnership'
import type { StrokePath } from './strokeRenderer'
import type { Size2D } from './videoGeometry'

export interface UseStagePhysicsOptions {
  stageSize: Size2D
  videoDimensions: Size2D | null
  isExternalLoopActive: boolean
  onOverlayNeedsDraw: () => void
}

export function useStagePhysics({
  stageSize,
  videoDimensions,
  isExternalLoopActive,
  onOverlayNeedsDraw,
}: UseStagePhysicsOptions) {
  const worldRef = useRef<ReturnType<typeof createStagePhysicsWorld> | null>(null)
  const activationControllerRef = useRef(createColliderActivationController())
  const rafIdRef = useRef<number | null>(null)
  const physicsStatsRef = useRef<HTMLParagraphElement>(null)
  const lastUiUpdateMsRef = useRef(0)

  const stageSizeRef = useRef(stageSize)
  const videoDimensionsRef = useRef(videoDimensions)
  const onOverlayNeedsDrawRef = useRef(onOverlayNeedsDraw)

  const [hasDynamicBodies, setHasDynamicBodies] = useState(false)
  const [dynamicBodyCount, setDynamicBodyCount] = useState(0)
  const [undoableStrokeCount, setUndoableStrokeCount] = useState(0)
  const [isPhysicsPaused, setIsPhysicsPaused] = useState(false)

  const syncUiFromDiagnostics = useCallback((diag: StagePhysicsDiagnostics) => {
    setHasDynamicBodies(diag.dynamicBodyCount > 0)
    setDynamicBodyCount((prev) =>
      prev === diag.dynamicBodyCount ? prev : diag.dynamicBodyCount,
    )
    setUndoableStrokeCount((prev) =>
      prev === diag.undoStackCount ? prev : diag.undoStackCount,
    )
    setIsPhysicsPaused((prev) => (prev === diag.isPaused ? prev : diag.isPaused))
  }, [])

  useEffect(() => {
    stageSizeRef.current = stageSize
    videoDimensionsRef.current = videoDimensions
    onOverlayNeedsDrawRef.current = onOverlayNeedsDraw
  }, [stageSize, videoDimensions, onOverlayNeedsDraw])

  const updateTelemetryText = useCallback(
    (nowMs: number, force = false) => {
      const world = worldRef.current
      const el = physicsStatsRef.current
      if (!world || !el) return

      if (!force && nowMs - lastUiUpdateMsRef.current < 250) {
        return
      }
      lastUiUpdateMsRef.current = nowMs

      const diag = world.getDiagnostics()
      if (diag.isPaused) {
        el.textContent = `Stage physics: paused (${diag.dynamicBodyCount}/${diag.maxDynamicBodies} body(ies) | Substeps: ${diag.totalSubsteps})`
      } else {
        el.textContent =
          diag.dynamicBodyCount === 0
            ? 'Stage physics: idle'
            : `Stage physics: ${diag.dynamicBodyCount}/${diag.maxDynamicBodies} body(ies) | Parts: ${diag.dynamicPartCount}/${diag.maxWorldParts} | Substeps: ${diag.totalSubsteps}`
      }
    },
    [],
  )

  useEffect(() => {
    if (stageSize.width <= 0 || stageSize.height <= 0) {
      return
    }

    if (!worldRef.current || worldRef.current.isDisposed()) {
      worldRef.current = createStagePhysicsWorld(stageSize)
      updateTelemetryText(performance.now(), true)
      onOverlayNeedsDrawRef.current()
      return
    }

    const previousSize = worldRef.current.getDiagnostics().stageSize
    if (worldRef.current.rebuildForResize(stageSize)) {
      activationControllerRef.current.reset()
      logger.info('physics.world.rebuilt_on_resize', {
        policy: STAGE_RESIZE_POLICY,
        fromWidth: previousSize.width,
        fromHeight: previousSize.height,
        toWidth: stageSize.width,
        toHeight: stageSize.height,
      })
      setHasDynamicBodies(false)
      setDynamicBodyCount(0)
      setUndoableStrokeCount(0)
      setIsPhysicsPaused(false)
      updateTelemetryText(performance.now(), true)
      onOverlayNeedsDrawRef.current()
    }
  }, [stageSize, updateTelemetryText])

  useEffect(() => {
    const activationController = activationControllerRef.current
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current)
        rafIdRef.current = null
      }
      activationController.reset()
      worldRef.current?.dispose()
      worldRef.current = null
    }
  }, [])

  useEffect(() => {
    worldRef.current?.resetTiming()
  }, [isExternalLoopActive])

  const stepPhysicsAt = useCallback(
    (nowMs: number): boolean => {
      const world = worldRef.current
      if (!world || world.isDisposed()) {
        return false
      }

      const hadDynamicBefore = world.getDiagnostics().dynamicBodyCount > 0
      const staleBefore = world.getDiagnostics().staleColliderRemovalCount
      const stepped = world.stepAtTimestamp(nowMs)
      const pruned = world.pruneOffstageDynamicBodies()
      const diag = world.getDiagnostics()

      if (diag.dynamicBodyCount === 0) {
        syncUiFromDiagnostics(diag)
        updateTelemetryText(nowMs, true)
      } else {
        syncUiFromDiagnostics(diag)
        updateTelemetryText(nowMs)
      }

      return (
        stepped ||
        (hadDynamicBefore && pruned > 0) ||
        diag.staleColliderRemovalCount > staleBefore
      )
    },
    [syncUiFromDiagnostics, updateTelemetryText],
  )

  // Only run a fallback RAF loop when no camera tracking loop is driving ticks.
  useEffect(() => {
    if (isExternalLoopActive || !hasDynamicBodies || isPhysicsPaused) {
      return
    }

    let isLoopActive = true
    worldRef.current?.resetTiming()

    const tick = (nowMs: number) => {
      if (!isLoopActive) return
      stepPhysicsAt(nowMs)
      onOverlayNeedsDrawRef.current()
      if (isLoopActive) {
        rafIdRef.current = requestAnimationFrame(tick)
      }
    }

    rafIdRef.current = requestAnimationFrame(tick)

    return () => {
      isLoopActive = false
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current)
        rafIdRef.current = null
      }
      worldRef.current?.resetTiming()
    }
  }, [isExternalLoopActive, hasDynamicBodies, isPhysicsPaused, stepPhysicsAt])

  const getPhysicsBodies = useCallback((): readonly PhysicsBodyRenderSnapshot[] => {
    return worldRef.current?.getRenderBodies() ?? []
  }, [])

  const getHeadCollider = useCallback((): HeadColliderSnapshot | null => {
    return worldRef.current?.getHeadCollider() ?? null
  }, [])

  const getBodySegmentColliders = useCallback(
    (): readonly BodySegmentColliderSnapshot[] => {
      return worldRef.current?.getBodySegmentColliders() ?? []
    },
    [],
  )

  const getHandCollider = useCallback((): HandColliderSnapshot | null => {
    return worldRef.current?.getHandCollider() ?? null
  }, [])

  const syncBodyProxiesFromTracking = useCallback(
    (
      pose: PoseBodyLandmarks | null | undefined,
      hand?: TrackedHand | null,
      nowMs = performance.now(),
    ) => {
      const world = worldRef.current
      if (!world || world.isDisposed()) {
        return
      }

      const activated = activationControllerRef.current.step({
        pose,
        hand,
        videoDimensions: videoDimensionsRef.current,
        stageSize: stageSizeRef.current,
        nowMs,
      })

      world.queueMovingProxyTargets(
        {
          head: activated.head,
          segments: activated.segments,
          hand: activated.hand,
        },
        nowMs,
      )
    },
    [],
  )

  const clearTrackingProxies = useCallback(() => {
    activationControllerRef.current.reset()
    worldRef.current?.clearTrackingColliders()
  }, [])

  const dropStageBall = useCallback(() => {
    const currentStage = stageSizeRef.current
    if (currentStage.width <= 0 || currentStage.height <= 0) {
      return
    }

    if (!worldRef.current || worldRef.current.isDisposed()) {
      worldRef.current = createStagePhysicsWorld(currentStage)
    }

    const spawnPoint = getVideoAlignedSpawnPoint(
      currentStage,
      videoDimensionsRef.current,
    )
    if (!spawnPoint) return

    const previousDynamicCount = worldRef.current.getDiagnostics().dynamicBodyCount
    worldRef.current.spawnBall({ position: spawnPoint })
    if (previousDynamicCount === 0) {
      worldRef.current.resetTiming()
    }
    const diag = worldRef.current.getDiagnostics()
    syncUiFromDiagnostics(diag)
    updateTelemetryText(performance.now(), true)
    onOverlayNeedsDrawRef.current()
  }, [syncUiFromDiagnostics, updateTelemetryText])

  const spawnStrokeToStage = useCallback(
    (stroke: StrokePath): PhysicsBodyRenderSnapshot | null => {
      const currentStage = stageSizeRef.current
      if (currentStage.width <= 0 || currentStage.height <= 0) {
        return null
      }

      if (!worldRef.current || worldRef.current.isDisposed()) {
        worldRef.current = createStagePhysicsWorld(currentStage)
      }

      const previousDynamicCount = worldRef.current.getDiagnostics().dynamicBodyCount
      const snapshot = worldRef.current.spawnStrokeBody(stroke)
      if (!snapshot) {
        return null
      }

      if (previousDynamicCount === 0) {
        worldRef.current.resetTiming()
      }
      const diag = worldRef.current.getDiagnostics()
      syncUiFromDiagnostics(diag)
      updateTelemetryText(performance.now(), true)
      onOverlayNeedsDrawRef.current()
      return snapshot
    },
    [syncUiFromDiagnostics, updateTelemetryText],
  )

  const dropStrokesToStage = useCallback(
    (strokes: readonly StrokePath[]) => {
      const currentStage = stageSizeRef.current
      if (currentStage.width <= 0 || currentStage.height <= 0) {
        return {
          spawnedStrokeIds: [] as string[],
          spawnedCount: 0,
          verticesBefore: 0,
          verticesAfter: 0,
        }
      }

      if (!worldRef.current || worldRef.current.isDisposed()) {
        worldRef.current = createStagePhysicsWorld(currentStage)
      }

      const world = worldRef.current
      const previousDynamicCount = world.getDiagnostics().dynamicBodyCount
      const transferred = transferExistingStrokesToPhysics(strokes, (stroke) =>
        world.spawnStrokeBody(stroke),
      )

      if (transferred.spawnedBodies.length > 0) {
        if (previousDynamicCount === 0) {
          world.resetTiming()
        }
        const diag = world.getDiagnostics()
        syncUiFromDiagnostics(diag)
        updateTelemetryText(performance.now(), true)
        onOverlayNeedsDrawRef.current()
      }

      return {
        spawnedStrokeIds: transferred.spawnedStrokeIds,
        spawnedCount: transferred.spawnedBodies.length,
        verticesBefore: transferred.verticesBefore,
        verticesAfter: transferred.verticesAfter,
      }
    },
    [syncUiFromDiagnostics, updateTelemetryText],
  )

  const undoLatestStrokeFromStage = useCallback((): UndoStrokeBodyResult => {
    const world = worldRef.current
    if (!world || world.isDisposed()) {
      setUndoableStrokeCount(0)
      return {
        undone: false,
        removedBody: null,
        skippedStaleIds: 0,
        remainingUndoCount: 0,
      }
    }

    const result = world.undoLatestStrokeBody()
    const diag = world.getDiagnostics()
    syncUiFromDiagnostics(diag)
    updateTelemetryText(performance.now(), true)
    if (result.undone) {
      onOverlayNeedsDrawRef.current()
    }
    return result
  }, [syncUiFromDiagnostics, updateTelemetryText])

  const clearStagePhysics = useCallback(() => {
    const world = worldRef.current
    if (!world || world.isDisposed()) {
      return { clearedDynamicCount: 0 }
    }

    const clearedDynamicCount = world.getDiagnostics().dynamicBodyCount
    world.clearDynamicBodies()
    syncUiFromDiagnostics(world.getDiagnostics())
    updateTelemetryText(performance.now(), true)
    onOverlayNeedsDrawRef.current()
    return { clearedDynamicCount }
  }, [syncUiFromDiagnostics, updateTelemetryText])

  const togglePauseSimulation = useCallback((): boolean => {
    const currentStage = stageSizeRef.current
    if (
      (!worldRef.current || worldRef.current.isDisposed()) &&
      currentStage.width > 0 &&
      currentStage.height > 0
    ) {
      worldRef.current = createStagePhysicsWorld(currentStage)
    }

    const world = worldRef.current
    if (!world || world.isDisposed()) {
      return false
    }

    const nextPaused = world.setPaused(!world.isPaused())
    syncUiFromDiagnostics(world.getDiagnostics())
    updateTelemetryText(performance.now(), true)
    onOverlayNeedsDrawRef.current()
    return nextPaused
  }, [syncUiFromDiagnostics, updateTelemetryText])

  const resetStageSimulation = useCallback(() => {
    const world = worldRef.current
    if (!world || world.isDisposed()) {
      setIsPhysicsPaused(false)
      setDynamicBodyCount(0)
      setHasDynamicBodies(false)
      setUndoableStrokeCount(0)
      return { clearedDynamicCount: 0 }
    }

    const result = world.resetSimulation()
    syncUiFromDiagnostics(world.getDiagnostics())
    updateTelemetryText(performance.now(), true)
    onOverlayNeedsDrawRef.current()
    return result
  }, [syncUiFromDiagnostics, updateTelemetryText])

  return {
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
  }
}
