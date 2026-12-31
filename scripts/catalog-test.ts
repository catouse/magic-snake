import { strict as assert } from 'node:assert'
import { chromium } from 'playwright'
import { catalog, playable, stepCount } from '../src/data/catalog.ts'
import { turnView } from '../src/model/guide.ts'
import { lessonSteps } from '../src/model/lesson.ts'
import { geometry } from '../src/model/snake.ts'
import { orientation, START_VIEW } from '../src/model/view.ts'
import { fixture } from './fixture.ts'

// Walk the entire build from the installed worker, not the dev server.
// The short tests use real animation timing. This longer check advances
// Playwright's clock across the hold, the motion and the settled frame.
const s=await fixture('/toys/snake/')
const browser=await chromium.launch({headless:true,channel:'chromium'})
try {
  const context=await browser.newContext({
    viewport:{width:744,height:1133},locale:'zh-CN',isMobile:true,hasTouch:true,deviceScaleFactor:1
  })
  context.setDefaultTimeout(10000)
  const errors:string[]=[]
  context.on('page',page=>page.on('pageerror',e=>errors.push(e.message)))
  const first=await context.newPage()
  await first.goto(s.url)
  await first.getByRole('button',{name:'本机与备份'}).tap()
  await first.getByText('已准备好离线使用',{exact:true}).waitFor()
  assert.equal(await first.evaluate(async()=>(await navigator.serviceWorker.ready).scope),s.url)
  await first.close()
  s.close()
  const page=await context.newPage()
  const tap=async(name:string)=>page.getByRole('button',{name,exact:true}).dispatchEvent('click')
  await page.goto(s.url+'?from=home')
  await page.getByText('换个造型',{exact:true}).waitFor()
  await page.clock.install({time:new Date('2026-05-01T12:00:00Z')})
  await page.clock.pauseAt(new Date('2026-05-01T12:00:10Z'))
  let steps=0, originals=0, inferred=0, variants=0, rotations=0
  const done=new Set<string>()
  await tap('全部造型')
  const archive=page.locator('.archive > *')
  for (const original of catalog.filter(m=>m.card)) {
    if (!await archive.count()) await tap('按卡号找')
    const slot=archive.nth(original.card!-1)
    const member=original.id.slice(-1)
    const entry=member==='a'||member==='b' ? slot.locator('button').nth(member==='a'?0:1) : slot
    await entry.dispatchEvent('click')
    assert.equal(await page.locator('dialog h2').innerText(),original.name)
    if (original.inferred) {
      assert.equal(await slot.locator('.number').innerText(),'35 · 推算版')
      const image=entry.locator('img')
      assert.equal(await image.getAttribute('src'),'./shapes/'+original.id+'.webp')
      await image.evaluate((img:HTMLImageElement)=>{img.loading='eager';return img.decode()})
      assert.equal(await page.locator('dialog').getByText('推算版',{exact:true}).count(),1)
      assert.equal(await page.getByRole('button',{name:'看原卡'}).count(),0)
      await tap('关闭')
      inferred++
      continue
    }
    let target=original
    await tap('看原卡')
    originals++
    if (original.pair) {
      target=playable.find(m=>m.variantOf===original.id)!
      assert.ok(target,original.name)
      const dialog=page.locator('dialog')
      assert.equal(await dialog.locator('img.reference').getAttribute('src'),'./cards/'+original.id.slice(5)+'.webp')
      await dialog.locator('img.reference').evaluate((image:HTMLImageElement)=>image.decode())
      const clue=dialog.locator('.clue img:not(.reference)')
      assert.equal(await clue.getAttribute('src'),'./clues/'+original.id.slice(5)+'.webp')
      await clue.evaluate((image:HTMLImageElement)=>image.decode())
      assert.equal(await dialog.locator('.variant-note').innerText(),original.note)
      assert.equal(await dialog.getByRole('button',{name:'实物跟拼'}).count(),1)
      await tap('36 段改编版「'+target.name+'」')
      await tap('对照 '+original.card+' 号原卡')
      variants++
    }
    const photo=page.locator('dialog img.reference')
    assert.equal(await photo.getAttribute('src'),'./cards/'+original.id.slice(5)+'.webp')
    await photo.evaluate((image:HTMLImageElement)=>image.decode())
    await tap('看立体图')
    assert.equal(await page.locator('dialog h2').innerText(),target.name)
    await tap('关闭')
  }
  assert.equal(originals,44)
  assert.equal(inferred,2)
  assert.equal(variants,6)
  assert.equal(await archive.count(),42)
  await tap('返回图鉴')
  for (const m of playable) {
    if (done.size%5===0) await page.setViewportSize(done.size%10 ? {width:1133,height:744} : {width:744,height:1133})
    await tap(m.name+(m.pair?'，双尺':''))
    await tap('实物跟拼')
    await tap('摆好啦')
    const count=stepCount(m)
    const sequence=lessonSteps(m)
    let view=START_VIEW
    for (let i=1;i<=count;i++) {
      const move=sequence[i].move
      const swap=!!m.pair && i===m.moves.length+1, join=!!m.pair && i===count
      const next=move ? turnView(geometry(sequence[i-1].pose),move) : START_VIEW
      const changed=!!move && orientation(view).angleTo(orientation(next))>.01
      assert.equal(await page.getByText('先转整把魔尺',{exact:true}).isVisible(),changed,m.name+' '+i)
      let seam:number[]|undefined
      if (changed) {
        rotations++
        await page.clock.fastForward(3200)
        const resume=page.locator('.playbar .primary')
        assert.equal(await resume.textContent(),'看怎么折',m.name+' '+i)
        // At the stop the overlay contains only the highlighted seam. It
        // must still be at this spot after folding, not necessarily centred.
        seam=await page.locator('.stage canvas[role=img]').evaluate((c:HTMLCanvasElement)=>{
          const data=c.getContext('2d')!.getImageData(0,0,c.width,c.height).data
          let left=c.width,top=c.height,right=0,bottom=0
          for(let i=3;i<data.length;i+=4) if(data[i]) {
            const x=(i>>2)%c.width, y=Math.floor((i>>2)/c.width)
            left=Math.min(left,x);right=Math.max(right,x)
            top=Math.min(top,y);bottom=Math.max(bottom,y)
          }
          if(left>right) throw Error('no alignment marker')
          return [(left+right)/2,(top+bottom)/2]
        })
        await resume.dispatchEvent('click')
      }
      if (swap || join) {
        assert.ok(await page.locator('.start-stage.approaching').count(),m.name+' '+i+' move both rulers')
        await page.clock.fastForward(2400)
        assert.equal(await page.locator('.start-stage.orienting').count(),0)
      }
      view=next
      await page.clock.fastForward(460)
      await page.clock.fastForward(m.pair && i===count ? 3000 : 2260)
      const result=await page.evaluate(seam=>{
        const label=document.querySelector('.step-button')?.textContent
        const c=document.querySelector<HTMLCanvasElement>('.stage canvas[role=img]')!
        const ctx=c.getContext('2d')!
        const [x,y]=seam??[c.width/2,c.height/2]
        const middle=ctx.getImageData(x-5,y-5,10,10)
        const action=document.querySelector<HTMLButtonElement>('.playbar .primary')!
        const rect=action.getBoundingClientRect()
        const visible=rect.right<=innerWidth+1 && rect.bottom<=innerHeight+1 && rect.height>=40
        const pieces=document.querySelectorAll('.locator path').length
        const settled=!document.querySelector('.orienting') && !document.querySelector('.playbar')!.textContent?.includes('暂停')
        return {label,visible,settled,marked:middle.data.some(x=>x>0),pieces:pieces?pieces-3:0,text:action.textContent}
      },seam)
      const pieces=join||swap ? 0 : i>m.moves.length ? 24 : 36
      const text=i===count?'我拼好啦':swap?'摆好啦':!m.pair?'下一步':i===m.moves.length?'换短尺':i===count-1?'合起来':'下一步'
      assert.deepEqual(result,{label:'第 '+i+' / '+count+' 步',visible:true,settled:true,marked:!!pieces,pieces,text},m.name+' '+i)
      steps++
      if (i<count) await page.locator('.playbar .primary').dispatchEvent('click')
    }
    await tap('我拼好啦')
    await tap('回到图鉴')
    assert.ok(!done.has(m.id))
    done.add(m.id)
    if (done.size%10===0) console.log(done.size,'tutorials,',steps,'steps')
  }
  console.log('Completed',done.size,'lessons,',rotations,'camera moves and',steps,'steps. Reopening the saved library.')
  await page.clock.resume()
  await page.reload()
  await page.getByText('换个造型',{exact:true}).waitFor()
  await tap('闯关')
  const single=playable.filter(m=>!m.pair).length
  assert.equal(await page.locator('.score').textContent(),'已拼好 '+single+' / '+single)
  assert.equal(await page.locator('.awards .lit').count(),4)
  assert.equal(await page.getByRole('button',{name:'继续闯关'}).count(),0)
  await page.locator('.awards button').last().dispatchEvent('click')
  assert.equal(await page.locator('.section-head .meta').textContent(),'6 / 6')
  assert.deepEqual(errors,[])
  console.log('Offline subpath,',originals,'originals,',inferred,'inferred,',variants,'adaptations,',done.size,'lessons,',steps,'steps and all badges passed')
} finally {
  s.close()
  await browser.close()
}
