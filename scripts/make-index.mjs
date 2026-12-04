#!/usr/bin/env node
/**
 * Build and validate `index.json`, the format-1 plugin market index served from
 * raw.githubusercontent.com, so the plugin appears in DeepSeek Harness's
 * Discover page after its URL is added as a market index.
 *
 * Usage:
 *   node scripts/make-index.mjs [--timestamp <unix-seconds>]
 *
 * The validator is optional: when `@deepseek-ai/dsh-plugin-market-index` can be
 * imported (DSH installation or a checkout with it built), the generated index
 * is validated before it is written.
 */

import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))

const flag = process.argv.indexOf('--timestamp')
const publishTimestamp = flag === -1
  ? Math.floor(Date.now() / 1000)
  : Number(process.argv[flag + 1])

if (!Number.isInteger(publishTimestamp) || publishTimestamp < 0) {
  console.error('make-index: --timestamp must be a non-negative integer (Unix seconds)')
  process.exit(1)
}

const repoUrl = pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, '')

const index = {
  format: 1,
  title: { en: 'Branch chat plugins', zh: '分支对话插件' },
  description: {
    en: 'DeepSeek Harness plugins by ' + pkg.author + '.',
    zh: pkg.author + ' 的 DeepSeek Harness 插件。',
  },
  plugins: [
    {
      name: pkg.name,
      title: {
        en: 'Branch chat · session tree',
        zh: '分支对话 · 会话树',
      },
      description: {
        en: 'Fork one session into many parallel child conversations (5 → 5.1, 5.2, 5.3 …) shown as a collapsible tree in the sidebar, and start a branch from any assistant answer.',
        zh: '把一个会话反复分叉成多支并列的子对话（5 → 5.1、5.2、5.3 …），在左侧栏缩进成一棵可折叠的树；任意一条回答下面都能直接分叉。',
      },
      icon: './icon.svg',
      author: pkg.author,
      homepage: pkg.homepage,
      repository: { url: repoUrl },
      versions: [
        {
          version: pkg.version,
          publishTimestamp,
          source: { type: 'npm' },
          engines: pkg.dsh.engines,
        },
      ],
    },
  ],
}

const target = path.join(root, 'index.json')

let validator = null
for (const candidate of [
  'file:///D:/deepseekharness2/resources/app/dsh/node_modules/@deepseek-ai/dsh-plugin-market-index/lib/index.js',
  'file:///C:/Users/19892/.dsh/profiles/desktop/node_modules/@deepseek-ai/dsh-plugin-market-index/lib/index.js',
  '@deepseek-ai/dsh-plugin-market-index',
]) {
  try {
    validator = await import(candidate)
    break
  } catch {
    // try the next location
  }
}

if (validator !== null) {
  const slug = repoUrl.split('/').slice(-2).join('/')
  try {
    validator.parseMarketIndex(index, 'https://raw.githubusercontent.com/' + slug + '/main/index.json')
    console.log('make-index: index validated')
  } catch (error) {
    console.error('make-index: index is invalid:', error.message)
    process.exit(1)
  }
} else {
  console.warn('make-index: validator not found, wrote the index unvalidated')
}

await writeFile(target, JSON.stringify(index, null, 2) + '\n', 'utf8')
console.log('make-index: wrote ' + path.relative(root, target) + ' for ' + pkg.name + '@' + pkg.version)
