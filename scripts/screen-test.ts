import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium, webkit } from 'playwright'
import type { Page } from 'playwright'
import { playable, stepCount } from '../src/data/catalog.ts'
import { turnView } from '../src/model/guide.ts'
import { replay } from '../src/model/collision.ts'
import { targetShape } from '../src/model/match.ts'
import { endPose } from '../src/model/play.ts'
import { COUNT, geometry, locate, SHORT_COUNT, vertices } from '../src/model/snake.ts'
import type { Move, Turn } from '../src/model/snake.ts'
import { basis, bestView, cameraDistance, displayView, framing, PLAY_VIEW, rulerView } from '../src/model/view.ts'
import type { View } from '../src/model/view.ts'
import { projection } from '../src/view/draw.ts'
import { backup, emptyLibrary, restore } from '../src/storage.ts'
import type { Library, Session } from '../src/storage.ts'
import { fixture } from './fixture.ts'

const landscape={width:1133,height:744}, portrait={width:744,height:1133}
const phone={width:375,height:812}, small={width:320,height:568}
const narrow={width:568,height:320}, desktop={width:1440,height:900}
const byId=(id:string)=>playable.find(m=>m.id===id)!
const button=(p:Page,name:string)=>p.getByRole('button',{name,exact:true})
const tap=(p:Page,name:string)=>button(p,name).tap()
const seen=(p:Page,text:string)=>p.getByText(text,{exact:true}).waitFor()
const ready=(p:Page)=>p.locator('.screen-bar button:last-child:enabled').waitFor()
const arrows=['左转一格','右转一格'] as const
const shots=process.env.SCREENSHOTS
async function picture(p:Page,name:string) {
  if(!shots)return
  await p.evaluate(async()=>Promise.all(Array.from(document.images,i=>i.decode())))
  await p.screenshot({path:shots+'/'+p.context().browser()!.browserType().name()+'-'+name+'.png',scale:'css',animations:'disabled'})
}
function direction(moves:Move[],[j,d]:Move,guided=false,size=COUNT,initial:View=PLAY_VIEW){
  const parts=geometry(endPose(moves,size))
  const view=guided?turnView(parts,[j,d]):initial
  return arrows[(parts[j].enter.dot(basis(view).normal)<-1e-6)===(d>0)?1:0]
}
function clicks(moves:Move[]):Move[]{
  return moves.flatMap(([j,d])=>Array<Move>(Math.abs(d)).fill([j,Math.sign(d) as Turn]))
}
function flipped(moves:Move[],size=COUNT):Move[]{
  return clicks(moves.map(([j,d])=>[size-j,d]))
}
async function fit(p:Page) {
  await p.evaluate(()=>new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
  const failures=await p.evaluate(()=>{
    const failed:string[]=[]
    if(document.documentElement.scrollWidth>innerWidth+1)failed.push('page width')
    for(const key of document.querySelectorAll<HTMLElement>('.screen-play button:not(.rail button), .home-actions button, .lesson-head button')){
      const bounds=key.getBoundingClientRect()
      if(bounds.x<-1 || bounds.y<-1 || bounds.right>innerWidth+1 || bounds.bottom>innerHeight+1 ||
        bounds.height<43 || bounds.width<43)failed.push(key.outerHTML.slice(0,84))
      if(!key.closest('dialog') && !document.querySelector('dialog') && !key.contains(document.elementFromPoint(
        bounds.x+bounds.width/2,bounds.y+bounds.height/2)))failed.push('covered '+key.outerHTML.slice(0,84))
    }
    return failed
  })
  assert.deepEqual(failures,[],JSON.stringify(p.viewportSize()))
}
async function choose(page:Page,j:number){
  if(!await page.locator('.rail').count()) await tap(page,await button(page,'换接缝').count()?'换接缝':'展开选缝')
  await tap(page,'第 '+j+' 道缝')
}
// Sample only the overlay, where the green number disk is distinct from
// the white dots, dark starting point and the toy on the other canvas.
function numbered(c:HTMLCanvasElement){
  const {data}=c.getContext('2d')!.getImageData(0,0,c.width,c.height)
  for(let y=0;y<c.height;y+=4)for(let x=0;x<c.width;x+=4){
    const k=(y*c.width+x)*4
    if(data[k]===8 && data[k+1]===108 && data[k+2]===86 && data[k+3]===255)return true
  }
  return false
}
const hasNumber=(page:Page)=>page.locator('.board .stage:not([data-refocusing]) canvas[role=img]').evaluate(numbered)

async function physicalAndDigital(page:Page){
  const home=page.locator('.home-actions')
  await picture(page,'toy-home')
  await tap(page,'爱心')
  await button(page,'查看爱心立体图').waitFor()
  await tap(page,'鱼')
  for(const size of [desktop,portrait,small,phone,landscape]){
    await page.setViewportSize(size)
    await fit(page)
    if(size!==landscape)await picture(page,'home-'+size.width)
  }
  await tap(page,'屏幕上拼')
  await seen(page,'从深蓝头数第 5 道缝')
  // The initial preview shares the overlay with the dots until the 3D
  // renderer has painted its own canvas. Only measure the marks after that.
  await page.waitForFunction(()=>document.querySelector<HTMLCanvasElement>('.board canvas')!.width>400)
  await fit(page)
  await picture(page,'search')
  // Read the actual projected marks. Tap the fourth seam in 3D before
  // counting together. The screen never marks a particular answer.
  const overlay=page.locator('.board canvas[role=img]')
  assert.equal(await hasNumber(page),false)
  const dots=await overlay.evaluate((c:HTMLCanvasElement)=>{
    const ctx=c.getContext('2d')!, data=ctx.getImageData(0,0,c.width,c.height).data
    const result:{x:number,y:number}[]=[]
    let first=-1,top=c.height,bottom=0
    for(let x=0;x<c.width;x++){
      let use=false
      for(let y=0;y<c.height;y++) if(data[(x+y*c.width)*4+3]>100){
        use=true
        top=Math.min(top,y);bottom=Math.max(bottom,y)
      }
      if(use && first===-1)first=x
      if(!use && first>=0){
        result.push({x:(x+first)/2*c.clientWidth/c.width,y:(top+bottom)/2*c.clientHeight/c.height})
        first=-1;top=c.height;bottom=0
      }
    }
    return result
  })
  assert.ok(dots.length>=7,JSON.stringify(dots))
  await overlay.tap({position:dots[4]})
  await seen(page,'再往绿头数 1 道缝')
  await tap(page,'帮我数')
  await tap(page,'暂停')
  while(await button(page,'数下一道').isEnabled())await tap(page,'数下一道')
  await tap(page,'选这道缝')
  await seen(page,'转两格，就是半圈')
  const key=button(page,arrows[1])
  await key.waitFor()
  await fit(page)
  // The tapped button scales while pressed. Its parent tracks the seam.
  const controls=page.locator('.board .turn-arcs')
  const before=await controls.boundingBox()
  await tap(page,arrows[1])
  await seen(page,'再往同一边转一格')
  assert.ok(await key.isVisible())
  assert.deepEqual(await controls.boundingBox(),before,'keep the arrows at the seam between clicks')
  await page.setViewportSize(portrait)
  await fit(page)
  await picture(page,'half')
  await page.emulateMedia({colorScheme:'dark'})
  await page.waitForFunction(()=>getComputedStyle(document.documentElement).colorScheme==='dark')
  await seen(page,'再往同一边转一格')
  await fit(page)
  await picture(page,'dark-half')
  await tap(page,'返回')
  await tap(page,'实物跟拼')
  await tap(page,'查看全部步骤')
  await tap(page,'第 3 步')
  await tap(page,'返回')
  await page.reload()
  await seen(page,'第 3 / 5 步')
  await seen(page,'第 1 / 5 步')
  await picture(page,'both')
  await home.locator('.primary').tap()
  await seen(page,'再往同一边转一格')
  await page.emulateMedia({colorScheme:'light'})
  await page.waitForFunction(()=>getComputedStyle(document.documentElement).colorScheme==='light')
  await page.setViewportSize(landscape)
  await tap(page,arrows[0])
  await seen(page,'沿刚才的方向再转一格')
  await Promise.all([page.locator('.board .stage[data-refocusing]').waitFor(),tap(page,arrows[1])])
  await seen(page,'从上次那道缝往绿头数 6 道')
  assert.equal(await hasNumber(page),true)
  await picture(page,'find-bend')
  for(const scheme of ['dark','light'] as const){
    await page.emulateMedia({colorScheme:scheme})
    for(const size of [small,narrow,portrait,landscape]){
      await page.setViewportSize(size)
      await fit(page)
      assert.equal(await hasNumber(page),true)
      if(size===small || size===narrow){
        const canvas=(await overlay.boundingBox())!,tools=(await page.locator('.view-tools').boundingBox())!
        assert.ok(tools.y+tools.height<=canvas.y || canvas.y+canvas.height<=tools.y,'keep camera controls clear of counting dots')
      }
      await picture(page,'find-'+scheme+'-'+size.width)
    }
  }
  const board=(await overlay.boundingBox())!
  const cx=board.x+board.width/2,cy=board.y+board.height/2
  await page.mouse.move(cx,cy)
  await page.mouse.down()
  await page.mouse.move(cx+150,cy,{steps:8})
  await page.mouse.up()
  assert.equal(await hasNumber(page),false,'do not point to a hidden seam')
  await tap(page,'回正')
  assert.equal(await hasNumber(page),true)
  await choose(page,12)
  await seen(page,'再往深蓝头数 1 道缝')
  assert.equal(await hasNumber(page),false)
  await choose(page,9)
  await seen(page,'再往绿头数 2 道缝')
  await choose(page,11)
  assert.equal(await hasNumber(page),false)
  await picture(page,'bend')
  for(const size of [small,narrow,portrait,landscape]){
    await page.setViewportSize(size)
    await fit(page)
    if(size!==landscape)await picture(page,'bend-'+size.width)
  }
  await tap(page,'看示范')
  await page.locator('dialog h2').filter({hasText:'第 2 / 5 步'}).waitFor()
  await tap(page,'上一步')
  await page.locator('dialog h2').filter({hasText:'第 1 / 5 步'}).waitFor()
  assert.ok(await page.locator('dialog .stage canvas[role=img]').evaluate((c:HTMLCanvasElement)=>
    !c.getContext('2d')!.getImageData(0,0,c.width,c.height).data.some(v=>v>0)),'hide the demo arrows while going back')
  await tap(page,'下一步')
  await tap(page,'重播')
  await tap(page,'继续拼')
  await seen(page,'转两格，就是半圈')
  await Promise.all([page.locator('.board .stage[data-refocusing]').waitFor(),tap(page,'撤销')])
  await seen(page,'第 1 / 5 步')
  await seen(page,'再往同一边转一格')
  await tap(page,arrows[1])
  await seen(page,'从上次那道缝往绿头数 6 道')
  assert.equal(await hasNumber(page),true)
  await choose(page,11)
  await key.waitFor()
  const rect=(await key.boundingBox())!
  const x=rect.x+rect.width/2, y=rect.y+rect.height/2
  // Starting off the arrow must orbit only, even when crossing the control.
  await page.mouse.move(x+100,y)
  await page.mouse.down()
  await page.mouse.move(x-18,y,{steps:6})
  await page.mouse.up()
  await seen(page,'转两格，就是半圈')
  await tap(page,'回正')
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x+31,y-13,{steps:6})
  await page.mouse.up()
  await seen(page,'再往同一边转一格')
  assert.equal(await hasNumber(page),false)
  await tap(page,'撤销')
  await seen(page,'从上次那道缝往绿头数 6 道')
  assert.equal(await hasNumber(page),true)
  await choose(page,11)
  await key.dblclick()
  await seen(page,'第 3 / 5 步')
  const moves=byId('card-1').moves
  for(let i=2;i<moves.length;i++){
    if(i===3){
      await seen(page,'从上次那道缝往深蓝头数 6 道')
      assert.equal(await hasNumber(page),true)
      await picture(page,'find-backwards')
      await page.setViewportSize(narrow)
      await fit(page)
      assert.equal(await hasNumber(page),true)
      await picture(page,'find-backwards-narrow')
      await page.setViewportSize(landscape)
      await choose(page,24)
      await seen(page,'再往绿头数 1 道缝')
      assert.equal(await hasNumber(page),false)
    }
    await choose(page,moves[i][0])
    const name=direction(moves.slice(0,i),moves[i],true)
    await tap(page,name)
    await seen(page,'再往同一边转一格')
    await tap(page,name)
    if(i<4)await seen(page,'第 '+(i+2)+' / 5 步')
  }
  await seen(page,'鱼拼好啦！')
  await button(page,'改一改').waitFor()
  await picture(page,'fish-done')
  await tap(page,'回首页')
  await seen(page,'第 3 / 5 步')
  await home.locator('.secondary').tap()
  await tap(page,'查看全部步骤')
  await tap(page,'第 5 步')
  await tap(page,'我拼好啦')
  assert.equal(await button(page,'改一改').count(),0)
  await tap(page,'回到图鉴')
  await tap(page,'闯关')
  await seen(page,'已拼好 1 / 74')
  console.log('Direct 3D pick, guidance, tap, swipe, rapid pair, reorientation, separate bookmarks and shared completion passed')
}

