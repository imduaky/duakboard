import { existsSync } from 'node:fs'
import { mkdir, rm, stat } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const exec = promisify(execFile)

const dist = 'dist'
const outDir = 'release'
const outZip = `${outDir}/duakboard.zip`

if (!existsSync(dist)) {
  throw new Error('dist/ not found. Run `pnpm build` first.')
}

await mkdir(outDir, { recursive: true })
if (existsSync(outZip)) {
  await rm(outZip)
}

await exec('zip', ['-qr', `../${outZip}`, '.'], { cwd: dist })

const info = await stat(outZip)
console.log(`Created ${outZip} (${info.size} bytes)`)
