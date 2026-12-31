import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium, webkit } from 'playwright'
import type { BrowserContext, Page } from 'playwright'
import sharp from 'sharp'
import { playable } from '../src/data/catalog.ts'
import { backup, emptyLibrary, restore } from '../src/storage.ts'
import { fixture } from './fixture.ts'

const portrait={width:744,height:1133}, landscape={width:1133,height:744}
const options={viewport:portrait,isMobile:true,hasTouch:true,deviceScaleFactor:2,locale:'zh-CN'}
const button=(p:Page,name:string)=>p.getByRole('button',{name,exact:true})
const tap=(p:Page,name:string)=>button(p,name).tap()
const visible=(p:Page,text:string)=>p.getByText(text,{exact:true}).first().waitFor({state:'visible'})
const offlineReady='已准备好离线使用'
const shots=process.env.SCREENSHOTS
async function picture(p:Page,name:string) {
  if (shots) await p.screenshot({path:shots+'/'+name+'.png',scale:'css',animations:'disabled'})
}
async function fit(p:Page) {
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow on '+p.url())
  // Query and measure in one task. The pause control can disappear between
  // Playwright resolving a locator and measuring its elements.
  const clipped=await p.evaluate(()=>Array.from(document.querySelectorAll('.playbar button, .lesson-head button')).filter(item=>{
    const r=item.getBoundingClientRect()
    return !r.width || !r.height || r.x< -1 || r.y< -1 || r.right>innerWidth+1 || r.bottom>innerHeight+1
  }).map(item=>item.textContent))
  assert.deepEqual(clipped,[],'unreachable controls')
}
async function waitForImages(p:Page) {
  await p.evaluate(()=>Promise.all(Array.from(document.querySelectorAll('img')).map(e=>{
    e.loading='eager'
    return e.decode()
  })))
}
async function install(p:Page,url:string) {
  await p.goto(url)
  await tap(p,'本机与备份')
  await visible(p,offlineReady)
  await tap(p,'关闭')
  await p.evaluate(async()=>{await navigator.serviceWorker.ready})
  await p.waitForFunction(()=>!!navigator.serviceWorker.controller)
  assert.equal(await p.evaluate(async()=>{
    const home=await caches.match((await navigator.serviceWorker.ready).scope)
    return home?.redirected
  }),false,'offline navigation needs a direct, non-redirected home response')
}

async function checkAppearance(page:Page,name:string){
  const option=(name:string)=>page.getByRole('radio',{name,exact:true})
  async function verify(scheme:'light'|'dark'){
    await page.waitForFunction(value=>{
      const style=getComputedStyle(document.documentElement)
      return style.colorScheme===value &&
        document.querySelector<HTMLMetaElement>('meta[name=theme-color]')?.content===style.backgroundColor
    },scheme)
  }
  await tap(page,'本机与备份')
  assert.ok(await option('跟随系统').isChecked())
  await page.emulateMedia({colorScheme:'dark'})
  await verify('dark')
  await option('浅色').tap()
  await verify('light')
  await page.emulateMedia({colorScheme:'light'})
  await option('深色').tap()
  await verify('dark')
  await picture(page,name+'-dark-settings')
  await tap(page,'关闭')
  await page.reload()
  await visible(page,'换个造型')
  await verify('dark')
  await page.setViewportSize(landscape)
  await waitForImages(page)
  await picture(page,name+'-dark-home')
  await tap(page,'本机与备份')
  assert.ok(await option('深色').isChecked())
  await option('跟随系统').tap()
  await verify('light')
  await tap(page,'关闭')
  await page.setViewportSize(portrait)
  console.log(name,'live appearance, manual override and offline restart passed')
}

async function renderer(p:Page) {
  return p.locator('.stage canvas').first().evaluate((c:HTMLCanvasElement)=>{
    return c.getContext('webgl2')?'WebGL2':'Canvas2D'
  })
}

async function dragAndCenter(page:Page) {
  const overlay=page.locator('.stage canvas[role=img]')
  const box=(await overlay.boundingBox())!
  const before=await overlay.screenshot()
  const x=box.x+box.width/2, y=box.y+box.height/2
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x+96,y-75,{steps:9})
  await page.mouse.up()
  assert.ok(!(await overlay.screenshot()).equals(before),'drag should change the view')
  await tap(page,'回正')
  assert.ok((await overlay.screenshot()).equals(before),'return to the preset camera')
}

async function coloredPixels(page:Page,axis:'row'|'column') {
  const {data,info:{width,height}}=await sharp(await page.locator('.stage').screenshot({scale:'css'}))
    .removeAlpha().raw().toBuffer({resolveWithObject:true})
  const counts=Array<number>(axis==='row'?height:width).fill(0)
  for (let y=0;y<height;y++) {
    if (axis==='column' && (y<Math.floor(height*.3) || y>=height*.7)) continue
    for (let x=0;x<width;x++) {
      const i=(y*width+x)*3, r=data[i],g=data[i+1],b=data[i+2]
      if (Math.max(r,g,b)-Math.min(r,g,b)>45) counts[axis==='row'?y:x]++
    }
  }
  return counts
}

async function dragStage(page:Page,dx:number,dy:number,steps=1) {
  const box=(await page.locator('.stage').boundingBox())!
  const x=box.x+box.width/2, y=box.y+box.height/2
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x+dx,y+dy,{steps})
  await page.mouse.up()
}

// Feed real two-contact gestures to Chromium. A fixed gap is a pure pan.
async function twoFingers(page:Page,gaps:number[],dx=0,dy=0) {
  const box=(await page.locator('.stage canvas[role=img]').boundingBox())!
  const input=await page.context().newCDPSession(page)
  try {
    for (const [i,gap] of gaps.entries()) {
      const t=i/(gaps.length-1)
      const x=box.x+box.width/2+dx*t, y=box.y+box.height/2+dy*t
      await input.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',
        touchPoints:[{id:1,x:x-gap,y},{id:2,x:x+gap,y}]})
    }
    await input.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
  } finally {await input.detach()}
}

async function checkSquarePreview(page:Page) {
  await tap(page,'全部造型')
  await tap(page,'正方形')
  await page.getByRole('dialog').getByRole('img',{name:/正方形，拖动旋转/}).waitFor()
  // The square starts with a small tilt. Pitch it in both directions and
  // measure the widest coloured row on each side of the opening.
  for (const dy of [-105,140]) {
    await dragStage(page,0,dy)
    await waitForState(async()=>{
      const rows=await coloredPixels(page,'row')
      const mid=Math.floor(rows.length/2)
      const top=Math.max(...rows.slice(0,mid)), bottom=Math.max(...rows.slice(mid))
      return Math.min(top,bottom)>100 && (dy<0 ? bottom>top*1.2 : top>bottom*1.2)
    },'the nearer edge of the square preview must be wider, dy='+dy)
    await tap(page,'回正')
  }
  await tap(page,'关闭')
}

async function checkPerspective(page:Page) {
  for (const dx of [105,-105]) {
    await dragStage(page,dx,0)
    await page.locator('.ends').waitFor({state:'hidden'})
    const columns=await coloredPixels(page,'column'), width=columns.length
    const filled=columns.map(h=>h>5)
    const left=filled.indexOf(true), right=filled.lastIndexOf(true)
    assert.ok(right-left>width*.45 && right-left<width*.7,'a foreshortened ruler should not zoom to fill the screen')
    const a=Math.max(...columns.slice(left,left+90)), b=Math.max(...columns.slice(right-90,right+1))
    assert.ok(dx>0 ? a>b*1.25 : b>a*1.25,'the nearer end should look larger')
    await tap(page,'回正')
    await page.locator('.ends').waitFor({state:'visible'})
  }
}