async function freePlay(page:Page){
  await tap(page,'开始闯关')
  await seen(page,'屏幕闯关')
  assert.equal(await hasNumber(page),false)
  await picture(page,'challenge')
  await tap(page,'观察目标')
  await tap(page,'继续拼')
  await tap(page,'看提示')
  await tap(page,'收起提示')
  await tap(page,'看提示')
  await tap(page,'看示范')
  await tap(page,'下一步')
  await tap(page,'继续拼')
  const turns:Move[]=[]
  for(const [j,d] of [[18,1],[19,1],[19,1]] as Move[]){
    if(j!==turns.at(-1)?.[0])await choose(page,j)
    await tap(page,direction(turns,[j,d]))
    await ready(page)
    turns.push([j,d])
  }
  await choose(page,20)
  for(const arrow of arrows){
    await tap(page,arrow)
    await seen(page,'这里两边都挡住了，换一道缝或撤销')
  }
  await picture(page,'contact')
  await tap(page,'撤销')
  await ready(page)
  await choose(page,20)
  await tap(page,arrows[0])
  await ready(page)
  assert.equal(await page.locator('.try-again').count(),0)
  await tap(page,'重来')
  await tap(page,'继续拼')
  await tap(page,'重来')
  await tap(page,'重新开始')
  turns.length=0
  for(const move of [[2,1],[3,-1],[4,1]] as Move[]){
    await choose(page,move[0])
    await tap(page,direction(turns,move))
    await ready(page)
    turns.push(move)
  }
  await choose(page,1)
  await tap(page,direction(turns,[1,-1]))
  await seen(page,'这两段会碰到，换个方向试试')
  await tap(page,direction(turns,[1,1]))
  await ready(page)
  assert.equal(await page.locator('.try-again').count(),0)
  await tap(page,'重来')
  await tap(page,'重新开始')
  // Fold the other end of the square first. Hints and inspecting the 3D
  // target must leave the custom pose undisturbed.
  turns.length=0
  for(const [j,d] of flipped(byId('square').moves)){
    if(j!==turns.at(-1)?.[0] || !await button(page,'换接缝').count())await choose(page,j)
    await tap(page,direction(turns,[j,d]))
    turns.push([j,d])
    if(turns.length<6)await ready(page)
    if(turns.length===1){
      await tap(page,'看提示')
      await tap(page,'看示范')
      await tap(page,'继续拼')
      await tap(page,'返回')
      await page.reload()
      await seen(page,'继续闯关')
      await page.locator('.home-actions .primary').tap()
      assert.equal(await button(page,'撤销').isEnabled(),true)
    }
  }
  await seen(page,'正方形拼好啦！')
  await tap(page,'回首页')
  await tap(page,'闯关')
  await seen(page,'已拼好 2 / 74')
  await page.locator('.awards button').last().tap()
  const next=await page.locator('.grid .tile-label b').first().textContent()
  await tap(page,'开始闯关')
  assert.equal(await page.locator('.lesson-head h1').textContent(),next,'continue in the chosen group')
  await tap(page,'返回')
  console.log('Free order, blocked sweep, restart, reference, hints and challenge resume passed')
}
async function loadLibrary(page:Page,library:Library){
  await tap(page,'本机与备份')
  const buffer=Buffer.from(backup(library))
  await page.locator('input[type=file]').setInputFiles({name:'screen.json',mimeType:'application/json',buffer})
  await tap(page,'确认覆盖并恢复')
  await seen(page,'已恢复备份。')
  await tap(page,'关闭')
  await page.reload()
}
async function restoreProgress(page:Page,progress:Session[]){
  await loadLibrary(page,{...emptyLibrary(),progress})
  await page.locator('.home-actions .primary').tap()
}

