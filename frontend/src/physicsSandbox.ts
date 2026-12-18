import Matter from 'matter-js'

export const SANDBOX_WIDTH = 360
export const SANDBOX_HEIGHT = 240
export const SANDBOX_FLOOR_HEIGHT = 24
export const SANDBOX_BALL_RADIUS = 18
export const SANDBOX_BALL_START_Y = 36
export const FIXED_PHYSICS_STEP_MS = 1000 / 60

export const DEFAULT_SANDBOX_RESTITUTION = 0.75
export const DEFAULT_SANDBOX_FRICTION = 0.1
export const DEFAULT_SANDBOX_GRAVITY_Y = 1

export interface PhysicsSandboxOptions {
  restitution?: number
  friction?: number
  gravityY?: number
  ballStartX?: number
  ballStartY?: number
}

export interface SandboxSnapshot {
  width: number
  height: number
  ball: {
    x: number
    y: number
    radius: number
    angle: number
    velocity: {
      x: number
      y: number
    }
  }
  floor: {
    x: number
    y: number
    width: number
    height: number
  }
  restitution: number
  friction: number
  gravityY: number
  bodyCount: number
  disposed: boolean
}

export function clampUnitInterval(value: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback
  }

  return Math.min(1, Math.max(0, value))
}

export function clampGravityY(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_SANDBOX_GRAVITY_Y
  }

  return Math.min(3, Math.max(0, value))
}

export function createPhysicsSandbox(options: PhysicsSandboxOptions = {}) {
  let restitution = clampUnitInterval(
    options.restitution ?? DEFAULT_SANDBOX_RESTITUTION,
    DEFAULT_SANDBOX_RESTITUTION,
  )
  const friction = clampUnitInterval(
    options.friction ?? DEFAULT_SANDBOX_FRICTION,
    DEFAULT_SANDBOX_FRICTION,
  )
  let gravityY = clampGravityY(options.gravityY ?? DEFAULT_SANDBOX_GRAVITY_Y)

  const ballStartX = Number.isFinite(options.ballStartX)
    ? (options.ballStartX as number)
    : SANDBOX_WIDTH / 2
  const ballStartY = Number.isFinite(options.ballStartY)
    ? (options.ballStartY as number)
    : SANDBOX_BALL_START_Y

  const engine = Matter.Engine.create({
    gravity: { x: 0, y: gravityY },
  })

  const floorCenterX = SANDBOX_WIDTH / 2
  const floorCenterY = SANDBOX_HEIGHT - SANDBOX_FLOOR_HEIGHT / 2

  const floor = Matter.Bodies.rectangle(
    floorCenterX,
    floorCenterY,
    SANDBOX_WIDTH,
    SANDBOX_FLOOR_HEIGHT,
    {
      isStatic: true,
      friction: 0.2,
      label: 'sandbox-floor',
    },
  )

  const ball = Matter.Bodies.circle(ballStartX, ballStartY, SANDBOX_BALL_RADIUS, {
    restitution,
    friction,
    frictionAir: 0.005,
    label: 'sandbox-ball',
  })

  Matter.Composite.add(engine.world, [floor, ball])

  let disposed = false

  const getSnapshot = (): SandboxSnapshot => ({
    width: SANDBOX_WIDTH,
    height: SANDBOX_HEIGHT,
    ball: {
      x: ball.position.x,
      y: ball.position.y,
      radius: SANDBOX_BALL_RADIUS,
      angle: ball.angle,
      velocity: {
        x: ball.velocity.x,
        y: ball.velocity.y,
      },
    },
    floor: {
      x: floorCenterX,
      y: floorCenterY,
      width: SANDBOX_WIDTH,
      height: SANDBOX_FLOOR_HEIGHT,
    },
    restitution,
    friction,
    gravityY,
    bodyCount: engine.world.bodies.length,
    disposed,
  })

  const step = (stepMs = FIXED_PHYSICS_STEP_MS): SandboxSnapshot => {
    if (disposed) {
      return getSnapshot()
    }

    const safeStepMs =
      Number.isFinite(stepMs) && stepMs > 0 ? stepMs : FIXED_PHYSICS_STEP_MS
    Matter.Engine.update(engine, safeStepMs)
    return getSnapshot()
  }

  const setRestitution = (value: number): void => {
    restitution = clampUnitInterval(value, DEFAULT_SANDBOX_RESTITUTION)
    if (!disposed) {
      ball.restitution = restitution
    }
  }

  const setGravityY = (value: number): void => {
    gravityY = clampGravityY(value)
    if (!disposed) {
      engine.gravity.y = gravityY
    }
  }

  const dropBall = (): SandboxSnapshot => {
    if (disposed) {
      return getSnapshot()
    }

    Matter.Body.setPosition(ball, { x: ballStartX, y: ballStartY })
    Matter.Body.setVelocity(ball, { x: 0, y: 0 })
    Matter.Body.setAngularVelocity(ball, 0)
    Matter.Body.setAngle(ball, 0)
    return getSnapshot()
  }

  const dispose = (): void => {
    if (disposed) {
      return
    }

    Matter.Composite.clear(engine.world, false)
    Matter.Engine.clear(engine)
    disposed = true
  }

  return {
    step,
    getSnapshot,
    setRestitution,
    setGravityY,
    dropBall,
    dispose,
    isDisposed: () => disposed,
  }
}

export function renderPhysicsSandbox(
  ctx: CanvasRenderingContext2D,
  snapshot: SandboxSnapshot,
): void {
  ctx.clearRect(0, 0, snapshot.width, snapshot.height)

  // Draw static floor from simulated position
  const floorLeft = snapshot.floor.x - snapshot.floor.width / 2
  const floorTop = snapshot.floor.y - snapshot.floor.height / 2
  ctx.fillStyle = '#334155'
  ctx.fillRect(floorLeft, floorTop, snapshot.floor.width, snapshot.floor.height)

  if (snapshot.disposed) {
    return
  }

  // Draw dynamic ball from simulated Matter.js position and angle
  ctx.save()
  ctx.translate(snapshot.ball.x, snapshot.ball.y)
  ctx.rotate(snapshot.ball.angle)

  ctx.beginPath()
  ctx.arc(0, 0, snapshot.ball.radius, 0, Math.PI * 2)
  ctx.fillStyle = '#14b8a6'
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = '#0f172a'
  ctx.stroke()

  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(snapshot.ball.radius, 0)
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 2
  ctx.stroke()

  ctx.restore()
}
