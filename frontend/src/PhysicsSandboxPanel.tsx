import { useCallback, useEffect, useRef, useState } from 'react'
import { prepareCanvas2D } from './canvas2d'
import {
  DEFAULT_SANDBOX_GRAVITY_Y,
  DEFAULT_SANDBOX_RESTITUTION,
  FIXED_PHYSICS_STEP_MS,
  SANDBOX_FLOOR_HEIGHT,
  SANDBOX_HEIGHT,
  SANDBOX_WIDTH,
  createPhysicsSandbox,
  renderPhysicsSandbox,
  type SandboxSnapshot,
} from './physicsSandbox'

type SandboxLifecycle = 'ready' | 'running' | 'paused' | 'disposed'

function formatTelemetry(snapshot: SandboxSnapshot): string {
  if (snapshot.disposed) {
    return 'Engine disposed (0 bodies)'
  }

  return `Bodies: ${snapshot.bodyCount} | Ball Y: ${snapshot.ball.y.toFixed(1)}px | Vy: ${snapshot.ball.velocity.y.toFixed(2)}`
}

export function PhysicsSandboxPanel() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sandboxRef = useRef<ReturnType<typeof createPhysicsSandbox> | null>(null)
  const rafIdRef = useRef<number | null>(null)
  const telemetryRef = useRef<HTMLParagraphElement>(null)

  const [isRunning, setIsRunning] = useState(false)
  const [lifecycle, setLifecycle] = useState<SandboxLifecycle>('ready')
  const [restitution, setRestitution] = useState(DEFAULT_SANDBOX_RESTITUTION)
  const [gravityY, setGravityY] = useState(DEFAULT_SANDBOX_GRAVITY_Y)
  const restitutionRef = useRef(restitution)
  const gravityYRef = useRef(gravityY)

  const paintSnapshot = useCallback((snapshot: SandboxSnapshot) => {
    const canvas = canvasRef.current
    if (canvas) {
      const ctx = prepareCanvas2D(canvas, {
        width: SANDBOX_WIDTH,
        height: SANDBOX_HEIGHT,
      })
      if (ctx) {
        renderPhysicsSandbox(ctx, snapshot)
      }
    }

    if (telemetryRef.current) {
      telemetryRef.current.textContent = formatTelemetry(snapshot)
    }
  }, [])

  const ensureSandbox = useCallback(() => {
    if (!sandboxRef.current || sandboxRef.current.isDisposed()) {
      sandboxRef.current = createPhysicsSandbox({
        restitution: restitutionRef.current,
        gravityY: gravityYRef.current,
      })
    }
    return sandboxRef.current
  }, [])

  useEffect(() => {
    const sandbox = ensureSandbox()
    paintSnapshot(sandbox.getSnapshot())

    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current)
        rafIdRef.current = null
      }
      sandboxRef.current?.dispose()
      sandboxRef.current = null
    }
  }, [ensureSandbox, paintSnapshot])

  useEffect(() => {
    if (!isRunning) {
      return
    }

    let isLoopActive = true
    const sandbox = ensureSandbox()

    const tick = () => {
      if (!isLoopActive) return
      const snapshot = sandbox.step(FIXED_PHYSICS_STEP_MS)
      paintSnapshot(snapshot)
      rafIdRef.current = requestAnimationFrame(tick)
    }

    rafIdRef.current = requestAnimationFrame(tick)

    return () => {
      isLoopActive = false
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current)
        rafIdRef.current = null
      }
    }
  }, [isRunning, ensureSandbox, paintSnapshot])

  const handleToggleRun = () => {
    if (isRunning) {
      setIsRunning(false)
      setLifecycle('paused')
      return
    }

    const sandbox = ensureSandbox()
    paintSnapshot(sandbox.getSnapshot())
    setLifecycle('running')
    setIsRunning(true)
  }

  const handleDropBall = () => {
    const sandbox = ensureSandbox()
    const snapshot = sandbox.dropBall()
    paintSnapshot(snapshot)
    setLifecycle('running')
    setIsRunning(true)
  }

  const handleResetDispose = () => {
    setIsRunning(false)
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current)
      rafIdRef.current = null
    }

    if (sandboxRef.current) {
      sandboxRef.current.dispose()
      paintSnapshot(sandboxRef.current.getSnapshot())
      sandboxRef.current = null
    } else {
      const canvas = canvasRef.current
      if (canvas) {
        prepareCanvas2D(canvas, {
          width: SANDBOX_WIDTH,
          height: SANDBOX_HEIGHT,
        })
      }
      if (telemetryRef.current) {
        telemetryRef.current.textContent = 'Engine disposed (0 bodies)'
      }
    }

    setLifecycle('disposed')
  }

  const handleRestitutionChange = (nextValue: number) => {
    restitutionRef.current = nextValue
    setRestitution(nextValue)
    sandboxRef.current?.setRestitution(nextValue)
  }

  const handleGravityChange = (nextValue: number) => {
    gravityYRef.current = nextValue
    setGravityY(nextValue)
    sandboxRef.current?.setGravityY(nextValue)
  }

  return (
    <section className="sandbox-panel" aria-label="Matter.js physics sandbox">
      <div className="sandbox-header">
        <h3>Physics Sandbox (Day 22)</h3>
        <span className="sandbox-badge" role="status" aria-live="polite">
          Engine: {lifecycle}
        </span>
      </div>

      <div className="sandbox-layout">
        <canvas
          ref={canvasRef}
          className="sandbox-canvas"
          style={{
            width: '100%',
            maxWidth: `${SANDBOX_WIDTH}px`,
            aspectRatio: `${SANDBOX_WIDTH} / ${SANDBOX_HEIGHT}`,
          }}
          aria-label="Isolated physics sandbox showing a falling ball and static floor"
        />

        <div className="sandbox-controls">
          <div className="sandbox-buttons">
            <button type="button" onClick={handleToggleRun}>
              {isRunning ? 'pause physics' : 'run physics'}
            </button>
            <button type="button" onClick={handleDropBall}>
              drop ball
            </button>
            <button
              type="button"
              onClick={handleResetDispose}
              disabled={lifecycle === 'disposed'}
            >
              reset &amp; dispose
            </button>
          </div>

          <div className="slider-control">
            <label htmlFor="sandbox-restitution-range">
              Restitution (bounce): {restitution.toFixed(2)}
            </label>
            <input
              id="sandbox-restitution-range"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={restitution}
              aria-valuetext={`${Math.round(restitution * 100)} percent bounce`}
              onChange={(event) => handleRestitutionChange(Number(event.target.value))}
            />
          </div>

          <div className="slider-control">
            <label htmlFor="sandbox-gravity-range">
              Gravity Y: {gravityY.toFixed(2)}
            </label>
            <input
              id="sandbox-gravity-range"
              type="range"
              min={0}
              max={2.5}
              step={0.1}
              value={gravityY}
              aria-valuetext={`${gravityY.toFixed(2)} gravity`}
              onChange={(event) => handleGravityChange(Number(event.target.value))}
            />
          </div>

          <p className="sandbox-telemetry" ref={telemetryRef}>
            Bodies: 2 | Ball Y: 36.0px | Vy: 0.00
          </p>
          <p className="sandbox-note">
            Loop: single requestAnimationFrame + Matter.Engine.update (floor height{' '}
            {SANDBOX_FLOOR_HEIGHT}px).
          </p>
        </div>
      </div>
    </section>
  )
}