async function checkBookmarks(page:Page){
  const badge=button(page,'鱼').locator('.started')
  await restoreProgress(page,[{id:'card-1',mode:'practice',turns:[[5,1],[5,1],[11,1]]}])
  await seen(page,'再往同一边转一格')
  await tap(page,'返回')
  await tap(page,'闯关')
  await seen(page,'开始闯关')
  assert.equal(await badge.count(),0)
  await tap(page,'鱼')
  await tap(page,'屏幕闯关')
  assert.ok(await button(page,'撤销').isDisabled())
  await tap(page,'返回')
  await seen(page,'开始闯关')
  assert.equal(await badge.count(),0)
  await tap(page,'鱼')
  await tap(page,'屏幕闯关')
  await choose(page,18)
  await tap(page,arrows[0])
  await ready(page)
  await tap(page,'返回')
  await seen(page,'继续闯关')
  await badge.waitFor()
  await tap(page,'图鉴')
  await badge.waitFor()
  await tap(page,'鱼')
  await tap(page,'实物跟拼')
  await tap(page,'查看全部步骤')
  await tap(page,'第 3 步')
  await tap(page,'返回')
  await page.reload()
  await seen(page,'第 3 / 5 步')
  await seen(page,'继续闯关')
  await page.locator('.home-actions .primary').tap()
  await seen(page,'屏幕闯关')
  assert.ok(await button(page,'撤销').isEnabled())
  await tap(page,'返回')
  await tap(page,'图鉴')
  await tap(page,'鱼')
  await page.locator('.play-choices .primary').tap()
  await seen(page,'第 2 / 5 步')
  await seen(page,'再往同一边转一格')
  await tap(page,'返回')
  await tap(page,'闯关')
  await tap(page,'继续闯关')
  await seen(page,'鱼')
  await tap(page,'撤销')
  await ready(page)
  assert.ok(await button(page,'撤销').isDisabled())
  await tap(page,'返回')
  await seen(page,'开始闯关')
  assert.equal(await badge.count(),0)
  console.log('Only playable progress is advertised, all three bookmarks survived offline restart')
}

