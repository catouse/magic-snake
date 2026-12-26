import type { Model } from '../data/catalog.ts'
import { frames, SHORT_COUNT } from './snake.ts'
import type { Move, Pose } from './snake.ts'
import { shortView } from './pair.ts'
import type { Pair } from './pair.ts'
import type { View } from './view.ts'

export type Step = {
  pose: Pose
  move?: Move
  view?: View
  pair?: Pair
}

// Each entry shows the result of that step. A ruler starts with a straight
// pose and no move, so the next turn never counts from the other ruler.
export function lessonSteps({moves,view,pair}: Model): Step[] {
  const steps: Step[] = frames(moves).map((pose,i)=>({pose,move:moves[i-1]}))
  const long = steps.at(-1)!
  long.view = pair?.joinView ?? view
  if (pair) {
    frames(pair.moves,SHORT_COUNT).forEach((pose,i)=>steps.push({pose,move:pair.moves[i-1]}))
    steps.at(-1)!.view = shortView(pair,long.view)
    steps.push({pose:long.pose,pair,view})
  }
  return steps
}
