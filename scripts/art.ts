import sharp from 'sharp'
import { build } from 'vite'
import { chromium } from 'playwright'
import { mkdir } from 'node:fs/promises'
import { Vector3 as V } from 'three'
import { playable } from '../src/data/catalog.ts'
import { COUNT, frames, vertices } from '../src/model/snake.ts'
import type { Piece } from '../src/model/snake.ts'
import { shape } from '../src/model/pair.ts'
import { bounds, displayView } from '../src/model/view.ts'
import type { View } from '../src/model/view.ts'
import { surfaces } from '../src/view/surface.ts'

const svg = (w:number,h:number,s:string) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${s}</svg>`
function mix(c:string, t:number) {
  const parts = c.slice(1).match(/../g)!.map(x => parseInt(x,16))
  return 'rgb(' + parts.map(v=> Math.round(v*(1-Math.abs(t))+(t>0?255*t:0))).join(',')+')'
}
// Keep the two-colour assembly key independent of the plastic finish.
function clue(p:Piece[],view:View) {
  view=displayView(p,view)
  const b=bounds(p.flatMap(vertices),view)
  const scale=880/Math.max(b.width,b.height)
  const x=(v:V)=>(b.right.dot(v)-b.x0)*scale+4
  const y=(v:V)=>(b.y1-b.up.dot(v))*scale+4
  let out=''
  for(const f of surfaces(p,b.normal)){
    const tint=.96+f.normal.dot(b.up)*.13-f.normal.dot(b.right)*.09
    const tone=f.i<COUNT?'#14ac97':'#ffad38'
    const points=f.points.map(v=>x(v)+','+y(v)).join(' ')
    out+='<polygon points="'+points+'" fill="'+mix(tone,(tint-1)*.6)+'" stroke="'+mix(tone,-.4)+'" stroke-width="3" stroke-linejoin="round"/>'
  }
  return Buffer.from(svg(Math.ceil(b.width*scale+8),Math.ceil(b.height*scale+8),out))
}
await mkdir('public/shapes',{recursive:true})
for (const size of [180,192,512]) {
  const logo=await sharp('public/mark.svg',{density:960}).resize(Math.round(size*.71)).png().toBuffer()
  await sharp({ create: { width:size, height:size, channels:3, background:'#fff9f1' } })
    .composite([{input:logo,gravity:'center'}]).png()
    .toFile('public/'+(size===180?'apple-touch-icon':'icon-'+size)+'.png')
}

declare const studio:typeof import('./portraits.ts')
const bundle=await build({
  configFile:false,publicDir:false,logLevel:'error',
  build:{write:false,lib:{entry:'scripts/portraits.ts',name:'studio',formats:['iife']}}
})
const result=Array.isArray(bundle)?bundle[0]:bundle
if (!('output' in result)) throw new Error('Expected an in-memory renderer bundle')
const browser=await chromium.launch()
try {
  const page=await browser.newPage({deviceScaleFactor:1})
  // Offline renders have no frame deadline. Freeze the animation clock so
  // a slow machine never switches to the very atlas being generated.
  await page.clock.install({time:0})
  await page.clock.pauseAt(10000)
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text())})
  await page.addScriptTag({content:result.output[0].code})
  const png=(data:string)=>{
    if (errors.length) throw new Error(errors.join('\n'))
    return sharp(Buffer.from(data.split(',')[1],'base64'))
  }
  await png(await page.evaluate(()=>studio.texture())).webp({quality:96,alphaQuality:100}).toFile('public/plastic.webp')
  for (const m of playable) {
    const data=await page.evaluate(id=>studio.thumbnail(id),m.id)
    const featured=m.id==='card-1'
    const width=featured?960:640
    await png(data).resize(width,width,{fit:'inside'}).webp({
      quality:featured?94:88,alphaQuality:98,effort:5,smartSubsample:true
    }).toFile('public/shapes/'+m.id+'.webp')
    if (m.pair) {
      const pieces=shape(frames(m.moves).at(-1)!,m.pair)
      await sharp(clue(pieces,m.view)).resize(480,420,{fit:'inside'}).webp({quality:92,alphaQuality:95}).toFile('public/clues/'+m.card+'.webp')
    }
  }
} finally {
  await browser.close()
}