async function advanced(page:Page){
  for(const [name,n,size] of [['阶梯',9,landscape],['短剑',23,portrait],['升降塔',16,small],['剑',4,narrow]] as const){
    const model=playable.find(m=>m.name===name)!
    const turns=clicks(model.moves.slice(0,n-1))
    await page.setViewportSize(size)
    await restoreProgress(page,[{id:model.id,mode:'practice',turns}])
    await seen(page,'第 '+n+' / '+stepCount(model)+' 步')
    await fit(page)
    assert.equal(await hasNumber(page),name!=='剑',name)
    await picture(page,'find-'+model.id)
    await tap(page,'返回')
  }
  await page.setViewportSize(landscape)
  const stairs=byId('card-4')
  const turns=clicks(stairs.moves.slice(0,-1))
  await restoreProgress(page,[{id:stairs.id,mode:'practice',turns}])
  await choose(page,25)
  await tap(page,direction(turns,[25,-2],true))
  await seen(page,'这两段会碰到，换个方向试试')
  await picture(page,'stairs')
  const marks=await page.locator('.board canvas[role=img]').evaluate((c:HTMLCanvasElement)=>{
    const {data}=c.getContext('2d')!.getImageData(0,0,c.width,c.height)
    let orange=0
    for(let k=0;k<data.length;k+=4)if(data[k]===179 && data[k+1]===70 && data[k+2]===19)orange++
    return orange
  })
  assert.ok(marks>300,'collision markers must be in the frame')
  await button(page,direction(turns,[25,2],true)).dblclick()
  await seen(page,'阶梯拼好啦！')
  await tap(page,'回首页')
  const sword=byId('card-2')
  const route=flipped(sword.moves)
  const last=route.pop()!
  await restoreProgress(page,[{id:sword.id,mode:'challenge',turns:route}])
  await tap(page,'看提示')
  await seen(page,'看看剑柄两边的护手一样长吗？')
  await choose(page,last[0])
  await tap(page,direction(route,last))
  await seen(page,'剑拼好啦！')
  await picture(page,'blue-tip')
  await tap(page,'回首页')
  const rocket=byId('card-37')
  const long=flipped(rocket.moves)
  await restoreProgress(page,[{id:rocket.id,mode:'challenge',turns:long}])
  const pairCanvas=page.locator('.screen-play .stage canvas').first()
  const changing=page.locator('.screen-play .stage[data-refocusing]')
  await pairCanvas.evaluate(c=>c.setAttribute('data-solved',''))
  await tap(page,'换 24 段短尺')
  await changing.waitFor()
  assert.ok(await pairCanvas.evaluate(c=>c.hasAttribute('data-solved')),'switch rulers on the same canvas')
  await seen(page,'24 段 · 箭身上半部')
  await tap(page,'返回')
  await seen(page,'继续闯关')
  await page.locator('.home-actions .primary').tap()
  await seen(page,'24 段 · 箭身上半部')
  assert.ok(await button(page,'撤销').isDisabled())
  await choose(page,23)
  await tap(page,arrows[1])
  await ready(page)
  await page.reload()
  await page.locator('.home-actions .primary').tap()
  await seen(page,'24 段 · 箭身上半部')
  assert.ok(await button(page,'撤销').isEnabled())
  await tap(page,'返回')
  const short=flipped(rocket.pair!.moves,SHORT_COUNT)
  const finish=short.pop()!
  await restoreProgress(page,[{id:rocket.id,mode:'challenge',turns:long,short}])
  await page.setViewportSize(small)
  await fit(page)
  await choose(page,finish[0])
  await fit(page)
  await picture(page,'small-pair')
  await page.setViewportSize(narrow)
  await fit(page)
  await picture(page,'narrow-pair')
  await page.setViewportSize(landscape)
  await pairCanvas.evaluate(c=>c.setAttribute('data-short-ruler',''))
  await tap(page,direction(short,finish,false,SHORT_COUNT))
  await seen(page,'把两部分合起来')
  await changing.waitFor()
  assert.ok(await pairCanvas.evaluate(c=>c.hasAttribute('data-short-ruler')),'keep the finished short ruler in view')
  await changing.waitFor({state:'detached'})
  await tap(page,'撤销')
  await changing.waitFor()
  await ready(page)
  await tap(page,direction(short,finish,false,SHORT_COUNT))
  await seen(page,'把两部分合起来')
  await page.reload()
  await page.locator('.home-actions .primary').tap()
  await seen(page,'把两部分合起来')
  await picture(page,'pair-ready')
  await tap(page,'合起来')
  await seen(page,'火箭拼好啦！')
  assert.equal(await button(page,'改一改').count(),0)
  await picture(page,'blue-rocket')
  await tap(page,'回首页')
  console.log('Second-click collision, alternate sword, short ruler, saved assembly and blue rocket passed')
}

