// Serve the actual build on a fresh loopback origin, including controllable
// failed downloads. Never touch the running preview or a child's library.
import { createServer } from 'node:http'
import { readFile, readdir } from 'node:fs/promises'
import { extname, join } from 'node:path'
import type { AddressInfo } from 'node:net'

const mime: Record<string,string>={
  '.css':'text/css', '.html':'text/html', '.js':'text/javascript',
  '.webmanifest':'application/manifest+json', '.webp':'image/webp',
  '.svg':'image/svg+xml', '.png':'image/png', '.wav':'audio/wav'
}

export async function fixture(prefix='/') {
  const files=new Map<string,Buffer>()
  for (const f of await readdir('dist',{recursive:true,withFileTypes:true})) {
    if (f.isFile()) {
      const name=join(f.parentPath,f.name)
      files.set(name.slice(4).replaceAll('\\','/'),await readFile(name))
    }
  }
  if (!files.has('/sw.js')) throw Error('Run npm run build first')
  const state={broken:false,update:false,requests:0,unavailable:0,bytes:0}
  const server=createServer((req,res)=>{
    state.requests++
    const pathname=new URL(req.url!,'http://127.0.0.1').pathname
    if (!pathname.startsWith(prefix)) {res.writeHead(404).end();return}
    const path=pathname.slice(prefix.length-1)
    // Cloudflare Pages canonicalises /index.html before serving the app.
    if (path==='/index.html') {res.writeHead(308,{Location:prefix}).end();return}
    let body=files.get(path==='/'?'/index.html':path)
    if (!body) { res.writeHead(404).end();return }
    if (path==='/sw.js' && state.update) {
      body=Buffer.from(body.toString().replace("const version='","const version='updated-"))
    }
    if (path==='/cards/42.webp' && state.broken) {
      // Simulate a server returning 200 with a truncated picture.
      body=body.subarray(0,32)
      state.unavailable++
    }
    state.bytes+=body.length
    res.writeHead(200,{'Content-Type':mime[extname(path||'')]??'text/html','Cache-Control':'no-store'})
    res.end(body)
  })
  await new Promise<void>((ok,no)=>server.once('error',no).listen(0,'127.0.0.1',ok))
  return {
    url:'http://127.0.0.1:'+(server.address() as AddressInfo).port+prefix, state,
    size:[...files.values()].reduce((sum,buffer)=>sum+buffer.length,0),count:files.size,
    close:()=>{server.close();server.closeAllConnections()}
  }
}