// Pausing a reduced frame restores the finish. Compare the actual lens
// and pose across that transition, then require pixel equality at rest.
async function checkPause(page:Page) {
  const model=page.locator('.stage canvas').first()
  const frame=()=>model.screenshot({scale:'css'})
  const state=()=>model.evaluate((c:HTMLCanvasElement)=>{
    const gl=c.getContext('webgl2')
    const matrices=gl && ['projectionMatrix','modelViewMatrix'].map(key=>{
      const program=gl.getParameter(gl.CURRENT_PROGRAM)
      return Array.from(gl.getUniform(program,gl.getUniformLocation(program,key)!))
    })
    return {matrices,width:c.width,baked:c.style.filter==='none'}
  })
  const inMotion=await state(), before=await frame()
  await button(page,'暂停').dispatchEvent('click')
  const atRest=await state(), paused=await frame()
  assert.deepEqual(atRest.matrices,inMotion.matrices,'restoring detail must not move the ruler')
  assert.ok(!atRest.baked && atRest.width>=inMotion.width)
  if (!inMotion.baked && inMotion.width===atRest.width) assert.ok(paused.equals(before))
  await page.clock.fastForward(15000)
  assert.ok((await frame()).equals(paused),'paused frame must remain unchanged')
  return before
}

async function checkReorientation(page:Page,name:string) {
  await tap(page,'鱼')
  await tap(page,'实物跟拼')
  await checkPerspective(page)
  const model=page.locator('.stage canvas').first()
  const overlay=page.locator('.stage canvas[role=img]')
  const slider=page.getByRole('slider',{name:'本步播放进度'})
  const progress=async()=>Number(await slider.inputValue())
  assert.equal(await slider.count(),0,'no folding control on a setup step')
  const frame=()=>model.screenshot({scale:'css'})
  // The four projected corners encode the seam's position, angle and size.
  // Track the complete paths independently of the visible segments on top.
  await overlay.evaluate((c:HTMLCanvasElement)=>{
    const ctx=c.getContext('2d')!
    const clear=ctx.clearRect.bind(ctx)
    let paints=0
    ctx.clearRect=(...args)=>{
      c.dataset.paints=String(++paints)
      if (!c.dataset.firstHeight && document.querySelector('.scrub')) c.dataset.firstHeight=String(c.height)
      delete c.dataset.seam;delete c.dataset.arrow;clear(...args)
    }
    const move=ctx.moveTo.bind(ctx),line=ctx.lineTo.bind(ctx),close=ctx.closePath.bind(ctx)
    let points:number[]=[]
    ctx.moveTo=(x,y)=>{points=[x,y];move(x,y)}
    ctx.lineTo=(x,y)=>{points.push(x,y);line(x,y)}
    ctx.closePath=()=>{
      if(points.length===8)c.dataset.seam=JSON.stringify(points)
      close()
    }
    const stroke=ctx.stroke.bind(ctx)
    ctx.stroke=()=>{
      if(points.length>8 && ctx.getLineDash().length)c.dataset.arrow=JSON.stringify(points)
      stroke()
    }
  })
  const seam=()=>overlay.getAttribute('data-seam')
  const pan=async(dx:number,dy:number)=>{
    const before:number[]=JSON.parse((await seam())!)
    await twoFingers(page,[60,60,60,60,60],dx,dy)
    const after:number[]=JSON.parse((await seam())!)
    assert.equal(after.length,8)
    assert.ok(after.every((v,i)=>Math.abs(v-before[i]-(i%2?dy:dx))<.01),
      'each corner follows the fingers without rotating or changing magnification')
  }
  const marked=()=>overlay.evaluate((c:HTMLCanvasElement)=>
    c.getContext('2d')!.getImageData(0,0,c.width,c.height).data.some(v=>v>0))
  const turning=()=>page.getByText('先转整把魔尺',{exact:true}).isVisible()
  const waiting=()=>page.getByText('把手里的魔尺摆成这样',{exact:true}).isVisible()
  const click=(label:string)=>button(page,label).dispatchEvent('click')
  const advance=(ms:number)=>page.clock.fastForward(ms)
  const settle=async()=>{
    await advance(3200)
    if (await waiting()) {await click('看怎么折');await advance(650)}
    await advance(460)
    await advance(2400)
  }
  const now=Date.now()
  await page.clock.install({time:now})
  await page.clock.pauseAt(now+10000)
  await click('摆好啦')
  assert.ok(await turning(),'from setup to the first fold')
  assert.ok(!await slider.isVisible(),'do not seek through a camera move')
  await advance(3200)
  assert.ok(await waiting(),'a long frame must not skip the first stop')
  assert.equal(await overlay.getAttribute('data-first-height'),await overlay.getAttribute('height'),
    'the first frame already accounts for the height of the slider')
  assert.equal(await progress(),0)
  const original=await seam()
  assert.ok(original && await button(page,'看近点').isVisible())
  await click('看近点')
  const close=await seam()
  assert.notEqual(close,original)
  assert.ok(await overlay.evaluate((c:HTMLCanvasElement)=>{
    const ctx=c.getContext('2d')!, p:number[]=JSON.parse(c.dataset.seam!)
    const pixels=ctx.getImageData(0,0,c.width,c.height).data
    const edge=(i:number)=>Array.from({length:41},(_,k)=>{
      const t=.1+k*.02
      const x=Math.floor((p[i]*(1-t)+p[i+2]*t)*c.width/c.clientWidth)
      const y=Math.floor((p[i+1]*(1-t)+p[i+3]*t)*c.height/c.clientHeight)
      return pixels[(y*c.width+x)*4+3]
    })
    const front=edge(0), back=edge(4)
    return Math.min(...front)>250 && Math.min(...back)<10 && Math.max(...back)>120 && Math.max(...back)<250
      && !ctx.getLineDash().length && ctx.globalAlpha===1
  }),'solid front edge, translucent dashes behind the moving piece, solid cues afterwards')
  if(name==='chromium'){
    await twoFingers(page,[40,40,40],455,-180)
    const pos:number[]=JSON.parse((await seam())!)
    assert.ok(await overlay.evaluate((c,p)=>{
      const r=c.getBoundingClientRect()
      return document.elementFromPoint(r.x+(p[0]+p[4])/2,r.y+(p[1]+p[5])/2)===c
    },pos),'the working seam must stay clear of the view controls')
    await click('看全尺')
    await click('看近点')
    assert.equal(await seam(),close)
    await twoFingers(page,[25,70,100,115])
    await pan(-64,48) // at the 4× zoom limit
  }
  await click('看全尺')
  assert.equal(await seam(),original)
  // With the clock paused, all six moves arrive before the next frame.
  // Releasing the pointer must flush the final pose exactly once.
  const paints=async()=>Number(await overlay.getAttribute('data-paints'))
  const start=await paints()
  await dragStage(page,52,34,6)
  const rotated=await seam()
  assert.notEqual(rotated,original)
  await advance(32)
  assert.equal(await paints(),start+1,'merge rapid input and cancel the queued paint on release')
  await overlay.dispatchEvent('wheel',{deltaY:-200,cancelable:true})
  const adjusted=await seam()
  assert.notEqual(adjusted,rotated)
  await advance(10000)
  assert.ok(await waiting())
  assert.equal(await seam(),adjusted)
  await click('回正')
  assert.equal(await seam(),original)
  await click('重看转向')
  assert.ok(await turning() && !await marked())
  await advance(3200)
  await click('看近点')
  await dragStage(page,44,-26)
  await overlay.dispatchEvent('wheel',{deltaY:135,cancelable:true})
  if(name==='chromium') await pan(76,-52)
  const chosen=await seam()
  assert.notEqual(chosen,close)
  await click('看怎么折')
  for (const ms of [200,680,800,1200]) {
    await advance(ms)
    assert.equal(await seam(),chosen,'keep the adjusted close-up throughout the fold')
  }
  await click('重播')
  assert.equal(await seam(),chosen,'replay from the chosen camera')
  await advance(3000)
  await click('回正')
  await click('看近点')
  await click('重播')
  await advance(420+1050)
  assert.equal(await progress(),50,'track the hinge without the initial hold')
  assert.ok(await overlay.evaluate((c:HTMLCanvasElement)=>{
    const ctx=c.getContext('2d')!, p:number[]=JSON.parse(c.dataset.arrow!)
    const pixels=ctx.getImageData(0,0,c.width,c.height).data
    const alpha=Array.from({length:p.length/2},(_,i)=>{
      const x=Math.floor(p[2*i]*c.width/c.clientWidth), y=Math.floor(p[2*i+1]*c.height/c.clientHeight)
      return pixels[(y*c.width+x)*4+3]
    })
    return alpha[0]>250 && alpha.at(-1)!>250 && Math.min(...alpha)<25 && alpha.some(a=>a>140 && a<245)
      && !ctx.getLineDash().length && ctx.globalAlpha===1
  }),'the half-folded arrow has two solid ends and translucent dashes behind the piece')
  await picture(page,name+'-arrow')
  await advance(2000)
  await click('回正')
  await click('下一步')
  await advance(550)
  assert.ok(await turning())
  assert.ok(!await marked(),'no fold cues while rotating')
  const before=await checkPause(page)
  await click('继续')
  await advance(910)
  assert.ok(!(await frame()).equals(before),'the camera must move')
  assert.ok(!await marked())
  await picture(page,name+'-reorient')
  await advance(940)
  assert.ok(await waiting() && await marked(),'locate the seam on the whole ruler')
  for(const scheme of ['dark','light'] as const){
    await page.emulateMedia({colorScheme:scheme})
    for(const size of [{width:320,height:568},{width:568,height:320},portrait,landscape]){
      await page.setViewportSize(size)
      await advance(50)
      await fit(page)
      assert.ok(await button(page,'看怎么折').isVisible() && await button(page,'下一步').isVisible())
      assert.ok(await page.locator('.playback button').evaluateAll(keys=>keys.every(key=>{
        const r=key.getBoundingClientRect()
        return key.scrollWidth<=key.clientWidth+1 && r.width>=44 && r.height>=44 &&
          key.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
      })),name+' '+scheme+' '+size.width)
      await picture(page,name+'-waiting-'+scheme+'-'+size.width)
    }
  }
  // The canvas screenshot includes the controls painted over it. Wait
  // for their theme transition before comparing the stationary ruler.
  await page.locator('.start-stage').evaluate(async stage=>{
    await Promise.all(stage.getAnimations({subtree:true}).map(a=>a.finished))
  })
  const wide=await frame()
  const whole=await seam()
  await picture(page,name+'-aligned')
  await click('循环本步')
  await advance(60000)
  await click('循环本步')
  await click('数一数')
  await click('关闭')
  assert.ok(await waiting() && (await frame()).equals(wide),'stay aligned until explicitly continued')
  await click('看怎么折')
  await advance(160)
  assert.ok(!await waiting() && await marked())
  assert.ok(await button(page,'第 2 / 5 步').isVisible(),'play only this fold')
  assert.equal(await seam(),whole,'no automatic close-up after alignment')
  const ready=await frame()
  await advance(200)
  assert.ok((await frame()).equals(ready),'pause at the new angle before folding')
  await advance(300)
  await advance(700)
  assert.notDeepEqual(await frame(),ready,'the hinge must move after the pause')
  assert.equal(await seam(),whole,'the working seam stays still while the tail moves')
  await picture(page,name+'-fold')
  await click('重播')
  assert.ok(!await turning(),'replay just the hinge')
  await click('播放速度')
  const stop=page.getByRole('switch',{name:'转到位后暂停'})
  assert.ok(await stop.isChecked())
  assert.deepEqual(await page.locator('.speeds button').allTextContents(),['0.5×','0.75×','1×','1.5×','2×'])
  await picture(page,name+'-speed')
  await advance(5000)
  await click('0.5×')
  assert.ok((await frame()).equals(ready),'the settings dialog freezes playback')
  await advance(3000)
  await click('暂停')
  const frozen=await frame()
  assert.ok(!frozen.equals(ready),'half speed should still be mid-fold')
  await click('播放速度')
  await click('2×')
  await advance(15000)
  assert.ok((await frame()).equals(frozen),'changing speed must not unpause or restart')
  await click('继续')
  await advance(200)
  assert.ok(!(await frame()).equals(frozen) && await button(page,'暂停').isVisible())
  await advance(400)
  assert.ok(!await button(page,'暂停').isVisible(),'remaining 1020 ms finish in 510 ms at 2×')
  await click('播放速度')
  await click('1×')
  await click('下一步')
  assert.ok(await button(page,'第 3 / 5 步').isVisible())
  await advance(3200)
  assert.ok(await waiting())
  await dragStage(page,46,32)
  const turned=await seam()
  if(name==='chromium') await twoFingers(page,[60,70,80,90,84])
  else await overlay.dispatchEvent('wheel',{deltaY:-170,cancelable:true})
  assert.notEqual(await seam(),turned,'pinch or wheel changes the scale')
  if(name==='chromium') {
    await pan(-172,32)
    await pan(28,-16)
    const centred=await seam()
    await click('这步拼完')
    await click('继续拼')
    assert.equal(await seam(),centred)
  }
  const custom=await seam()
  assert.ok(custom && await waiting(),'zoom and pan without resuming')
  await picture(page,name+'-chosen')
  const bar=(await slider.boundingBox())!, mid=bar.x+bar.width/2, row=bar.y+bar.height/2
  assert.ok(bar.height>=44)
  await page.touchscreen.tap(mid,row)
  assert.ok(!await waiting() && Math.abs(await progress()-50)<1,'seek directly from the alignment stop')
  assert.equal(await seam(),custom)
  const selected=await frame()
  await advance(8000)
  assert.ok((await frame()).equals(selected),'release keeps the chosen frame')
  await click('继续')
  await advance(420)
  assert.ok(Math.abs(await progress()-70)<1,'continue from halfway without the initial hold')
  assert.equal(await seam(),custom,'retain rotation, zoom and pan')
  await picture(page,name+'-chosen-fold')
  await advance(2000)
  const complete=await frame()
  assert.equal(await progress(),100)
  await page.mouse.move(bar.x+bar.width-12,row)
  await page.mouse.down()
  for (const [x,target] of [[bar.x-10,0],[bar.x+bar.width+10,100],[mid,50]]) {
    await page.mouse.move(x,row,{steps:4})
    assert.ok(Math.abs(await progress()-target)<1)
    assert.equal(await seam(),custom,'scrubbing only moves the free end')
    if (target===0) assert.notDeepEqual(await frame(),complete)
    if (target===100) assert.ok((await frame()).equals(complete),'seek to the settled frame')
  }
  await page.mouse.up()
  await click('循环本步')
  await advance(9000)
  assert.ok(Math.abs(await progress()-50)<1 && await button(page,'继续').isVisible())
  await picture(page,name+'-scrub')
  await click('继续')
  await advance(1200)
  assert.ok((await frame()).equals(complete),'finish the loop in the chosen view')
  await page.touchscreen.tap(mid,row)
  await advance(8000)
  assert.ok((await frame()).equals(selected),'scrub back from the loop delay and cancel its timer')
  await click('循环本步')
  await click('继续')
  await advance(1200)
  assert.equal(await seam(),custom)
  await click('回正')
  const landed=await frame()
  await click('下一步')
  assert.ok(!await turning(),'steps 3 and 4 have the same angle')
  assert.ok(!await marked() && !await slider.isVisible(),'wait for the camera to reach the next seam')
  await advance(200)
  const between=await frame()
  assert.notDeepEqual(between,landed,'pan even when the angle stays the same')
  await advance(260)
  assert.ok(await marked() && !await waiting() && await slider.isEnabled())
  assert.equal(await progress(),0,'reset for the next fold')
  assert.notDeepEqual(await frame(),between,'finish approaching before folding')
  await advance(2300)
  await click('上一步')
  assert.ok(!await turning() && !await marked() && !await slider.isVisible(),'return at the same angle')
  const retreat=await frame()
  await advance(170)
  assert.notDeepEqual(await frame(),retreat,'unwind the visible fold before returning to the previous seam')
  await click('暂停')
  const reversing=await frame()
  await advance(1500)
  assert.ok((await frame()).equals(reversing),'pause midway through a reverse transition')
  await click('继续')
  await settle()
  assert.equal(await progress(),100)
  const box=(await overlay.boundingBox())!
  const x=box.x+box.width/2,y=box.y+box.height/2
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x+80,y)
  await page.mouse.up()
  await click('下一步')
  assert.ok(await turning(),'include a manually adjusted angle')
  await advance(600)
  await page.mouse.down()
  await page.mouse.move(x+50,y+20)
  const held=await frame()
  await advance(5000)
  assert.ok((await frame()).equals(held),'wait for the drag to finish')
  await page.mouse.up()
  assert.ok(await waiting(),'keep the chosen angle after release')
  await settle()
  assert.notDeepEqual(await frame(),held)
  await click('播放速度')
  await stop.dispatchEvent('click')
  await click('2×')
  await click('下一步')
  assert.ok(await turning())
  await advance(1500)
  assert.ok(!await turning() && !await waiting(),'optional continuous turn and fold')
  await advance(1300)
  assert.ok(!await button(page,'暂停').isVisible())
  await click('播放速度')
  await stop.dispatchEvent('click')
  await click('1×')
  await page.emulateMedia({reducedMotion:'reduce'})
  await click('上一步')
  assert.ok(!await turning() && await marked(),'respect reduced motion')
  await settle()
  await visible(page,'第 4 / 5 步')
  await page.emulateMedia({reducedMotion:'no-preference'})
  // Skip two steps while a half-turn is still playing. A second tap
  // during the landing must start on exactly the last painted pose.
  await click('查看全部步骤')
  await click('第 1 步')
  await settle()
  await click('重播')
  await advance(1470)
  assert.equal(await progress(),50)
  await click('下一步')
  await advance(80)
  const landing=await frame()
  await click('下一步')
  assert.ok((await frame()).equals(landing),'keep the partially folded pose on a second tap')
  await advance(80)
  assert.notDeepEqual(await frame(),landing,'finish the skipped folds')
  await settle()
  assert.equal(await progress(),100)
  await click('上一步')
  assert.ok(await turning() && !await marked())
  await advance(170)
  const unwinding=await frame()
  await click('上一步')
  assert.ok((await frame()).equals(unwinding),'a second Back tap keeps the last painted angle')
  await advance(110)
  const returning=await frame()
  await click('下一步')
  assert.ok((await frame()).equals(returning),'reversing direction must not snap to a landing pose')
  await settle()
  await visible(page,'第 2 / 5 步')
  await click('上一步')
  await advance(4200)
  assert.ok(await waiting() && await marked(),'realign before demonstrating the previous fold')
  await click('看怎么折')
  await advance(1470)
  assert.equal(await progress(),50)
  const foldingY=(await model.boundingBox())!.y
  await click('上一步')
  assert.ok(Math.abs((await model.boundingBox())!.y-foldingY)<1,'the setup heading does not shift the first frame')
  await advance(3000)
  assert.ok(await button(page,'摆好啦').isVisible() && !await marked())
  await click('返回')
  await click('恐龙')
  await click('实物跟拼')
  await click('查看全部步骤')
  await click('第 16 步')
  await advance(3200)
  assert.ok(await waiting())
  const dinosaur=await frame()
  await advance(30000)
  assert.ok(await waiting() && await marked() && (await frame()).equals(dinosaur),'hold the alignment while handling a real ruler')
  await click('看怎么折')
  await advance(160)
  await visible(page,'第 16 / 25 步')
  assert.match(await page.locator('.action-copy').innerText(),/握住/)
  await picture(page,name+'-dinosaur-grip')
  console.log(name,'turn, adjust, fold without reframing, pause, speed, replay and reduced motion passed')
}

