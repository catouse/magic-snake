import { strict as assert } from 'node:assert'
import { chromium, webkit } from 'playwright'
import { fixture } from './fixture.ts'

// A 30 s orbit in a real activity. Count the overlay repaints as well
// as frame intervals, so a fast but frozen canvas cannot pass the check.
const paired=process.argv.includes('--pair')
const screen=process.argv.includes('--screen')
assert.ok(!(paired && screen),'choose one activity per run')
for (const finding of screen?[true,false]:[false]) for (const profile of ['webkit','chromium','headless-shell']) {
  const scene=finding?'finding':screen?'screen':paired?'pair':'lesson'
  const screenText=finding?'从上次那道缝往绿头数 6 道':'转两格，就是半圈'
  const engine=profile==='webkit'?webkit:chromium
  const s=await fixture()
  const browser=await engine.launch({headless:true,channel:profile==='chromium'?'chromium':undefined})
  try {
    const context=await browser.newContext({
      isMobile:true,hasTouch:true,viewport:{width:1133,height:744},deviceScaleFactor:2,locale:'zh-CN'
    })
    const page=await context.newPage()
    page.setDefaultTimeout(12000)
    const tap=(name:string)=>page.getByRole('button',{name,exact:true}).tap()
    await page.goto(s.url)
    await tap('本机与备份')
    await page.getByText('已准备好离线使用',{exact:true}).waitFor()
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller)
    s.close()
    const launches:number[]=[]
    for (let i=0;i<3;i++) {
      await page.reload()
      await page.getByText('换个造型',{exact:true}).waitFor()
      launches.push(await page.evaluate(()=>Math.round(performance.now())))
    }
    if(screen){
      // Fish step 2, first with the counting cue and then with the grip
      // and turn buttons. Neither drag may select a seam or fold the toy.
      await tap('屏幕上拼')
      await tap('展开选缝')
      await tap('第 5 道缝')
      await tap('右转一格')
      await page.getByText('再往同一边转一格',{exact:true}).waitFor()
      await tap('右转一格')
      if(!finding){
        await tap('展开选缝')
        await tap('第 11 道缝')
      }
      await page.getByText(screenText,{exact:true}).waitFor()
    }else{
      await tap('全部造型')
      await tap(paired?'挖掘机，双尺':'恐龙')
      await tap('实物跟拼')
      await tap('查看全部步骤')
      await tap(paired?'两把合起来':'第 16 步')
      if (!paired) await tap('看怎么折')
      await page.locator('.start-stage.orienting').waitFor({state:'detached'})
      await page.waitForTimeout(paired?3600:3000)
    }
    const canvas=page.locator('.stage canvas[role=img]')
    const box=(await canvas.boundingBox())!
    const x=box.x+box.width/2, y=box.y+box.height/2
    await canvas.evaluate(el=>{
      el.addEventListener('pointerdown',e=>{
        (el as HTMLElement).dataset.pointer=String((e as PointerEvent).pointerId)
      },{once:true})
    })
    await page.mouse.move(x,y)
    await page.mouse.down()
    const stats=await canvas.evaluate(async(el:HTMLCanvasElement,{x,y})=>{
      const pointerId=Number(el.dataset.pointer)
      if (!pointerId) throw new Error('Pointer down not received')
      const model=el.previousElementSibling as HTMLCanvasElement
      const gl=model.getContext('webgl2')
      const info=gl?.getExtension('WEBGL_debug_renderer_info')
      const renderer=gl && info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null
      const ctx=el.getContext('2d')!
      let count=0
      const original=ctx.clearRect.bind(ctx)
      ctx.clearRect=(...args)=>{count++;original(...args)}
      const intervals:number[]=[]
      await new Promise<void>(finish=>{
        let start=0,last=0
        function orbit(t:number) {
          if (!start) start=t
          if (last) intervals.push(t-last)
          last=t
          const phase=(t-start)/840
          el.dispatchEvent(new PointerEvent('pointermove',{
            clientX:x+160*Math.sin(phase),clientY:y+85*Math.cos(phase),
            pointerId,buttons:1,pointerType:'mouse',bubbles:true
          }))
          if (t-start<30000) requestAnimationFrame(orbit)
          else requestAnimationFrame(()=>finish()) // flush the last queued gesture
        }
        requestAnimationFrame(orbit)
      })
      ctx.clearRect=original
      intervals.sort((a,b)=>a-b)
      const at=(fraction:number)=>Number(intervals[Math.floor(fraction*intervals.length)].toFixed(2))
      return {
        backend:gl?'WebGL2':'Canvas2D',renderer,model:model.width,overlay:el.width,
        frames:intervals.length,draws:count,
        p50:at(.5),p95:at(.95),p99:at(.99),
        within34:Number((100*intervals.filter(t=>t<=34).length/intervals.length).toFixed(2))
      }
    },{x,y})
    await page.mouse.up()
    // Release may restore the inspection frame. Count idle paints only
    // after the pointer has actually gone up.
    const rest=await canvas.evaluate(async(el:HTMLCanvasElement)=>{
      const ctx=el.getContext('2d')!, clear=ctx.clearRect.bind(ctx)
      let idle=0
      ctx.clearRect=(...args)=>{idle++;clear(...args)}
      await new Promise(resolve=>setTimeout(resolve,1000))
      ctx.clearRect=clear
      return {idle,restWidth:(el.previousElementSibling as HTMLCanvasElement).width}
    })
    console.log(JSON.stringify({scene,profile,browser:browser.version(),bytes:s.size,firstLoad:s.state.bytes,requests:s.state.requests,launches,...stats,...rest}))
    assert.equal(stats.draws,stats.frames+1,'paint exactly once per gesture frame, including the first')
    assert.equal(rest.idle,0,'stationary model must stop drawing')
    await page.getByText(screen?'第 2 / 5 步':paired?'第 40 / 40 步':'第 16 / 25 步',{exact:true}).waitFor()
    if(screen)await page.getByText(screenText,{exact:true}).waitFor()
    if (process.env.SCREENSHOTS) {
      await tap('回正')
      await page.screenshot({path:process.env.SCREENSHOTS+'/'+profile+(screen||paired?'-'+scene:'')+'-orbit.png',scale:'css'})
    }
  } finally {await browser.close();s.close()}
}
