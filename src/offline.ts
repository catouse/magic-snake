export const updateReady='新版已下载，可在图鉴首页点「立即更新」。'

function request(worker:ServiceWorker,action:'verify'|'activate') {
  return new Promise<void>((resolve,reject)=>{
    const {port1,port2}=new MessageChannel()
    const finish=(ok:boolean)=>{
      clearTimeout(timer)
      port1.close()
      worker.removeEventListener('statechange',changed)
      if(ok) resolve()
      else reject(new Error('离线资源未就绪'))
    }
    function changed(){
      if(worker.state==='activated') finish(true)
      if(worker.state==='redundant') finish(false)
    }
    const timer=setTimeout(()=>finish(false),15000)
    port1.onmessage=({data})=>{
      if(!data?.complete || action==='verify') finish(!!data?.complete)
      else changed()
    }
    if(action==='activate') worker.addEventListener('statechange',changed)
    worker.postMessage(action,[port2])
  })
}

export async function activateUpdate() {
  const registration=await navigator.serviceWorker.ready
  // Another window may have activated it already. Only the caller reloads.
  if(registration.waiting) await request(registration.waiting,'activate')
  else if(registration.active) await request(registration.active,'verify')
  else throw new Error('新版未就绪')
}

export async function prepareOffline(status: (message:string)=>void) {
  if (import.meta.env.DEV) return status('开发预览中，正式构建可离线使用。')
  if (!('serviceWorker' in navigator) || !window.isSecureContext)
    return status('请用 Safari 打开 HTTPS 地址，再准备离线资源。')
  const sw=navigator.serviceWorker
  let original=sw.controller
  sw.addEventListener('controllerchange',()=>{
    if(!original) original=sw.controller
    else if(sw.controller && sw.controller!==original) status(updateReady)
  })
  const fail=()=>status('资源未下载完整，请联网后重新打开。')
  const ready=async()=>{
    try {
      const registration=await sw.ready
      const worker=registration.waiting ?? registration.active
      if(!worker) return fail()
      await request(worker,'verify')
      const changed=original && sw.controller!==original
      status(registration.waiting || changed ? updateReady : '已准备好离线使用')
    } catch { fail() }
  }
  try {
    const registration=await sw.register('./sw.js',{updateViaCache:'none'})
    const watch=()=>{
      const worker=registration.installing
      worker?.addEventListener('statechange',()=>{
        if (worker.state==='redundant' && !registration.active) fail()
        else if (worker.state==='activated' || worker.state==='installed' && registration.active) ready()
      })
    }
    registration.addEventListener('updatefound',watch)
    watch()
    if(registration.active) ready()
    else if(!registration.installing&&!registration.waiting)fail()
  } catch { fail() }
}
