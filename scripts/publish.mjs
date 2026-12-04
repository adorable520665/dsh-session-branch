#!/usr/bin/env node
/**
 * Publish this plugin package to GitHub without a local git client:
 * fills the publisher placeholders, creates (or reuses) the repository and
 * uploads every file through the Git Data API in one commit on `main`.
 *
 * Usage:
 *   node scripts/publish.mjs --token-file <path> [--dry-run] [--repo <name>]
 *
 * The token needs the classic `repo` scope (create repository + write contents).
 */

import { readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const args = process.argv.slice(2)
const arg = (name, fallback = null) => {
  const index = args.indexOf(name)
  return index === -1 ? fallback : args[index + 1]
}
const dryRun = args.includes('--dry-run')
const tokenFile = arg('--token-file')
const repoName = arg('--repo', 'dsh-session-branch')

if (tokenFile === null) {
  console.error('publish: --token-file <path> is required (a file holding the GitHub token)')
  process.exit(1)
}

const token = (await readFile(tokenFile, 'utf8')).replace(/^\uFEFF/, '').trim()
if (token === '') {
  console.error('publish: the token file is empty')
  process.exit(1)
}

const api = 'https://api.github.com'

async function request(method, url, body) {
  const response = await fetch(url.startsWith('http') ? url : api + url, {
    method,
    headers: {
      authorization: 'Bearer ' + token,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'dsh-session-branch-publisher',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  const payload = text === '' ? null : JSON.parse(text)
  if (!response.ok) {
    const message = payload?.message ?? text
    const error = new Error(method + ' ' + url + ' failed with ' + response.status + ': ' + message)
    error.status = response.status
    throw error
  }
  return payload
}

const SKIP = new Set(['node_modules', '.git', '.secrets'])
const files = []

async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (SKIP.has(entry.name) || entry.name.endsWith('.tgz')) continue
    const absolute = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      await walk(absolute)
    } else {
      const info = await stat(absolute)
      files.push({ path: path.relative(root, absolute).split(path.sep).join('/'), absolute, size: info.size })
    }
  }
}

await walk(root)
files.sort((left, right) => left.path.localeCompare(right.path))

const user = dryRun ? { login: 'DRY-RUN', name: 'DRY-RUN', email: null } : await request('GET', '/user')
const author = user.name === null || user.name === undefined || user.name === ''
  ? user.login
  : user.name + ' (' + user.login + ')'
const repositoryUrl = 'https://github.com/' + user.login + '/' + repoName

console.log('publish: publisher = ' + author + ' <' + (user.email ?? user.login + '@users.noreply.github.com') + '>')

const substitutions = [
  ['__AUTHOR__', author],
  ['__OWNER__', user.login],
  ['__REPOSITORY__', repositoryUrl],
]

const textual = new Set(['.json', '.md', '.yml', '.yaml', '.js', '.mjs', '.svg', '.gitignore', ''])

for (const file of files) {
  if (file.path === 'scripts/publish.mjs') continue
  const extension = path.extname(file.path)
  if (!textual.has(extension) && !file.path.endsWith('.gitignore')) continue
  const text = await readFile(file.absolute, 'utf8')
  let next = text
  for (const [from, to] of substitutions) next = next.split(from).join(to)
  if (next !== text) {
    if (dryRun) {
      console.log('publish: would rewrite placeholders in ' + file.path)
    } else {
      await writeFile(file.absolute, next, 'utf8')
    }
  }
}

const remaining = []
for (const file of files) {
  if (!textual.has(path.extname(file.path)) && !file.path.endsWith('.gitignore')) continue
  const text = await readFile(file.absolute, 'utf8')
  const filled = substitutions.reduce((current, [from, to]) => current.split(from).join(to), text)
  if (/__AUTHOR__|__OWNER__|__REPOSITORY__/.test(filled)) remaining.push(file.path)
}
if (remaining.length > 0) {
  console.error('publish: placeholders left in ' + remaining.join(', '))
  process.exit(1)
}

if (dryRun) {
  console.log('publish: dry run, ' + files.length + ' files would be uploaded to ' + repositoryUrl)
  for (const file of files) console.log('  ' + file.path + ' (' + file.size + ' bytes)')
  process.exit(0)
}

let repository = null
try {
  repository = await request('GET', '/repos/' + user.login + '/' + repoName)
} catch (error) {
  if (error.status !== 404) throw error
}

if (repository === null) {
  repository = await request('POST', '/user/repos', {
    name: repoName,
    description: 'Fork a DeepSeek Harness session into parallel child conversations, shown as a collapsible tree.',
    homepage: 'https://www.npmjs.com/package/dsh-session-branch',
    private: false,
    has_issues: true,
    has_wiki: false,
    has_projects: false,
    auto_init: false,
  })
  console.log('publish: created ' + repository.html_url)
} else {
  console.log('publish: reusing ' + repository.html_url)
}

const blobs = []

let branch = repository.default_branch || 'main'
let parent = null
try {
  const ref = await request('GET', '/repos/' + user.login + '/' + repoName + '/git/ref/heads/' + branch)
  parent = ref.object.sha
} catch (error) {
  if (error.status !== 404 && error.status !== 409) throw error
  // An empty repository cannot accept Git Data writes: seed one commit first.
  await request('PUT', '/repos/' + user.login + '/' + repoName + '/contents/README.md', {
    message: 'init',
    content: Buffer.from('# dsh-session-branch\n').toString('base64'),
    branch,
  })
  const ref = await request('GET', '/repos/' + user.login + '/' + repoName + '/git/ref/heads/' + branch)
  parent = ref.object.sha
  console.log('publish: seeded the empty repository on ' + branch)
}

for (const file of files) {
  const content = await readFile(file.absolute)
  const blob = await request('POST', '/repos/' + user.login + '/' + repoName + '/git/blobs', {
    content: content.toString('base64'),
    encoding: 'base64',
  })
  blobs.push({ path: file.path, mode: '100644', type: 'blob', sha: blob.sha })
  process.stdout.write('.')
}
console.log('')

const tree = await request('POST', '/repos/' + user.login + '/' + repoName + '/git/trees', { tree: blobs })

const commit = await request('POST', '/repos/' + user.login + '/' + repoName + '/git/commits', {
  message: 'dsh-session-branch 1.3.0',
  tree: tree.sha,
  parents: [parent],
})

await request('PATCH', '/repos/' + user.login + '/' + repoName + '/git/refs/heads/' + branch, { sha: commit.sha, force: true })

await request('PATCH', '/repos/' + user.login + '/' + repoName, { default_branch: branch })

console.log('publish: pushed ' + files.length + ' files, commit ' + commit.sha)
console.log('publish: repository = ' + repository.html_url)
console.log('publish: market index = https://raw.githubusercontent.com/' + user.login + '/' + repoName + '/' + branch + '/index.json')
console.log('publish: jsDelivr index = https://cdn.jsdelivr.net/gh/' + user.login + '/' + repoName + '@' + branch + '/index.json')
