import type { Model } from '../data/catalog.ts'
import { collision, replay } from './collision.ts'
import { straight, next, SHORT_COUNT, COUNT } from './snake.ts'
import type { Move, Pose, Turn } from './snake.ts'
import { targetShape } from './match.ts'

export type ScreenProgress = {
  id: string
  mode: 'practice' | 'challenge'
  turns: Move[]
  // Absent at the changeover, empty after choosing the short ruler.
  short?: Move[]
  step?: never
}

export function practiceStep(recipe: Move[], history: Move[]) {
  let offset=0
  for(const [index,move] of recipe.entries()){
    const end=offset+Math.abs(move[1])
    if(history.length<end){
      const halfway=history.length>offset
      const direction=halfway ? history[offset][1] : Math.abs(move[1])===1 ? move[1] : undefined
      return {index,move,previous:recipe[index-1]?.[0],halfway,direction}
    }
    offset=end
  }
}

export type PracticeStep = NonNullable<ReturnType<typeof practiceStep>>

export function turnProblem(pose:Pose, move:Move, step?:PracticeStep) {
  const [j,d]=move
  if(step && j!==step.move[0]) return 'joint'
  if(step?.direction && d!==step.direction) return 'direction'
  const hit=collision(pose,move)
  if (hit) return hit
  // In practice a half turn must have a clear path for both clicks.
  if(step && !step.direction) return collision(next(pose,move),move)
  return null
}

export function endPose(moves:Move[], size=COUNT) {
  return moves.reduce((pose,move)=>next(pose,move),straight(size))
}

// Screen history is one click per quarter-turn. A tutorial may show two
// matching clicks as one half turn, but must keep the actual swept path.
export function screenRecipe(turns:Move[]):Move[] {
  const moves:Move[]=[]
  for(const click of turns){
    const [j,d]=click, last=moves.at(-1)
    if(last && last[0]===j && last[1]===d && Math.abs(d)===1)
      moves[moves.length-1]=[j,d>0?2:-2]
    else moves.push(click)
  }
  return moves.length===turns.length || replay(moves) ? moves : turns.slice()
}

export function validScreen(model:Model, p:ScreenProgress) {
  function check(turns:Move[], recipe:Move[], size:number, finished:boolean) {
    if(!Array.isArray(turns) || !turns.every(t=>Array.isArray(t) && t.length===2 &&
      Number.isInteger(t[0]) && t[0]>0 && t[0]<size && (t[1]===1 || t[1]===-1))) return false
    const pose=replay(turns,size)
    if(!pose) return false
    if(p.mode==='practice'){
      let offset=0
      for(const [j,d] of recipe){
        if(offset===turns.length) return !finished
        const [k,first]=turns[offset++]
        if(k!==j || (Math.abs(d)===1 && d!==first)) return false
        if(Math.abs(d)===2){
          if(offset===turns.length){
            return !finished && !collision(pose,[j,first])
          }
          const [k2,second]=turns[offset++]
          if(k2!==j || second!==first)return false
        }
      }
      return turns.length===offset
    }
    return !finished || !!targetShape(endPose(recipe,size))(pose)
  }
  if(!check(p.turns,model.moves,COUNT,p.short!==undefined)) return false
  return p.short===undefined || !!model.pair && check(p.short,model.pair.moves,SHORT_COUNT,false)
}

export function undoMove([j,d]:Move):Move {
  return [j,-d as Turn]
}
