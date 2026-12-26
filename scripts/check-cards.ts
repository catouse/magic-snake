import assert from 'node:assert/strict'
import { readdir, writeFile } from 'node:fs/promises'
import { catalog, playable } from '../src/data/catalog.ts'
import type { Model } from '../src/data/catalog.ts'
import { frames } from '../src/model/snake.ts'
import { replay } from '../src/model/collision.ts'
import { basis } from '../src/model/view.ts'

const numbered=catalog.filter(m=>m.card)
const originals=playable.filter(m=>m.card)
const pending=numbered.filter(m=>m.pending)
const extra=playable.filter(m=>!m.card)
const variants=extra.filter(m=>m.variantOf)
const covered=numbered.filter(m=>m.moves.length || variants.some(v=>v.variantOf===m.id))
const cards=Array.from({length:42},(_,i)=>i+1)
const expected=cards.filter(n=>n!==35)
const multiple=[33,34,36]
const cardCount=expected.filter(n=>originals.some(m=>m.card===n)).length
const fullCount=expected.filter(n=>numbered.filter(m=>m.card===n).every(m=>!m.pending)).length
const art=(list: Model[])=>list.map(m=>m.id+'.webp').sort()
assert.equal(new Set(catalog.map(m=>m.id)).size,catalog.length)
assert.equal(numbered.length,44)
assert.equal(new Set(variants.map(m=>m.variantOf)).size,variants.length)
for(const item of variants)assert.ok(numbered.some(m=>m.id===item.variantOf),item.name)
assert.deepEqual([...new Set(numbered.map(m=>m.card))],expected)
assert.deepEqual((await readdir('public/cards')).filter(s=>s.endsWith('.webp')).sort(),
  art(numbered).map(s=>s.slice(5)))
assert.deepEqual((await readdir('public/shapes')).filter(s=>s.endsWith('.webp')).sort(),art(playable))
assert.deepEqual((await readdir('public/clues')).filter(s=>s.endsWith('.webp')).sort(),art(pending).map(s=>s.slice(5)))

const summary='随卡共 42 个卡号，拍到 41 张卡、44 个造型。按卡号计，'+
  (cardCount===fullCount?fullCount+' 张卡的图案均已还原。':cardCount+' 张卡有教程，其中 '+fullCount+' 张卡的图案均已还原。')+
  '按图案计，'+originals.length+' 个有随卡教程，'+pending.length+' 个单尺拼法待定。'+
  '另有 '+variants.length+' 个改编教程和 '+(extra.length-variants.length)+' 个新造型。合计 '+playable.length+' 个教程、'+playable.reduce((n,m)=>n+m.moves.length,0)+' 步。'
const lines=[
  '# 36 段魔尺图鉴核对清单','',summary,'',
  '按 IMG_3518 的卡号与星级编排。33、34、36 号各有两幅成品图，分别记录。原卡没有步骤。'+
  '随卡教程根据轮廓、色序和连接关系推导，隐藏部分可能存在多种排法。点击造型名称可查看原照片局部，点击步数或改编名称可查看模型缩略图。','',
  '打开「全部卡片」，'+covered.length+' 幅图案'+(covered.length===numbered.length?'都':'')+'能进入对应的随卡或改编教程。改编版的配色或外形有调整，具体差异见[拓展造型](#拓展造型)。','',
  '从 IMG_3523、IMG_3524、IMG_3526 核对三面颜色。按深蓝端到绿色端排列，36 段有 35 道缝。'+
  '每条可用路线均从直尺出发，按顺序回放，并检查关节转动过程中的相撞。允许表面贴合，回折时按[关节活动余量](verification.md#几何和视角)建模。','',
  '“待定”指单把 36 段的拼法尚未确认。双尺线索是按照片推测的分工，青绿色代表 36 段，橙色代表 24 段，灰色部分待核对。'+
  '示意图只用于对照，未作为跟练教程。下表中的卡住或相撞均为几何模型检查结果。','',
  '| 卡号 | 造型 | 难度 | 软件回放 | 核对记录 | 实物试拼 |',
  '| --- | --- | --- | --- | --- | --- |'
]
function row(m: Model){
  const name=m.card?'['+m.name+'](../public/cards/'+m.id.slice(5)+'.webp)':m.name
  assert.ok(m.level>=1&&m.level<=4,m.id)
  const alternate=variants.find(item=>item.variantOf===m.id)
  const result=m.pending?'待定 · [双尺线索](../public/clues/'+m.id.slice(5)+'.webp)'+(alternate?' · 可试[《'+alternate.name+'》](../public/shapes/'+alternate.id+'.webp)':''):'['+m.moves.length+' 步](../public/shapes/'+m.id+'.webp)'
  if(m.pending){
    assert.equal(m.moves.length,0)
    assert.ok(alternate,m.name)
  }
  else {
    assert.ok(m.note&&m.moves.length,m.name)
    assert.ok(basis(m.view).normal.length()>.99,m.name)
    assert.deepEqual(replay(m.moves),frames(m.moves).at(-1),m.name)
  }
  const source=m.variantOf ? numbered.find(item=>item.id===m.variantOf)!.card+' 号改编' : m.card??'拓展'
  return '| '+source+' | '+name+' | '+m.level+' 星 | '+result+' | '+(m.pending||m.note)+' | '+(m.pending?'—':'待实测')+' |'
}
for (const n of cards) {
  const models=numbered.filter(m=>m.card===n)
  assert.equal(models.length,n===35?0:multiple.includes(n)?2:1,'卡号 '+n)
  if(n===35)lines.push('| 35 | 缺失 | — | — | 暂未找到原卡。 | — |')
  for(const m of models){
    assert.equal(m.level,n<=11?1:n<=22?2:n<=32?3:4,m.name)
    lines.push(row(m))
  }
}
if(extra.length) lines.push('','## 拓展造型','','每个造型都用完整的 36 段。改编造型与原卡分别统计，完成改编版不会点亮原卡。','',
  '| 来源 | 造型 | 难度 | 软件回放 | 核对记录 | 实物试拼 |','| --- | --- | --- | --- | --- | --- |',...extra.map(row))
lines.push('','本表由 \`npm run audit:cards\` 从 [教程数据](../src/data/catalog.ts) 生成。实物与孩子试用记录请另存，避免重新生成时被覆盖。','')
await writeFile('docs/cards.md',lines.join('\n'))
console.log(summary)
