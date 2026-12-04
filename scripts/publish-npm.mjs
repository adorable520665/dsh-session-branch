import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const packageDirectory = 'D:/dsh/release/dsh-session-branch'
const tokenPath = process.argv[2] ?? 'D:/dsh/release/.secrets/npm.txt'
const token = readFileSync(tokenPath, 'utf8').replace(/^\uFEFF/, '').trim()

if (token === '') {
  console.error('publish-npm: the token file is empty: ' + tokenPath)
  process.exit(1)
}

console.log('publish-npm: token length ' + token.length + ', prefix ' + token.slice(0, 4) + '…')

const manifest = JSON.parse(readFileSync(packageDirectory + '/package.json', 'utf8'))
console.log('publish-npm: publishing ' + manifest.name + '@' + manifest.version)

const output = execFileSync(
  process.platform === 'win32' ? 'npm.cmd' : 'npm',
  [
    'publish',
    '--access', 'public',
    '--registry', 'https://registry.npmjs.org/',
    '--//registry.npmjs.org/:_authToken=' + token,
  ],
  { cwd: packageDirectory, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' },
)

console.log(output.trim())

const response = await fetch('https://registry.npmjs.org/' + manifest.name, { signal: AbortSignal.timeout(20000) })
if (!response.ok) {
  console.error('publish-npm: registry lookup failed with ' + response.status)
  process.exit(1)
}

const document = await response.json()
const version = document.versions?.[manifest.version]
if (version === undefined) {
  console.error('publish-npm: version ' + manifest.version + ' is not on the registry yet')
  process.exit(1)
}

console.log('publish-npm: live at https://www.npmjs.com/package/' + manifest.name)
console.log('publish-npm: tarball ' + version.dist.tarball + ' (' + version.dist.unpackedSize + ' bytes unpacked)')
console.log('publish-npm: market index = https://cdn.jsdelivr.net/gh/adorable520665/dsh-session-branch@main/index.json')