async function exported(page:Page){
  await tap(page,'本机与备份')
  const [download]=await Promise.all([page.waitForEvent('download'),tap(page,'导出备份')])
  const result=restore(await readFile(await download.path(),'utf8'))
  await tap(page,'关闭')
  return result
}

async function checkRemixes(page:Page){
  const rail=page.locator('.editor .locator')
  const selected=async(j:number)=>assert.equal(await rail.getAttribute('aria-label'),'从深蓝端数第 '+j+' 道缝')
  const chooseJoint=async(j:number)=>{
    const box=(await rail.boundingBox())!
    await rail.tap({position:{x:box.width*(j+1)/38,y:box.height/2}})
    await selected(j)
  }
  const action=async(name:string)=>{
    await tap(page,name)
    await page.locator('.editor .turn-arcs button:enabled').first().waitFor()
  }
  const save=async(name:string)=>{
    await tap(page,'另存为新作品')
    await page.getByRole('textbox',{name:'作品名'}).fill(name)
    await tap(page,'保存')
    await page.getByRole('dialog',{name,exact:true}).waitFor()
    await button(page,'实物跟拼').waitFor()
  }
  const layout=async(label:string)=>{
    for(const scheme of ['dark','light'] as const){
      await page.emulateMedia({colorScheme:scheme})
      for(const size of [small,narrow,portrait,landscape]){
        await page.setViewportSize(size)
        const keys=page.locator('.success .pair button, .editor button, .preview .remix, .preview .play-choices button')
        await page.evaluate(()=>new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
        const clipped=await keys.evaluateAll(items=>items.filter(key=>{
          const r=key.getBoundingClientRect()
          return r.x< -1 || r.y< -1 || r.right>innerWidth+1 || r.bottom>innerHeight+1 || r.width<44 || r.height<44 ||
            key.scrollWidth>key.clientWidth+1 || !key.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
        }).map(key=>[key.textContent || key.getAttribute('aria-label'),key.clientWidth,key.clientHeight]))
        await picture(page,label+'-'+scheme+'-'+size.width)
        assert.deepEqual(clipped,[],label+' '+scheme+' '+size.width)
        if(label==='remix-fish')assert.ok(await page.locator('.editor h1').evaluate(h=>h.scrollWidth<=h.clientWidth+1))
      }
    }
  }
  // Restore at the last landing, as if the app closed during that animation.
  const fish=byId('card-1'),id=fish.id
  const other:Session[]=[{id,mode:'challenge',turns:[[18,1]]},{id,mode:'learn',step:3}]
  await restoreProgress(page,[{id,mode:'practice',turns:clicks(fish.moves)},...other])
  await seen(page,'鱼拼好啦！')
  await layout('remix-win')
  await tap(page,'改一改')
  await selected(18)
  await layout('remix-fish')
  assert.ok(await button(page,'撤销').isDisabled() && await button(page,'另存为新作品').isDisabled())
  await chooseJoint(6)
  for(const name of arrows){
    await action(name)
    await seen(page,'这里两边都挡住了，换一道缝试试')
  }
  const pose=endPose(fish.moves),pieces=targetShape(pose)(pose)!
  const view=rulerView(pieces[0],displayView(pieces,fish.view))
  const fishTurn=(joint:number)=>direction(fish.moves,[joint,1],false,COUNT,view)
  await chooseJoint(1)
  await action(fishTurn(1))
  await chooseJoint(6)
  await action(arrows[0])
  await seen(page,'这里两边都挡住了，换一道缝或撤销')
  await action('撤销')
  await chooseJoint(6)
  await action(arrows[0])
  await seen(page,'这里两边都挡住了，换一道缝试试')
  await action('重做')
  await action('撤销')
  await chooseJoint(2)
  await action(fishTurn(2))
  assert.ok(await button(page,'重做').isDisabled())
  await tap(page,'重来')
  await tap(page,'重新开始')
  await selected(18)
  assert.ok(await button(page,'撤销').isDisabled() && await button(page,'重做').isDisabled())
  await tap(page,'返回')
  await seen(page,'鱼拼好啦！')
  await tap(page,'改一改')
  await chooseJoint(3)
  await action(fishTurn(3))
  await action(fishTurn(3))
  await save('小飞鱼')
  await layout('remix-preview')
  await tap(page,'改一改')
  await selected(3)
  await action(arrows[0])
  await tap(page,'返回')
  await tap(page,'离开')
  await page.getByRole('dialog',{name:'小飞鱼'}).waitFor()
  await tap(page,'改一改')
  await selected(3)
  const original:Move[]=[...fish.moves,[3,1],[3,1]]
  await action(direction(original,[3,-1],false,COUNT,bestView(endPose(original))))
  await save('小飞鱼二号')
  await tap(page,'关闭')
  const saved=await exported(page)
  assert.deepEqual(saved.progress,other)
  assert.deepEqual(saved.completed,[id])
  assert.equal(saved.works.length,2)
  assert.deepEqual(saved.works[1].moves,original)
  assert.deepEqual(replay(saved.works[0].moves),endPose([...original,[3,-1]]))
  await loadLibrary(page,saved)
  await tap(page,'本机与备份')
  const bad=backup({...saved,works:[{...saved.works[0],view:[0,0,0,0,0,0]}]})
  await page.locator('input[type=file]').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from(bad)})
  await seen(page,'备份内容不完整或版本不支持，原来的记录已保留。')
  await tap(page,'关闭')
  assert.deepEqual(await exported(page),saved)
  await checkCopies(page,saved)
  console.log('Fish remix, blocked undo boundary, redo branch, new copies, offline restore and corrupt backup passed')
  for(const id of ['card-4','square','card-2','rocket']){
    const model=byId(id)
    const turns=id==='card-2'?flipped(model.moves):clicks(model.moves)
    const pose=endPose(turns),pieces=targetShape(endPose(model.moves))(pose)!
    const angle=rulerView(pieces[0],displayView(pieces,model.view))
    const [j,d]=turns.at(-1)!, undo:Move=[j,d===1?-1:1]
    const base={id:'work-base',name:'原作',moves:model.moves,view:bestView(endPose(model.moves))}
    await loadLibrary(page,{works:[base],progress:[{id,mode:'challenge',turns}],
      completed:id==='rocket'?playable.map(m=>m.id):[]})
    await page.locator('.home-actions .primary').tap()
    await seen(page,model.name+'拼好啦！')
    if(id==='rocket')assert.equal(await button(page,'再拼一个').count(),0)
    await tap(page,'改一改')
    await selected(j)
    const turn=(m:Move)=>direction(turns,m,false,COUNT,angle)
    if(id==='card-4'){
      await chooseJoint(9)
      for(const d of [1,-1] as const){
        await action(turn([9,d]))
        await seen(page,'这里两边都挡住了，换一道缝试试')
        await checkContact(page,turns,angle,d===1?[5,10]:[6,12])
        await picture(page,'remix-stairs-'+d)
      }
      await chooseJoint(j)
    }
    const frame=()=>page.locator('.editor .stage canvas[role=img]').evaluate((el:HTMLCanvasElement)=>el.toDataURL())
    const originalFrame=await frame()
    await action(turn(undo))
    assert.ok(await button(page,'撤销').isEnabled())
    if(id==='rocket'){
      await tap(page,'返回')
      await tap(page,'离开')
      await tap(page,'回首页')
      continue
    }
    if(id==='card-2'){
      await action('撤销')
      await selected(j)
      assert.ok(await frame()===originalFrame,'undo restores the original seam and grip')
      await picture(page,'remix-blue-tip')
      await action('重做')
      const before=await frame()
      const box=(await page.locator('.editor .stage').boundingBox())!
      await page.mouse.move(box.x+200,box.y+120)
      await page.mouse.down()
      await page.mouse.move(box.x+276,box.y+162,{steps:6})
      await page.mouse.up()
      assert.ok(await frame()!==before,'the projected seam follows the drag')
    }
    await save('新作品')
    await tap(page,'关闭')
    await page.reload()
    const copies=await exported(page)
    assert.equal(copies.works.length,2)
    assert.deepEqual(copies.works[1].moves,model.moves)
    const result=endPose([...turns,undo]),copy=copies.works[0]
    assert.deepEqual(replay(copy.moves),result,model.name)
    const auto=bestView(result)
    if(id==='card-2'){
      assert.notDeepEqual(copy.view,auto)
      assert.notDeepEqual(copy.view,angle)
    }else assert.ok(copy.view.every((v,i)=>v===auto[i]))
    await loadLibrary(page,copies)
    assert.deepEqual(await exported(page),copies)
    await checkCopies(page,copies)
  }
  console.log('Actual stair contacts, square framing, blue sword, saved angles and all-complete adaptation passed')
}

