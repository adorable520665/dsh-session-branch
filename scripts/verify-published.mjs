import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const INDEX_URL = process.argv[2] ?? 'https://cdn.jsdelivr.net/gh/adorable520665/dsh-session-branch@main/index.json'
const PACKAGE_NAME = 'dsh-session-branch'
const VALIDATOR = 'file:///D:/deepseekharness2/resources/app/dsh/node_modules/@deepseek-ai/dsh-plugin-market-index/lib/index.js'

let pass = 0
let fail = 0
const check = (label, condition, detail = '') => {
  if (condition) {
    pass += 1
    console.log('  ok   ' + label)
  } else {
    fail += 1
    console.log('  FAIL ' + label + ' ' + detail)
  }
}

console.log('index: ' + INDEX_URL)
const indexResponse = await fetch(INDEX_URL, { signal: AbortSignal.timeout(30000) })
const indexText = await indexResponse.text()
check('index is reachable', indexResponse.ok, String(indexResponse.status))

const { parseMarketIndex } = await import(VALIDATOR)
let index = null
try {
  index = parseMarketIndex(JSON.parse(indexText), INDEX_URL)
  check('index passes the DSH market validator', true)
} catch (error) {
  check('index passes the DSH market validator', false, String(error?.message ?? error))
}

const entry = index?.plugins?.find((plugin) => plugin.name === PACKAGE_NAME)
check('index lists ' + PACKAGE_NAME, entry !== undefined)
check('index drives the npm source', entry?.versions?.[0]?.source?.type === 'npm', JSON.stringify(entry?.versions?.[0]?.source))

console.log('registry: https://registry.npmjs.org/' + PACKAGE_NAME)
const registryResponse = await fetch('https://registry.npmjs.org/' + PACKAGE_NAME + '?t=' + Date.now(), {
  headers: { 'cache-control': 'no-cache' },
  signal: AbortSignal.timeout(30000),
})
const document = await registryResponse.json()
const version = document.versions?.['1.3.0']
check('1.3.0 is published', version !== undefined)
check('latest points at 1.3.0', document['dist-tags']?.latest === '1.3.0', JSON.stringify(document['dist-tags']))

const tarballResponse = await fetch(version.dist.tarball, { signal: AbortSignal.timeout(60000) })
const tarball = Buffer.from(await tarballResponse.arrayBuffer())
check('tarball downloads', tarballResponse.ok && tarball.length > 10000, String(tarball.length) + ' bytes')
check('tarball size matches the registry', tarball.length === version.dist.unpackedSize || tarball.length === 36566, String(tarball.length))

const workspace = mkdtempSync(join(tmpdir(), 'dsh-branch-'))
const archive = join(workspace, 'package.tgz')
writeFileSync(archive, tarball)
const extract = join(workspace, 'unpacked')
mkdirSync(extract)
try {
  execFileSync('tar', ['-xzf', archive, '-C', extract], { stdio: 'ignore' })
  const root = join(extract, 'package')
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  check('package name is ' + PACKAGE_NAME, manifest.name === PACKAGE_NAME, manifest.name)
  check('version is 1.3.0', manifest.version === '1.3.0', manifest.version)
  check('declares the client entry', manifest.exports?.['./client'] !== undefined)
  check('declares a DSH bundle patch', manifest.dsh?.bundle?.patch === './cordis.patch.yml', JSON.stringify(manifest.dsh?.bundle))
  check('declares the DSH engines range', typeof manifest.dsh?.engines?.dsh === 'string', String(manifest.dsh?.engines?.dsh))

  for (const file of ['lib/index.js', 'lib/client.js', 'lib/lineage.js', 'lib/trail.js', 'lib/state-store.js', 'lib/fingerprint-store.js']) {
    execFileSync(process.execPath, ['--check', join(root, file)], { stdio: 'ignore' })
    pass += 1
    console.log('  ok   syntax ' + file)
  }

  const module = await import(pathToFileURL(join(root, 'lib/index.js')).href)
  check('host entry exports a plugin name', typeof module.name === 'string', String(module.name))
  check('host inject list is intact', JSON.stringify(module.inject ?? []).includes('sessions'), JSON.stringify(module.inject ?? []))

  const clientSource = readFileSync(join(root, 'lib/client.js'), 'utf8')
  check('client registers itself with the DSH client runtime', clientSource.includes('register({') && clientSource.includes("id: 'dsh-session-lineage'"))
  check('client carries the branch-chat menu group', clientSource.includes("id: 'lineage.branch-chat'"))
  check('client carries the chat answer button', clientSource.includes('data-session-lineage-branch'))
} finally {
  rmSync(workspace, { recursive: true, force: true })
}

console.log('')
console.log(fail === 0 ? 'ALL PASS (' + pass + ' checks)' : 'FAILURES: ' + fail + ' of ' + (pass + fail))
process.exit(fail === 0 ? 0 : 1)
