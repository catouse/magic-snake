import type { Move, Turn } from '../model/snake.ts'
import { COUNT } from '../model/snake.ts'

// A compact, reviewable turn list. + and - are quarter turns.
// Half turns keep their direction (= positive, ~ negative) to preserve clearance.
const turns: Record<string, Turn> = { '+': 1, '-': -1, '=': 2, '~': -2 }
export function decode(recipe: string, count=COUNT): Move[] {
  return recipe.trim().split(/\s+/).map(token => {
    const j = Number(token.slice(0, -1))
    const turn = turns[token.slice(-1)]
    if (!turn || !Number.isInteger(j) || j < 1 || j >= count) throw Error('Invalid move ' + token)
    return [j, turn]
  })
}