// In an unzoomed editor, check for the orange strokes around the two
// specified pieces, independently of the direction used to probe clearance.
async function checkContact(page:Page,moves:Move[],view:View,indices:number[]){
  const canvas=page.locator('.editor .stage canvas[role=img]')
  const {width,height}=await canvas.evaluate(el=>({width:el.clientWidth,height:el.clientHeight}))
  const parts=geometry(endPose(moves)),points=parts.flatMap(vertices)
  const distance=cameraDistance(points),frame=framing(points,view,distance)
  const scale=Math.min((width-56)/frame.width,(height-46)/frame.height)
  const {project}=projection({view,origin:frame.center,distance,scale,width,height})
  const centers=indices.map(i=>{
    const part=parts[i-1]
    const {x,y}=project(part.center.clone().addScaledVector(part.leave,1/6).addScaledVector(part.enter,-1/6))
    return {x,y}
  })
  const hits=await canvas.evaluate((c:HTMLCanvasElement,{centers,radius})=>{
    const {data}=c.getContext('2d')!.getImageData(0,0,c.width,c.height)
    const hits=[0,0]
    for(let k=0;k<data.length;k+=4)if(data[k]===179 && data[k+1]===70 && data[k+2]===19){
      const x=(k/4%c.width)*c.clientWidth/c.width,y=Math.floor(k/4/c.width)*c.clientHeight/c.height
      centers.forEach((p,i)=>{if(Math.abs(Math.hypot(x-p.x,y-p.y)-radius)<3)hits[i]++})
    }
    return hits
  },{centers,radius:Math.max(9,Math.min(scale*.32,36))})
  assert.ok(hits.every(n=>n>60),'missing collision marks on '+indices+' (orange pixels '+hits+')')
}

