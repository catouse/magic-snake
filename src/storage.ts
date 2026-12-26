import { catalog, stepCount } from './data/catalog.ts'
import type { Model } from './data/catalog.ts'
import { replay } from './model/collision.ts'
import type { Move } from './model/snake.ts'
import type { View } from './model/view.ts'

export interface Work {
  id: string
  name: string
  moves: Move[]
  view: View
}
export type Progress = { id: string, step: number, mode: 'learn' | 'guess' }
export type Library = { works: Work[], progress: Progress[], completed: string[] }

export const emptyLibrary = (): Library => ({ works: [], progress: [], completed: [] })
export function personal(w: Work): Model {
  return { ...w, level: 0, personal: true }
}

export function find(library: Library, id: string) {
  const m = catalog.find(m => m.id===id)
  if (m) return m
  const w=library.works.find(w=>w.id===id)
  return w ? personal(w) : undefined
}

export function saveProgress(library: Library, p: Progress): Library {
  return { ...library, progress: [p, ...library.progress.filter(item=>item.id!==p.id)] }
}

export function complete(library: Library, id: string): Library {
  return {
    ...library, progress: library.progress.filter(item=>item.id!==id),
    completed: library.completed.includes(id) ? library.completed : [...library.completed,id]
  }
}

export function backup(library: Library) {
  return JSON.stringify({ format: 'magic-snake-36', version: 1, ...library }, null, 2)
}

function isMove(m: unknown): m is Move {
  return Array.isArray(m) && m.length===2 && Number.isInteger(m[0]) && m[0]>=1 && m[0]<=35 && [1,-1,2,-2].includes(m[1])
}
function isView(v: unknown): v is View {
  if (!Array.isArray(v) || v.length!==6 || !v.every(Number.isFinite)) return false
  const [a,b,c,x,y,z]=v
  return Math.abs(Math.hypot(a,b,c)-1)<.01 && Math.abs(Math.hypot(x,y,z)-1)<.01 && Math.abs(a*x+b*y+c*z)<.01
}

export function restore(text: string): Library {
  const invalid = Error('备份内容不完整或版本不支持，原来的记录已保留。')
  let data
  try { data=JSON.parse(text) } catch { throw invalid }
  if (data?.format!=='magic-snake-36' || data.version!==1 ||
      !Array.isArray(data.works) || !Array.isArray(data.completed) || !Array.isArray(data.progress)) throw invalid
  const result = emptyLibrary()
  const ids = new Set<string>()
  for (const item of data.works) {
    if (!item || typeof item.id!=='string' || !/^work-[\w-]{1,80}$/.test(item.id) || ids.has(item.id) ||
      typeof item.name!=='string' || !item.name.trim() || item.name.length>40 ||
      !Array.isArray(item.moves) || !item.moves.length || !item.moves.every(isMove) ||
      !isView(item.view) || !replay(item.moves)) throw invalid
    ids.add(item.id)
    result.works.push({ id:item.id, name:item.name, moves:item.moves, view:item.view })
  }
  for (const id of data.completed) {
    if (!find(result,id)?.moves.length || result.completed.includes(id)) throw invalid
    result.completed.push(id)
  }
  for (const p of data.progress) {
    const model=find(result,p?.id)
    if (!model?.moves.length || !Number.isInteger(p.step) || p.step<0 || p.step>stepCount(model) ||
      !['learn','guess'].includes(p.mode) || result.progress.some(old=>old.id===p.id)) throw invalid
    result.progress.push({ id:p.id, mode:p.mode, step:p.step })
  }
  return result
}

// All personal data is written in a single atomic IndexedDB transaction.
// A failed import can never leave a partially restored collection.
let database: Promise<IDBDatabase> | undefined
function openDatabase() {
  return database ??= new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('magic-snake-36',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('library')
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>{database=undefined;reject(request.error)}
  })
}
export async function readLibrary(): Promise<Library> {
  const db=await openDatabase()
  return new Promise((resolve,reject)=>{
    const request=db.transaction('library').objectStore('library').get('current')
    request.onsuccess=()=>resolve(request.result ?? emptyLibrary())
    request.onerror=()=>reject(request.error)
  })
}
export async function writeLibrary(library: Library) {
  const db=await openDatabase()
  return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('library','readwrite')
    tx.objectStore('library').put(library,'current')
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error)
  })
}
