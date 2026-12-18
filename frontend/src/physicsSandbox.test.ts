import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SANDBOX_RESTITUTION,
  FIXED_PHYSICS_STEP_MS,
  SANDBOX_BALL_START_Y,
  SANDBOX_FLOOR_HEIGHT,
  SANDBOX_HEIGHT,
  clampGravityY,
  clampUnitInterval,
  createPhysicsSandbox,
  renderPhysicsSandbox,
} from './physicsSandbox'

function simulateHighestReboundY(sandbox: ReturnType<typeof createPhysicsSandbox>, steps: number) {
  let hitFloor = false
  let minYAfterImpact = Number.POSITIVE_INFINITY
  let prevY = sandbox.getSnapshot().ball.y

  for (let i = 0; i < steps; i += 1) {
    const snap = sandbox.step(FIXED_PHYSICS_STEP_MS)
    if (snap.ball.velocity.y < -0.5 && snap.ball.y < prevY) {
      hitFloor = true
    }
    if (hitFloor && snap.ball.y < minYAfterImpact) {
      minYAfterImpact = snap.ball.y
    }
    prevY = snap.ball.y
  }

  return { hitFloor, minYAfterImpact }
}

describe('createPhysicsSandbox', () => {
  it('clamps restitution, friction, and gravity safely', () => {
    expect(clampUnitInterval(0.65, DEFAULT_SANDBOX_RESTITUTION)).toBe(0.65)
    expect(clampUnitInterval(-0.2, DEFAULT_SANDBOX_RESTITUTION)).toBe(0)
    expect(clampUnitInterval(1.5, DEFAULT_SANDBOX_RESTITUTION)).toBe(1)
    expect(clampUnitInterval(Number.NaN, DEFAULT_SANDBOX_RESTITUTION)).toBe(
      DEFAULT_SANDBOX_RESTITUTION,
    )

    expect(clampGravityY(-2)).toBe(0)
    expect(clampGravityY(8)).toBe(3)
    expect(clampGravityY(Number.POSITIVE_INFINITY)).toBe(1)
  })

  it('drops the ball under gravity, bounces off the floor, and stays above floor bounds', () => {
    const sandbox = createPhysicsSandbox({ restitution: 0.8 })
    const initialY = sandbox.getSnapshot().ball.y
    expect(initialY).toBe(SANDBOX_BALL_START_Y)

    // Step forward: ball should fall downward (increasing y)
    const afterFewSteps = sandbox.step(FIXED_PHYSICS_STEP_MS)
    expect(afterFewSteps.ball.y).toBeGreaterThan(initialY)
    expect(afterFewSteps.ball.velocity.y).toBeGreaterThan(0)

    // Step through impact and rebound
    const { hitFloor, minYAfterImpact } = simulateHighestReboundY(sandbox, 90)
    expect(hitFloor).toBe(true)
    expect(minYAfterImpact).toBeLessThan(SANDBOX_HEIGHT - SANDBOX_FLOOR_HEIGHT)
    expect(sandbox.getSnapshot().ball.y).toBeLessThan(SANDBOX_HEIGHT)

    sandbox.dispose()
  })

  it('changes bounce height when restitution is adjusted', () => {
    const bouncy = createPhysicsSandbox({ restitution: 0.9 })
    const dull = createPhysicsSandbox({ restitution: 0.1 })

    const bouncyResult = simulateHighestReboundY(bouncy, 90)
    const dullResult = simulateHighestReboundY(dull, 90)

    expect(bouncyResult.hitFloor).toBe(true)
    // Higher restitution rebounds much higher (smaller y coordinate)
    expect(bouncyResult.minYAfterImpact).toBeLessThan(dullResult.minYAfterImpact - 30)

    // Updating restitution live affects subsequent drops cleanly
    dull.setRestitution(0.9)
    dull.dropBall()
    const afterUpdateResult = simulateHighestReboundY(dull, 90)
    expect(afterUpdateResult.minYAfterImpact).toBeCloseTo(
      bouncyResult.minYAfterImpact,
      1,
    )

    bouncy.dispose()
    dull.dispose()
  })

  it('keeps the ball stationary when gravity is zero and resets velocity cleanly on dropBall', () => {
    const sandbox = createPhysicsSandbox({ gravityY: 0 })
    const start = sandbox.getSnapshot()
    const afterZeroGravity = sandbox.step(FIXED_PHYSICS_STEP_MS)
    expect(afterZeroGravity.ball.y).toBeCloseTo(start.ball.y, 10)

    sandbox.setGravityY(1)
    for (let i = 0; i < 20; i += 1) {
      sandbox.step(FIXED_PHYSICS_STEP_MS)
    }
    expect(sandbox.getSnapshot().ball.y).toBeGreaterThan(start.ball.y + 10)

    const dropped = sandbox.dropBall()
    expect(dropped.ball.y).toBe(SANDBOX_BALL_START_Y)
    expect(dropped.ball.velocity).toEqual({ x: 0, y: 0 })

    sandbox.dispose()
  })

  it('releases engine and composite resources cleanly on dispose', () => {
    const sandbox = createPhysicsSandbox()
    expect(sandbox.getSnapshot().bodyCount).toBe(2)
    expect(sandbox.isDisposed()).toBe(false)

    sandbox.step(FIXED_PHYSICS_STEP_MS)
    const beforeDisposeY = sandbox.getSnapshot().ball.y

    sandbox.dispose()
    expect(sandbox.isDisposed()).toBe(true)
    expect(sandbox.getSnapshot().bodyCount).toBe(0)
    expect(sandbox.getSnapshot().disposed).toBe(true)

    // Subsequent step calls are safe no-ops after disposal
    const afterDispose = sandbox.step(FIXED_PHYSICS_STEP_MS)
    expect(afterDispose.ball.y).toBe(beforeDisposeY)
    expect(afterDispose.bodyCount).toBe(0)
  })
})

describe('renderPhysicsSandbox', () => {
  it('draws the floor and simulated ball coordinates onto Canvas 2D', () => {
    const calls: string[] = []
    const mockCtx = {
      clearRect: () => calls.push('clearRect'),
      fillRect: (x: number, y: number, w: number, h: number) =>
        calls.push(`fillRect:${x},${y}:${w}x${h}`),
      save: () => calls.push('save'),
      restore: () => calls.push('restore'),
      translate: (x: number, y: number) =>
        calls.push(`translate:${x.toFixed(1)},${y.toFixed(1)}`),
      rotate: () => calls.push('rotate'),
      beginPath: () => calls.push('beginPath'),
      arc: (x: number, y: number, r: number) => calls.push(`arc:${x},${y}:${r}`),
      fill: () => calls.push('fill'),
      moveTo: () => calls.push('moveTo'),
      lineTo: () => calls.push('lineTo'),
      stroke: () => calls.push('stroke'),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
    } as unknown as CanvasRenderingContext2D

    const sandbox = createPhysicsSandbox()
    const snap = sandbox.step(FIXED_PHYSICS_STEP_MS)
    renderPhysicsSandbox(mockCtx, snap)

    expect(calls).toContain('clearRect')
    expect(calls).toContain('fillRect:0,216:360x24')
    expect(
      calls.includes(
        `translate:${snap.ball.x.toFixed(1)},${snap.ball.y.toFixed(1)}`,
      ),
    ).toBe(true)
    expect(calls).toContain('arc:0,0:18')

    sandbox.dispose()
  })
})
