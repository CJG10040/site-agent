// 개발 서버(vite.config.ts)에서만 쓰는 것 — 사이트 빌드에는 들어가지 않음 (2026-12-12 작업 방식 3단계).
// 컴퓨터 파일·환경 변수를 다뤄서 앱 코드(src)와 따로 둠. 타입은 devServer.d.mts.

import { execSync } from 'node:child_process'
import { createReadStream, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

/** 원자료 폴더 — 저장소에 올리지 않고(CLAUDE.md) 원래 폴더(C:\Claude\VWORLD)에만 둠 */
export const RAW_FOLDERS = ['국토정보플랫폼', '국토정보플랫폼 1000', '수치표고모델(DEM)_90M', 'terrain-raw']

/**
 * 개발 서버가 지켜보지 않을 것: 원자료 폴더(수 GB) + 이 폴더 아래 세션 폴더(원래 폴더에서 띄울 때 — 다른 세션의 코드).
 * 세션 폴더를 어디서나 '.claude/worktrees' 경로로 거르면 세션 폴더 안에서 띄운 개발 서버는 자기 파일을 모두 무시해
 * 고친 코드가 화면에 안 나왔음 (2026-12-12) — 그래서 이 폴더 바로 아래 것만.
 * @param {string} [root] 개발 서버를 띄운 폴더 (없으면 지금 폴더)
 */
export function devWatchIgnored(root = '.') {
  const worktrees = path.resolve(root, '.claude', 'worktrees').replace(/\\/g, '/') + '/'
  return [...RAW_FOLDERS.map((f) => `**/${f}/**`), (/** @type {string} */ p) => p.replace(/\\/g, '/').startsWith(worktrees)]
}

/**
 * 개발 서버·확인용 서버 번호. Claude 앱이 세션마다 빈 번호를 골라 PORT로 넘김(.claude/launch.json autoPort) —
 * 그때는 그 번호 그대로(앱이 그 번호로 창을 엶), 없으면 기본 번호에서 빈 번호를 찾음.
 * @param {number} fallback
 */
export function devPort(fallback) {
  const n = Number(process.env.PORT)
  return n > 0 ? { port: n, strictPort: true } : { port: fallback, strictPort: false }
}

/**
 * 원자료가 있는 폴더: SITE_AGENT_RAW_DIR → 세션 폴더(worktree)면 원래 저장소 폴더 → 이 폴더.
 * @param {string} root
 */
export function rawDataDir(root) {
  const fromEnv = process.env.SITE_AGENT_RAW_DIR?.trim()
  if (fromEnv) return path.resolve(fromEnv)
  try {
    const common = execSync('git rev-parse --path-format=absolute --git-common-dir', { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    if (common) return path.dirname(common)
  } catch {
    // git이 없으면 이 폴더
  }
  return root
}

/**
 * 개발 서버에서만: /국토정보플랫폼/… 같은 원자료 주소를 원자료 폴더에서 내줌 (폴더 주소는 안의 목록을 JSON으로).
 * 세션 폴더(.claude/worktrees/…)에는 원자료가 없어서, 원래 폴더의 것을 원래 폴더에서와 같은 주소로 내줌.
 * 원자료 네 폴더 밖은 내주지 않음. 개발 서버는 이 컴퓨터(localhost)에서만 열리므로 자료가 PC 밖으로 나가지 않음.
 * @returns {import('vite').Plugin}
 */
export function rawDataDev() {
  return {
    name: 'site-agent-raw-data',
    apply: 'serve',
    configureServer(server) {
      const rawDir = rawDataDir(server.config.root)
      server.config.logger.info(`  원자료 폴더: ${rawDir}`)
      server.middlewares.use((req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next()
        let parts
        try {
          parts = decodeURIComponent((req.url ?? '').split('?')[0]).split('/').filter(Boolean)
        } catch {
          return next()
        }
        if (!parts.length || !RAW_FOLDERS.includes(parts[0])) return next()
        const base = path.join(rawDir, parts[0])
        const target = path.join(rawDir, ...parts)
        if (target !== base && !target.startsWith(base + path.sep)) {
          res.statusCode = 403
          return res.end()
        }
        let st
        try {
          st = statSync(target)
        } catch {
          res.statusCode = 404
          return res.end()
        }
        if (st.isDirectory()) {
          const list = readdirSync(target, { withFileTypes: true }).map((d) => ({
            name: d.name,
            kind: d.isDirectory() ? 'directory' : 'file',
            size: d.isFile() ? statSync(path.join(target, d.name)).size : undefined,
          }))
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          return res.end(JSON.stringify(list))
        }
        res.setHeader('Content-Type', 'application/octet-stream')
        res.setHeader('Content-Length', String(st.size))
        if (req.method === 'HEAD') return res.end()
        createReadStream(target).pipe(res)
      })
    },
  }
}
