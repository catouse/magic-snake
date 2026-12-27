export const updateReady='新版已下载。关闭所有魔尺窗口后再打开，即可更新。'

export async function prepareOffline(status: (message:string)=>void) {
  if (import.meta.env.DEV) return status('开发预览中，正式构建可离线使用。')
  if (!('serviceWorker' in navigator) || !window.isSecureContext)
    return status('请用 Safari 打开 HTTPS 地址，再准备离线资源。')
  const sw=navigator.serviceWorker
  const fail=()=>status('资源未下载完整，请联网后重新打开。')
  const ready=async()=>{
    try {
      const registration=await sw.ready
      const check=new MessageChannel()
      check.port1.onmessage=({data})=>{
        check.port1.close()
        if (data?.complete) status(registration.waiting?updateReady:'已准备好离线使用')
        else fail()
      }
      registration.active?.postMessage('verify',[check.port2])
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