async function checkCopies(page:Page,library:Library){
  await tap(page,'创作')
  for(const work of library.works){
    await tap(page,work.name)
    await button(page,'改一改').waitFor()
    await tap(page,'实物跟拼')
    await tap(page,'查看全部步骤')
    const n=work.moves.length
    await tap(page,'第 '+n+' 步')
    await seen(page,'第 '+n+' / '+n+' 步')
    await tap(page,'返回')
  }
}

async function checkTurntable(page:Page){
  await tap(page,'全部造型')
  await tap(page,'鹅蛋')
  await tap(page,'实物跟拼')
  await tap(page,'查看全部步骤')
  await tap(page,'第 4 步')
  await tap(page,'返回')
  await tap(page,'百变魔尺首页')
  const hero=button(page,'查看鹅蛋立体图')
  const live=hero.locator('.orbit canvas')
  const frame=()=>hero.screenshot({scale:'css',animations:'disabled'})
  await live.waitFor()
  await seen(page,'第 4 / 33 步')
  const first=await frame()
  await page.waitForTimeout(300)
  assert.ok(!first.equals(await frame()),'the home toy turns while idle')
  const box=(await hero.boundingBox())!
  const x=box.x+box.width/2, y=box.y+box.height/2
  await page.mouse.move(x,y)
  await page.mouse.down()
  const held=await frame()
  await page.waitForTimeout(250)
  assert.ok(held.equals(await frame()),'holding the toy stops the turn')
  await page.mouse.move(x+box.width/4,y,{steps:6})
  const dragged=await frame()
  assert.ok(!held.equals(dragged),'drag changes the angle')
  await page.mouse.up()
  assert.equal(await page.locator('dialog').count(),0)
  await page.waitForTimeout(1250)
  assert.ok(!dragged.equals(await frame()),'turn resumes after release')
  await picture(page,'turntable')
  await tap(page,'查看鹅蛋立体图')
  await button(page,'看原卡').waitFor()
  await tap(page,'关闭')
  await page.emulateMedia({reducedMotion:'reduce'})
  await live.waitFor({state:'hidden'})
  await hero.locator('.art').waitFor()
  await page.emulateMedia({reducedMotion:'no-preference'})
  await live.waitFor()
  await seen(page,'第 4 / 33 步')
  console.log('Offline home rotation, hold, drag, preview and reduced motion passed')
}

async function checkSounds(page:Page){
  const toggle=page.getByRole('switch',{name:'操作音效'})
  const volume=page.getByRole('slider',{name:'音效音量'})
  const hands=page.getByRole('button',{name:/^实物跟拼/})
  await tap(page,'本机与备份')
  assert.ok(await toggle.isChecked())
  assert.equal(await volume.inputValue(),'100')
  await volume.fill('37')
  await toggle.tap()
  await page.reload()
  // Observe the actual gain at each start without replacing offline playback.
  const played=await page.evaluateHandle(()=>{
    const events:{offset:number,level:number}[]=[]
    const createGain=AudioContext.prototype.createGain
    let output:GainNode
    AudioContext.prototype.createGain=function(){
      output=createGain.call(this)
      return output
    }
    const start=AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start=function(when,offset=0,duration){
      const data=this.buffer!, rate=data.sampleRate
      const section=data.getChannelData(0).subarray(offset*rate,(offset+duration!)*rate)
      if(this.context.state==='running' && section.some(x=>Math.abs(x)>.01))
        events.push({offset,level:Math.round(output.gain.value*100)})
      start.call(this,when,offset,duration)
    }
    return events
  })
  await tap(page,'本机与备份')
  assert.ok(!await toggle.isChecked())
  assert.ok(await volume.isDisabled())
  assert.equal(await volume.inputValue(),'37')
  await tap(page,'关闭')
  await hands.tap()
  await tap(page,'返回')
  assert.deepEqual(await played.jsonValue(),[],'mute survives an offline restart')
  await tap(page,'本机与备份')
  await toggle.tap()
  await page.waitForFunction(events=>events.length>0,played)
  await volume.press('Home')
  assert.equal(await volume.getAttribute('aria-valuetext'),'0%')
  await tap(page,'关闭')
  await hands.tap()
  await tap(page,'返回')
  await tap(page,'本机与备份')
  await volume.press('End')
  await page.waitForFunction(events=>events.length>=2,played)
  assert.deepEqual(await played.evaluate(events=>events.splice(0).map(e=>e.level)),[37,100],'zero volume stays silent')
  await volume.fill('37')
  await page.waitForFunction(events=>events.length>0,played)
  await tap(page,'关闭')
  await tap(page,'屏幕上拼')
  const first=byId('card-9').moves[0]
  await choose(page,first[0]-1)
  await choose(page,first[0])
  await tap(page,direction([],first,true))
  await seen(page,'第 2 / 33 步')
  await tap(page,'撤销')
  await seen(page,'第 1 / 33 步')
  await tap(page,'返回')
  await hands.tap()
  await tap(page,'查看全部步骤')
  await tap(page,'第 33 步')
  await tap(page,'我拼好啦')
  await seen(page,'鹅蛋拼好啦！')
  const events=await played.jsonValue()
  assert.ok(events.every(e=>e.level===37),'the preview and all five effects use the saved volume')
  const sounds=events.map(e=>e.offset)
  assert.equal(sounds.length,9,'exactly one sound per action')
  const [turn,pick,stop]=sounds, undo=sounds[5], done=sounds[8]
  assert.equal(new Set([turn,pick,stop,undo,done]).size,5)
  assert.deepEqual(sounds,[turn,pick,stop,pick,turn,undo,pick,turn,done])
  console.log('Offline sound, saved volume, mute, seam, turn, undo, blocked and finish passed')
}

