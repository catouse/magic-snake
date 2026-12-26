import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  build: { target: ['es2022', 'safari16'] },
  plugins: [{
    name: 'offline-library',
    apply: 'build',
    async writeBundle(options) {
      const root=options.dir!
      const files=(await readdir(root,{recursive:true,withFileTypes:true}))
        .filter(f=>f.isFile() && f.name!=='sw.js')
      const assets: Record<string,string>={}
      for (const f of files) {
        const path=join(f.parentPath,f.name)
        const url='./'+path.slice(root.length+1).replaceAll('\\','/')
        assets[url]='sha256-'+createHash('sha256').update(await readFile(path)).digest('base64')
      }
      const list=JSON.stringify(assets,Object.keys(assets).sort())
      const body=await readFile('scripts/offline-worker.js','utf8')
      const version=createHash('sha256').update(list).update(body).digest('hex').slice(0,16)
      await writeFile(join(root,'sw.js'),"const version='"+version+"'\nconst assets="+list+"\n"+body)
      console.log('Prepared',files.length,'offline files')
    }
  }]
})