async function checkLoop(page:Page) {
  const overlay=page.locator('.stage canvas[role=img]')
  await overlay.evaluate((canvas:HTMLCanvasElement)=>{
    const context=canvas.getContext('2d')!
    const clear=context.clearRect.bind(context)
    let last=performance.now(),cycles=0
    context.clearRect=(...args)=>{
      const now=performance.now()
      // The hold at the end of a demonstration lasts 1.4 s.
      if(now-last>1000) canvas.dataset.cycles=String(++cycles)
      clear(...args)
      last=now
      if(cycles>=3)context.clearRect=clear
    }
  })
  await tap(page,'循环本步')
  await page.locator('canvas[data-cycles="3"]').waitFor({timeout:16500})
  await visible(page,'第 2 / 23 步')
  await tap(page,'循环本步')
  await page.waitForTimeout(2400)
  const stopped=await overlay.screenshot()
  await page.waitForTimeout(1750)
  assert.ok((await overlay.screenshot()).equals(stopped),'stopped loop must stay at the result')
  await tap(page,'重播')
  await page.waitForTimeout(660)
  await tap(page,'暂停')
  const paused=await overlay.screenshot()
  assert.ok(!paused.equals(stopped))
  // Simulate the visibility events without assuming the host OS suspends
  // a background tab. A device lock/resume is covered by the iPad checklist.
  await page.evaluate(()=>{
    Object.defineProperty(document,'hidden',{configurable:true,value:true})
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.waitForTimeout(100)
  await page.evaluate(()=>{
    Reflect.deleteProperty(document,'hidden')
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await visible(page,'第 2 / 23 步')
  assert.ok((await overlay.screenshot()).equals(paused),'return to the same paused frame')
  await tap(page,'继续')
  await button(page,'暂停').waitFor({state:'detached'})
  assert.ok((await overlay.screenshot()).equals(stopped),'finish the remaining fold')
}

async function checkPair(page:Page,name:string) {
  await page.setViewportSize(portrait)
  await tap(page,'双尺')
  assert.equal(await page.locator('.grid > .tile').count(),6)
  await waitForImages(page)
  await picture(page,name+'-pairs')
  await tap(page,'跳楼机，双尺')
  await tap(page,'实物跟拼')
  await visible(page,'先把 36 段长尺摆直')
  await tap(page,'循环本步')
  await tap(page,'查看全部步骤')
  await tap(page,'36 段 · 第 5 步')
  const model=page.locator('.start-stage .stage canvas').first()
  const handoff=page.locator('.start-stage.approaching .stage[data-refocusing]')
  await model.evaluate(c=>c.setAttribute('data-long-ruler',''))
  await tap(page,'换短尺')
  await handoff.waitFor()
  assert.ok(await model.evaluate(c=>c.hasAttribute('data-long-ruler')),'keep the long ruler on the same canvas during the swap')
  await visible(page,'放好长尺，换 24 段短尺')
  await picture(page,name+'-swap')
  await tap(page,'对照长尺')
  await tap(page,'继续拼')
  await tap(page,'摆好啦')
  await visible(page,'从绿头数第 1 道缝')
  assert.equal(await button(page,'循环本步').getAttribute('aria-pressed'),'true')
  await tap(page,'循环本步')
  await tap(page,'数一数')
  assert.equal(await page.locator('dialog .locator path').count(),27)
  await tap(page,'看怎么转')
  for(const viewport of [{width:320,height:568},portrait,landscape]) {
    await page.setViewportSize(viewport)
    await fit(page)
  }
  await picture(page,name+'-short')
  await tap(page,'播放速度')
  const stop=page.getByRole('switch',{name:'转到位后暂停'})
  await stop.uncheck()
  await tap(page,'0.75×')
  await tap(page,'返回')
  await page.reload()
  await visible(page,'双尺 · 第 7 / 28 步')
  await page.locator('.home-actions .secondary').tap()
  await visible(page,'24 段 · 座舱')
  await tap(page,'播放速度')
  assert.equal(await button(page,'0.75×').getAttribute('aria-pressed'),'true')
  assert.ok(!await stop.isChecked(),'keep speed and automatic pause preferences offline')
  await stop.check()
  await tap(page,'1×')
  await tap(page,'上一步')
  await tap(page,'上一步')
  await visible(page,'36 段 · 立柱和底座')
  await tap(page,'查看全部步骤')
  await tap(page,'两把合起来')
  await visible(page,'第 28 / 28 步')
  await tap(page,'播放速度')
  await tap(page,'0.75×')
  await page.setViewportSize({width:320,height:568})
  await fit(page)
  assert.ok(await page.locator('.lesson-head h1').evaluate(h=>h.scrollWidth<=h.clientWidth),'leave room for the title')
  await page.setViewportSize(landscape)
  await tap(page,'播放速度')
  await tap(page,'1×')
  await fit(page)
  // Capturing a high-DPI WebGL frame can itself outlast the slide on a
  // software renderer. Compare the same three instants on both engines.
  await button(page,'暂停').waitFor({state:'detached'})
  const now=Date.now()
  await page.clock.install({time:now})
  await page.clock.pauseAt(now+10000)
  await button(page,'重播').dispatchEvent('click')
  const separate=await model.screenshot({scale:'css'})
  await page.clock.fastForward(460)
  await page.clock.fastForward(1360)
  const slider=page.getByRole('slider',{name:'本步播放进度'})
  assert.equal(Number(await slider.inputValue()),50)
  await picture(page,name+'-slide')
  const moving=await checkPause(page)
  assert.equal(Number(await slider.inputValue()),50,'pause the two-ruler assembly at its midpoint')
  await button(page,'继续').dispatchEvent('click')
  await page.clock.fastForward(1600)
  const joined=await model.screenshot({scale:'css'})
  const bar=(await slider.boundingBox())!
  await page.touchscreen.tap(bar.x+bar.width/2,bar.y+bar.height/2)
  await page.clock.fastForward(8000)
  assert.ok(Math.abs(Number(await slider.inputValue())-50)<1 && await button(page,'继续').isVisible())
  assert.notDeepEqual(await model.screenshot({scale:'css'}),joined)
  await button(page,'继续').dispatchEvent('click')
  await page.clock.fastForward(1500)
  assert.ok((await model.screenshot({scale:'css'})).equals(joined),'resume the remaining half of the slide')
  await model.evaluate(c=>c.setAttribute('data-assembly',''))
  await button(page,'上一步').dispatchEvent('click')
  await handoff.waitFor()
  assert.ok(!await slider.isVisible() && await page.locator('.scrub input').isDisabled())
  await page.clock.fastForward(300)
  await button(page,'暂停').dispatchEvent('click')
  const apart=await model.screenshot({scale:'css'})
  assert.notDeepEqual(apart,joined,'separate the two rulers before returning to the short one')
  await page.clock.fastForward(1500)
  assert.ok((await model.screenshot({scale:'css'})).equals(apart),'pause the handoff')
  await button(page,'继续').dispatchEvent('click')
  await page.clock.fastForward(3500)
  await page.clock.fastForward(3000)
  assert.equal(await slider.inputValue(),'100')
  await button(page,'合起来').dispatchEvent('click')
  await handoff.waitFor()
  assert.ok(await model.evaluate(c=>c.hasAttribute('data-assembly')),'join on the original canvas')
  await page.clock.fastForward(2400)
  assert.ok((await model.screenshot({scale:'css'})).equals(separate),'return to the separated pose before assembly')
  await page.clock.fastForward(3500)
  assert.ok((await model.screenshot({scale:'css'})).equals(joined),'repeat the same assembly path')
  await page.clock.resume()
  assert.notDeepEqual(separate,moving)
  assert.notDeepEqual(moving,joined)
  assert.notDeepEqual(separate,joined)
  await dragAndCenter(page)
  await tap(page,'对照成品')
  await visible(page,'跳楼机成品')
  await tap(page,'继续拼')
  await tap(page,'返回')
  await tap(page,'闯关')
  await page.locator('.awards button').last().tap()
  await tap(page,'跳楼机，双尺')
  await tap(page,'实物挑战')
  await tap(page,'看提示')
  await visible(page,'提示 28 / 28')
  await tap(page,'上一条提示')
  await visible(page,'提示 27 / 28 · 24 段')
  await tap(page,'下一条提示')
  await tap(page,'跟着拼')
  await visible(page,'第 28 / 28 步')
  await tap(page,'我拼好啦')
  await tap(page,'回到图鉴')
  await button(page,'跳楼机，双尺，已拼好').waitFor()
  await button(page,'升降塔').waitFor()
  console.log(name,'paired steps, independent ruler change, resume, assembly animation and hints passed')
}

async function run(engine:typeof chromium) {
  const s=await fixture(), recovery=await fixture(), name=engine.name()
  let browser
  try {
    browser=await engine.launch({headless:true})
    const errors:string[]=[]
    const camera=await browser.newPage({...options,viewport:landscape})
    camera.on('pageerror',e=>errors.push(e.message))
    await camera.goto(s.url)
    await checkSquarePreview(camera)
    await checkReorientation(camera,name)
    await camera.close()
    const context=await browser.newContext(options)
    context.on('page',page=>page.on('pageerror',e=>errors.push(e.message)))
    context.setDefaultTimeout(9000)
    const p=await context.newPage()
    await install(p,s.url)
    await waitForImages(p)
    await picture(p,name+'-showcase')
    await tap(p,'全部造型')
    await waitForImages(p)
    assert.equal(await p.locator('.grid > .tile').count(),playable.length)
    const cached=await p.evaluate(async()=> (await (await caches.open((await caches.keys())[0])).keys()).length)
    assert.equal(cached,s.count-1)
    await fit(p)
    await picture(p,name+'-home')
    await tap(p,'拓展造型')
    assert.equal(await p.locator('.grid > .tile').count(),playable.filter(m=>!m.card).length)
    assert.equal(await p.locator('.grid .number').count(),0)
    await tap(p,'4 星难度')
    assert.equal(await p.locator('.grid > .tile').count(),playable.filter(m=>m.level===4).length)
    await tap(p,'全部难度')
    console.log(name,browser.version(),s.size,'bytes,',cached,'offline assets')
    // Removing the server works even when the browser's network-override
    // machinery would otherwise intercept navigation before the worker.
    s.close()
    await p.close()
    const page=await context.newPage()
    await page.goto(s.url)
    await visible(page,'换个造型')
    const opening=await page.evaluate(()=>Math.round(performance.now()))
    await checkAppearance(page,name)
    await tap(page,'全部造型')
    for (const shape of ['戒指','王冠']) assert.equal(await button(page,shape).locator('.number').innerText(),'35 · 推算版')
    await tap(page,'按卡号找')
    await visible(page,'共 42 张')
    await waitForImages(page)
    assert.equal(await page.locator('.archive > *').count(),42)
    const card35=page.locator('.archive > *').nth(34)
    assert.equal(await card35.locator('.number').innerText(),'35 · 推算版')
    assert.deepEqual(await card35.locator('button b').allTextContents(),['戒指','王冠'])
    for (const viewport of [landscape,{width:320,height:568},{width:375,height:812},portrait]) {
      await page.setViewportSize(viewport)
      const clipped=await page.locator('.archive .double').evaluateAll(cards=>cards.flatMap(card=>{
        const box=card.getBoundingClientRect()
        return Array.from(card.querySelectorAll('b, .number, .stars')).filter(label=>{
          const r=label.getBoundingClientRect()
          return r.bottom>box.bottom || r.top<box.top || r.left<box.left || r.right>box.right || r.height<(label.matches('.stars')?12:14) ||
            (label.matches('.number') && r.height>24)
        }).map(label=>label.textContent)
      }))
      assert.deepEqual(clipped,[],'double card caption clipping at '+viewport.width)
    }
    await page.locator('.archive > *').last().scrollIntoViewIfNeeded()
    await picture(page,name+'-archive')
    await tap(page,'剑')
    await button(page,'实物跟拼').waitFor()
    await tap(page,'看原卡')
    assert.equal(await page.locator('dialog img.reference').getAttribute('src'),'./cards/2.webp')
    await tap(page,'关闭')
    await tap(page,'泡泡枪，双尺')
    await visible(page,'36 段 + 24 段，按原卡推导')
    await tap(page,'看原卡')
    await waitForImages(page)
    assert.equal(await button(page,'实物跟拼').count(),1)
    for (const viewport of [landscape,{width:375,height:812},portrait]) {
      await page.setViewportSize(viewport)
      assert.ok(await page.locator('dialog').evaluate(d=>d.scrollWidth<=d.clientWidth && d.scrollHeight<=d.clientHeight))
      assert.equal(await page.locator('dialog .clue img').count(),2)
    }
    await picture(page,name+'-clue')
    await tap(page,'36 段改编版「双柄泡泡枪」')
    await button(page,'实物跟拼').waitFor()
    await tap(page,'双尺版「泡泡枪」')
    await visible(page,'36 段 + 24 段，按原卡推导')
    await tap(page,'关闭')
    await tap(page,'返回图鉴')
    await tap(page,'拓展造型')
    await tap(page,'斜座台灯')
    await tap(page,'对照 6 号原卡')
    await waitForImages(page)
    assert.equal(await page.locator('dialog img.reference').getAttribute('src'),'./cards/6.webp')
    await picture(page,name+'-compare')
    await tap(page,'看立体图')
    await button(page,'实物跟拼').waitFor()
    await tap(page,'关闭')
    await tap(page,'全部难度')
    await tap(page,'麦克风')
    await tap(page,'看原卡')
    await waitForImages(page)
    await tap(page,'看立体图')
    await tap(page,'实物跟拼')
    await tap(page,'看图挑战')
    await tap(page,'看提示')
    await tap(page,'下一条提示')
    await visible(page,'提示 2 / 23')
    await tap(page,'跟着拼')
    await visible(page,'第 2 / 23 步')
    await fit(page)
    await page.setViewportSize(landscape)
    await page.waitForTimeout(550)
    await fit(page)
    await picture(page,name+'-learn')
    console.log(name,'offline restart',opening,'ms, rendering with',await renderer(page))
    await checkLoop(page)
    await dragAndCenter(page)
    await visible(page,'第 2 / 23 步')
    await tap(page,'下一步')
    await tap(page,'上一步')
    if (await page.locator('.start-stage.turning,.start-stage.waiting').count()) await tap(page,'看怎么折')
    await page.locator('.start-stage.orienting').waitFor({state:'detached'})
    await tap(page,'重播')
    await tap(page,'看全尺')
    await tap(page,'看近点')
    await tap(page,'数一数')
    await visible(page,'第 1 / 6 道')
    await tap(page,'看怎么转')
    await tap(page,'这步拼完')
    await tap(page,'继续拼')
    await tap(page,'查看全部步骤')
    await picture(page,name+'-steps')
    await tap(page,'第 23 步')
    await tap(page,'返回')
    await page.reload()
    await visible(page,'第 23 / 23 步')
    await picture(page,name+'-continue')
    await page.locator('.home-actions .secondary').tap()
    await tap(page,'查看全部步骤')
    assert.ok(await page.locator('[aria-current=step]').evaluate(el=>{
      const box=el.parentElement!.getBoundingClientRect(), item=el.getBoundingClientRect()
      return item.top>=box.top-1 && item.bottom<=box.bottom+1
    }),'the current step must be visible on open')
    await picture(page,name+'-steps-last')
    await tap(page,'关闭')
    await tap(page,'对照成品')
    await picture(page,name+'-end')
    await tap(page,'继续拼')
    await tap(page,'我拼好啦')
    await tap(page,'回到图鉴')
    await tap(page,'麦克风，已拼好')
    await tap(page,'实物跟拼')
    await tap(page,'看图挑战')
    await tap(page,'我拼好啦')
    await tap(page,'回到图鉴')
    await tap(page,'闯关')
    await visible(page,'已拼好 1 / '+playable.filter(m=>!m.pair).length)
    await tap(page,'正方形')
    await tap(page,'实物挑战')
    await visible(page,'看图挑战')
    await tap(page,'我拼好啦')
    await tap(page,'回到图鉴')
    await tap(page,'创作')
    await tap(page,'自由创作')
    await fit(page)
    await picture(page,name+'-editor')
    await dragAndCenter(page)
    assert.ok(await button(page,'保存作品').isDisabled())
    const pick=page.locator('.stage canvas[role=img]')
    const area=(await pick.boundingBox())!
    await pick.tap({position:{x:area.width*.25,y:area.height/2}})
    const selected=page.locator('.locator.interactive')
    assert.notEqual(await selected.getAttribute('aria-label'),'从深蓝端数第 18 道缝')
    await pick.tap({position:{x:area.width/2,y:area.height/2}})
    assert.equal(await selected.getAttribute('aria-label'),'从深蓝端数第 18 道缝')
    // Look along the joint from the two opposite sides. The same screen
    // direction should now produce opposite physical turns.
    for (const dx of [95,-95]) {
      const x=area.x+area.width/2, y=area.y+area.height/2
      await tap(page,'回正')
      await page.mouse.move(x,y)
      await page.mouse.down()
      await page.mouse.move(x+dx,y,{steps:6})
      await page.mouse.up()
      await tap(page,'左转一格')
      await page.locator('.editor .primary:enabled').waitFor()
    }
    await tap(page,'保存作品')
    await visible(page,'魔尺已经回到起点啦，先扭出一个新造型吧')
    await tap(page,'重来')
    await tap(page,'重新开始')
    // Two adjacent half turns can return along the long face.
    for (const action of ['右转一格','右转一格','下一道缝','左转一格','左转一格','保存作品'])await tap(page,action)
    await visible(page,'生成 4 步教程')
    await tap(page,'关闭')
    await tap(page,'重来')
    await tap(page,'重新开始')
    // With a quarter turn at 18 instead, the next sweep catches piece 21.
    for (const action of ['左转一格','下一道缝','左转一格','左转一格','下一道缝','左转一格'])await tap(page,action)
    await visible(page,'这里两边都挡住了，换一道缝或撤销')
    await tap(page,'右转一格')
    await visible(page,'这里两边都挡住了，换一道缝或撤销')
    await tap(page,'保存作品')
    await visible(page,'生成 3 步教程')
    await tap(page,'关闭')
    await tap(page,'重来')
    await tap(page,'重新开始')
    const rail=(await selected.boundingBox())!
    await selected.tap({position:{x:rail.width*3/38,y:rail.height/2}})
    assert.equal(await selected.getAttribute('aria-label'),'从深蓝端数第 2 道缝')
    for (const action of ['左转一格','下一道缝','右转一格','下一道缝','左转一格','上一道缝','上一道缝','上一道缝','右转一格'])
      await tap(page,action)
    await visible(page,'会碰到深蓝色和绿色的部分，换个方向试试')
    await tap(page,'左转一格')
    await tap(page,'保存作品')
    await visible(page,'生成 4 步教程')
    await tap(page,'关闭')
    await tap(page,'重来')
    await tap(page,'重新开始')
    for (const action of ['左转一格','右转一格','下一道缝','左转一格','撤销','上一道缝','右转一格','保存作品'])
      await tap(page,action)
    await visible(page,'生成 1 步教程，已省去 2 步重复尝试')
    await page.getByRole('textbox').fill('小转弯')
    await tap(page,'保存')
    await tap(page,'实物跟拼')
    await tap(page,'摆好啦')
    await visible(page,'第 1 / 1 步')
    await tap(page,'返回')
    await tap(page,'本机与备份')
    const [download]=await Promise.all([page.waitForEvent('download'),tap(page,'导出备份')])
    const buffer=await readFile(await download.path())
    const saved=restore(buffer.toString())
    assert.equal(saved.works[0].name,'小转弯')
    assert.deepEqual(saved.works[0].moves,[[18,-1]])
    assert.equal(saved.progress[0].step,1)
    assert.deepEqual(saved.completed,['card-36a','square'])
    await tap(page,'关闭')
    await tap(page,'图鉴')
    await checkPair(page,name)
    await context.close()
    const fresh=await browser.newContext(options)
    fresh.setDefaultTimeout(9000)
    const target=await fresh.newPage()
    target.on('pageerror',e=>errors.push(e.message))
    await install(target,recovery.url)
    await tap(target,'本机与备份')
    const input=target.locator('input[type=file]')
    const file={name:'backup.json',mimeType:'application/json',buffer}
    await input.setInputFiles(file)
    await visible(target,'要覆盖本机记录吗？')
    await tap(target,'取消')
    await visible(target,'0 件作品、0 个进度、0 个已完成造型')
    await input.setInputFiles(file)
    await tap(target,'确认覆盖并恢复')
    await visible(target,'已恢复备份。')
    await input.setInputFiles({...file,buffer:Buffer.from('{"broken":true}')})
    await visible(target,'备份内容不完整或版本不支持，原来的记录已保留。')
    // Abort a real IndexedDB write after put(). Both the in-memory library
    // and the copy read from disk on reload must keep the previous records.
    await input.setInputFiles({...file,buffer:Buffer.from(backup(emptyLibrary()))})
    await visible(target,'要覆盖本机记录吗？')
    await target.evaluate(()=>{
      const put=IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put=function(...args){
        IDBObjectStore.prototype.put=put
        const request=put.apply(this,args)
        this.transaction.abort()
        return request
      }
    })
    await tap(target,'确认覆盖并恢复')
    await visible(target,'本机无法保存，请检查剩余空间。原来的记录已保留。')
    await tap(target,'取消')
    await visible(target,'1 件作品、1 个进度、2 个已完成造型')
    await target.reload()
    await visible(target,'小转弯')
    await tap(target,'本机与备份')
    await visible(target,'1 件作品、1 个进度、2 个已完成造型')
    const [copy]=await Promise.all([target.waitForEvent('download'),tap(target,'导出备份')])
    assert.deepEqual(restore(await readFile(await copy.path(),'utf8')),saved)
    await tap(target,'关闭')
    await testPartialEviction(target,recovery.state)
    await testUpgrade(target,recovery.state)
    await testImmediateUpdate(fresh)
    await fresh.close()
    assert.deepEqual(errors,[])
    console.log(name,'offline, progress, challenge, editor, backup, restore and corrupt file passed')
  } finally {
    await browser?.close()
    s.close()
    recovery.close()
  }
}

async function testPartialEviction(page:Page,state:{broken:boolean}) {
  state.broken=true
  const removed=await page.evaluate(async()=>{
    const cache=await caches.open((await caches.keys())[0])
    return cache.delete('./cards/42.webp')
  })
  assert.ok(removed)
  await page.reload()
  await tap(page,'本机与备份')
  await visible(page,'资源未下载完整，请联网后重新打开。')
  await visible(page,'1 件作品、1 个进度、2 个已完成造型')
  state.broken=false
  await page.reload()
  await tap(page,'本机与备份')
  await visible(page,offlineReady)
  assert.ok(await page.evaluate(async()=>!!(await caches.match('./cards/42.webp'))))
  await tap(page,'关闭')
  console.log('evicted card detected and restored without losing progress')
}

// In waitForFunction a Promise is already truthy. Await each browser query
// before deciding whether an installation or activation has finished.
async function waitForState(condition:()=>Promise<boolean>,message:string){
  const until=Date.now()+10000
  while (!await condition()) {
    if (Date.now()>until) throw new Error(message)
    await new Promise(resolve=>setTimeout(resolve,50))
  }
}

async function testUpgrade(page:Page,state:{update:boolean,broken:boolean,unavailable:number}) {
  const versions=()=>page.evaluate(()=>caches.keys())
  const original=(await versions())[0]
  state.update=true
  state.broken=true
  const failed=await page.evaluate(async()=>{
    const r=await navigator.serviceWorker.ready
    const result=new Promise<string>(resolve=>{
      r.addEventListener('updatefound',()=>{
        const next=r.installing!
        next.addEventListener('statechange',()=>{
          if (['redundant','installed'].includes(next.state)) resolve(next.state)
        })
      },{once:true})
    })
    await r.update()
    return Promise.race([result,new Promise(resolve=>setTimeout(()=>resolve('timeout'),10000))])
  })
  assert.equal(failed,'redundant')
  assert.ok(state.unavailable>0)
  assert.ok((await versions()).includes(original))
  assert.equal(await page.locator('.update-notice').count(),0)
  await page.reload()
  await visible(page,'小转弯')
  await tap(page,'全部造型')
  await tap(page,'按卡号找')
  await waitForImages(page)
  await tap(page,'本机与备份')
  await visible(page,offlineReady)
  await tap(page,'关闭')
  await waitForState(()=>page.evaluate(async()=>!(await navigator.serviceWorker.ready).installing),'failed installation still running')
  await tap(page,'图鉴')
  state.broken=false
  await page.evaluate(async()=>{await (await navigator.serviceWorker.ready).update()})
  await waitForState(()=>page.evaluate(async()=>!!(await navigator.serviceWorker.ready).waiting),'update not installed')
  await visible(page,'新版已下载')
  await button(page,'立即更新').waitFor()
  await tap(page,'本机与备份')
  assert.match(await page.locator('.offline-state').innerText(),/新版已下载.*立即更新/)
  assert.ok((await versions()).includes(original))
  const context=page.context(), url=page.url()
  await page.close()
  const updated=await context.newPage()
  await updated.goto(url)
  await visible(updated,'小转弯')
  await waitForState(()=>updated.evaluate(async()=>{
    const keys=await caches.keys()
    return keys.length===1 && keys[0].includes('updated-')
  }),'new library not activated')
  await tap(updated,'本机与备份')
  await visible(updated,'1 件作品、1 个进度、2 个已完成造型')
  await visible(updated,offlineReady)
  assert.equal(await updated.locator('.update-notice').count(),0)
  console.log('interrupted upgrade, old cached pictures, successful atomic update and persistence passed')
}

async function testImmediateUpdate(context:BrowserContext) {
  const s=await fixture('/snake/')
  const home=await context.newPage(), other=await context.newPage(), editor=await context.newPage()
  try {
    await install(home,s.url)
    await install(other,s.url)
    await tap(other,'实物跟拼')
    await tap(other,'摆好啦')
    await visible(other,'把手里的魔尺摆成这样')
    const pose=()=>other.locator('.stage canvas[role=img]').evaluate((c:HTMLCanvasElement)=>c.toDataURL())
    const before=await pose()
    await install(editor,s.url)
    await tap(editor,'创作')
    await tap(editor,'自由创作')
    await tap(editor,'左转一格')
    await button(editor,'保存作品').waitFor()
    s.state.update=true
    await home.evaluate(async()=>await (await navigator.serviceWorker.ready).update())
    await button(home,'立即更新').waitFor()
    assert.equal(await button(other,'立即更新').count(),0)
    assert.equal(await button(editor,'立即更新').count(),0)
    // A waiting version may lose a file before the child taps the button.
    assert.ok(await home.evaluate(async()=>{
      const key=(await caches.keys()).find(k=>k.includes('updated-'))!
      return (await caches.open(key)).delete('./cards/42.webp')
    }))
    s.state.broken=true
    await tap(home,'立即更新')
    await visible(home,'更新失败，请联网重试')
    assert.ok(await home.evaluate(async()=>!!(await navigator.serviceWorker.ready).waiting))
    s.state.broken=false
    await Promise.all([home.waitForEvent('domcontentloaded'),tap(home,'立即更新')])
    await home.locator('.home-actions .secondary small').waitFor()
    assert.equal(await home.locator('.update-notice').count(),0)
    assert.equal(await home.evaluate(async()=>!!(await navigator.serviceWorker.ready).waiting),false)
    assert.equal(await pose(),before,'updating a different window must not move the toy')
    await tap(other,'看怎么折')
    await other.locator('.action-copy').filter({hasText:'握住'}).waitFor()
    await tap(other,'返回')
    await button(other,'立即更新').waitFor()
    await tap(editor,'保存作品')
    await editor.getByRole('textbox').fill('更新前的小转弯')
    await tap(editor,'保存')
    await editor.getByRole('dialog').getByRole('heading',{name:'更新前的小转弯'}).waitFor()
    s.close()
    await Promise.all([other.waitForEvent('domcontentloaded'),tap(other,'立即更新')])
    await other.locator('.home-actions .secondary small').waitFor()
    assert.equal(await other.locator('.update-notice').count(),0)
    await tap(other,'创作')
    await button(other,'更新前的小转弯').waitFor()
    console.log('one-tap update, failed cache repair, uninterrupted lesson and editor, offline switch passed')
  } finally {
    await editor.close()
    await other.close()
    await home.close()
    s.close()
  }
}

async function testBrokenInstall() {
  const s=await fixture()
  s.state.broken=true
  const browser=await chromium.launch({headless:true})
  try {
    const page=await browser.newPage(options)
    page.setDefaultTimeout(10000)
    await page.goto(s.url)
    await tap(page,'本机与备份')
    await visible(page,'资源未下载完整，请联网后重新打开。')
    assert.ok(s.state.unavailable>0)
    assert.equal(await page.evaluate(()=>!!navigator.serviceWorker.controller),false)
    s.state.broken=false
    await install(page,s.url)
    console.log('partial first download detected, complete retry passed')
    await page.addInitScript(()=>{
      const context=HTMLCanvasElement.prototype.getContext
      Object.defineProperty(HTMLCanvasElement.prototype,'getContext',{
        value:function(kind:string,...params:unknown[]){
          if(kind==='webgl2')return null
          return Reflect.apply(context,this,[kind,...params])
        }
      })
    })
    await page.reload()
    await page.setViewportSize({width:768,height:1024})
    await checkSquarePreview(page)
    await tap(page,'鱼')
    await tap(page,'实物跟拼')
    await tap(page,'摆好啦')
    await fit(page)
    await page.waitForFunction(()=>{
      const c=document.querySelector<HTMLCanvasElement>('.stage canvas')!
      const ctx=c.getContext('2d')
      return c.width>400 && ctx && ctx.getImageData(0,0,c.width,c.height).data.some(v=>v>0)
    })
    assert.equal(await renderer(page),'Canvas2D')
    await tap(page,'下一步')
    await tap(page,'数一数')
    await page.getByRole('dialog').getByRole('button',{name:'暂停'}).tap()
    await visible(page,'第 1 / 6 道')
    await tap(page,'数下一道')
    await visible(page,'第 2 / 6 道')
    await tap(page,'退一道')
    await tap(page,'接着数')
    await visible(page,'第 6 / 6 道')
    await picture(page,'seams')
    await tap(page,'再数一次')
    await visible(page,'第 1 / 6 道')
    await tap(page,'看怎么转')
    await visible(page,'第 2 / 5 步')
    await tap(page,'看怎么折')
    await page.setViewportSize({width:390,height:844})
    await fit(page)
    await page.waitForTimeout(2800)
    await picture(page,'fallback-phone')
    await page.setViewportSize({width:844,height:390})
    await fit(page)
    await picture(page,'fallback-narrow')
    await tap(page,'返回')
    await tap(page,'百变魔尺首页')
    await tap(page,'屏幕上拼')
    await tap(page,'展开选缝')
    await tap(page,'第 5 道缝')
    await visible(page,'转两格，就是半圈')
    // A fallback must still distinguish both sides of the working joint.
    const pigments=await page.locator('.board canvas').first().evaluate((c:HTMLCanvasElement)=>{
      const data=c.getContext('2d')!.getImageData(0,0,c.width,c.height).data
      let purple=0,green=0
      for(let i=0;i<data.length;i+=4){
        if(data[i+3]<150)continue
        const r=data[i],g=data[i+1],b=data[i+2]
        if(b>r+25 && r>g+25)purple++
        if(g>r+35 && g>b+12)green++
      }
      return {purple,green}
    })
    assert.ok(pigments.purple>300 && pigments.green>300,JSON.stringify(pigments))
    await picture(page,'fallback-arrows')
    await tap(page,'右转一格')
    await visible(page,'再往同一边转一格')
    console.log('Canvas 2D fallback, small viewports, seam counting, grip colours and turning passed')
  } finally {await browser.close();s.close()}
}

await testBrokenInstall()
for(const engine of [webkit,chromium]) await run(engine)