// The touch cases above run at real speed. In the complete walkthrough use
// the accessibility buttons with a controlled animation clock, offline.
async function catalog(page:Page){
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.clock.install({time:0})
  await page.clock.pauseAt(10000)
  const press=(name:string)=>button(page,name).dispatchEvent('click')
  let clicks=0,steps=0,done=0,hints=0
  const covered:string[]=[]
  for(const model of playable){
    if(done%5===0)await page.setViewportSize(done%10===0?landscape:portrait)
    await press('全部造型')
    await press(model.name+(model.pair?'，双尺':''))
    assert.equal(await button(page,'改一改').count(),0)
    await press('屏幕上拼')
    const count=stepCount(model)
    let n=0
    async function play(moves:Move[],size:number){
      const history:Move[]=[]
      for(const move of moves){
        const [j,d]=move
        const expected='第 '+(++n)+' / '+count+' 步'
        const context=model.name+' '+expected
        const previous=history.at(-1)?.[0]
        const ref=locate(j,previous,endPose(history,size))
        const show=await hasNumber(page)
        assert.equal(show,ref.start===previous && ref.distance>1,context)
        if(show)hints++
        const selecting=await page.evaluate(()=>{
          const key=document.querySelector<HTMLButtonElement>('.change-seam')
          key?.click()
          return !!key
        })
        if(selecting)await page.locator('.rail button').nth(j-1).dispatchEvent('click')
        const name=direction(history,move,true,size)
        for(let i=0;i<Math.abs(d);i++){
          const info=await page.evaluate(name=>{
            const key=document.querySelector<HTMLButtonElement>('.turn-arcs button[aria-label="'+name+'"]')
            const bounds=key?.getBoundingClientRect()
            if(!key || !bounds || key.disabled || !key.contains(document.elementFromPoint(bounds.x+bounds.width/2,bounds.y+bounds.height/2)))
              throw Error('unreachable arrow: '+document.body.innerText)
            const step=document.querySelector('.step-text')?.textContent
            const tip=document.querySelector('.screen-bar strong')?.textContent
            key.click()
            return {step,tip}
          }, name)
          assert.equal(info.step,expected,context)
          if(i)assert.equal(info.tip,'再往同一边转一格',context)
          await page.clock.fastForward(40)
          if(!i && Math.abs(d)===2)assert.equal(await hasNumber(page),false,context)
          clicks++
        }
        history.push(move)
      }
    }
    await play(model.moves,COUNT)
    if(model.pair){
      await press('换 24 段短尺')
      n++
      await play(model.pair.moves,SHORT_COUNT)
      await press('合起来')
      await page.clock.fastForward(3500)
      n++
    }
    await page.clock.fastForward(200)
    assert.equal(n,count,model.id)
    assert.equal(await page.locator('.success h2').textContent(),model.name+'拼好啦！')
    assert.equal(await button(page,'改一改').count(),model.pair?0:1,model.name)
    if(!model.pair){
      await press('改一改')
      assert.equal(await page.locator('.editor .locator').getAttribute('aria-label'),'从深蓝端数第 '+model.moves.at(-1)![0]+' 道缝')
      const original=page.viewportSize()!
      for(const size of [small,narrow,portrait,landscape]){
        await page.setViewportSize(size)
        const width=await page.locator('.editor .stage').evaluate(el=>el.clientWidth)
        await page.locator('.editor canvas[role=img][width="'+width+'"]').waitFor()
        const ok=await page.locator('.editor .turn-arcs button').evaluateAll(keys=>keys.length===2 && keys.every(key=>{
          const r=key.getBoundingClientRect()
          return key.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
        }))
        if(!ok)covered.push(model.name+' '+size.width)
      }
      await page.setViewportSize(original)
      await press('返回')
    }
    await press('回首页')
    steps+=n
    done++
    if(done%10===0)console.log(done,'screen tutorials,',steps,'steps,',clicks,'clicks')
  }
  assert.equal(done,80)
  assert.equal(steps,1807)
  assert.equal(clicks,2393)
  assert.equal(hints,887)
  assert.deepEqual(covered,[],'both turn buttons must be reachable on single-ruler wins')
  await page.clock.resume()
  await page.reload()
  await tap(page,'闯关')
  await seen(page,'已拼好 74 / 74')
  await page.locator('.awards button').last().tap()
  assert.equal(await page.locator('.section-head .meta').textContent(),'6 / 6')
  console.log(done,'screen tutorials,',steps,'steps,',hints,'counting cues,',clicks,'clicks, 74 remix screens at four sizes and both sets of achievements passed')
}

const full=process.argv.includes('--catalog')
for(const engine of full?[chromium]:[chromium,webkit]){
  const server=await fixture('/screen/')
  const browser=await engine.launch({headless:true,channel:full?'chromium':undefined})
  const page=await browser.newPage({viewport:landscape,isMobile:true,hasTouch:true,locale:'zh-CN',deviceScaleFactor:full?1:2})
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(12000)
  try{
    await page.goto(server.url)
    await tap(page,'本机与备份')
    await seen(page,'已准备好离线使用')
    await tap(page,'关闭')
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller)
    server.close()
    console.log(engine.name(),browser.version())
    if(full)await catalog(page)
    else {
      await physicalAndDigital(page)
      await freePlay(page)
      await checkRemixes(page)
      await checkBookmarks(page)
      await advanced(page)
      await checkTurntable(page)
      await checkSounds(page)
    }
    assert.deepEqual(errors,[])
  }catch(e){
    await picture(page,'failure')
    console.error((await page.locator('body').innerText()).slice(0,400),errors)
    throw e
  }finally{
    await browser.close()
    server.close()
  }
}
