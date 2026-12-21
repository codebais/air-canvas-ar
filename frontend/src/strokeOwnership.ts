import type { PhysicsBodyRenderSnapshot } from './stagePhysics'
import type { StrokePath } from './strokeRenderer'

export interface FinalizedOwnershipResult {
  transferred: boolean
  spawnedBody: PhysicsBodyRenderSnapshot | null
  completedStrokes: readonly StrokePath[]
}

export interface BatchTransferResult {
  spawnedStrokeIds: string[]
  spawnedBodies: PhysicsBodyRenderSnapshot[]
  remainingStrokes: StrokePath[]
  verticesBefore: number
  verticesAfter: number
}

export function resolveFinalizedStrokeOwnership(
  finalizedStroke: StrokePath,
  currentCompletedStrokes: readonly StrokePath[],
  transferToPhysics: boolean,
  spawnStroke: (stroke: StrokePath) => PhysicsBodyRenderSnapshot | null,
): FinalizedOwnershipResult {
  if (transferToPhysics) {
    const spawnedBody = spawnStroke(finalizedStroke)
    if (spawnedBody) {
      // Omit from static completedStrokes so the stroke is not drawn twice.
      return {
        transferred: true,
        spawnedBody,
        completedStrokes: currentCompletedStrokes,
      }
    }
  }

  return {
    transferred: false,
    spawnedBody: null,
    completedStrokes: [...currentCompletedStrokes, finalizedStroke],
  }
}

export function transferExistingStrokesToPhysics(
  completedStrokes: readonly StrokePath[],
  spawnStroke: (stroke: StrokePath) => PhysicsBodyRenderSnapshot | null,
): BatchTransferResult {
  const spawnedStrokeIds: string[] = []
  const spawnedBodies: PhysicsBodyRenderSnapshot[] = []
  const remainingStrokes: StrokePath[] = []
  let verticesBefore = 0
  let verticesAfter = 0

  for (const stroke of completedStrokes) {
    const snapshot = spawnStroke(stroke)
    if (snapshot) {
      spawnedStrokeIds.push(stroke.id)
      spawnedBodies.push(snapshot)
      verticesBefore += snapshot.rawVertexCount ?? stroke.points.length
      verticesAfter += snapshot.simplifiedVertexCount ?? stroke.points.length
    } else {
      remainingStrokes.push(stroke)
    }
  }

  return {
    spawnedStrokeIds,
    spawnedBodies,
    remainingStrokes,
    verticesBefore,
    verticesAfter,
  }
}
