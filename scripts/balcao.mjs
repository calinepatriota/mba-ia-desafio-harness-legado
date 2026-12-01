#!/usr/bin/env node
// Ambiente do Balcão por cópia (clone ou worktree). Só depende de Node, Git e Docker.
//
//   npm run up        sobe Postgres, migrations, seed, API, worker e front desta cópia
//   npm run down      derruba tudo que o `up` desta cópia iniciou (dados ficam)
//   npm run down -- --purge   idem, apagando também o banco e os anexos desta cópia
//   npm run status    mostra endereços e o que está no ar
//   npm run contract  roda a suíte caixa-preta (blackbox/) contra a API DESTA cópia
//
// Isolamento: cada cópia tem o próprio projeto do docker compose (balcao-<cópia>),
// a própria porta de banco, de API e de front, o próprio banco, a própria pasta de
// anexos (.balcao/uploads) e o próprio worker. Tudo fica em .balcao/ (ignorado no git).
// Rodar `up` de novo sem `down` reinicia os processos desta cópia e reaproveita as portas.
import { spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const STATE_DIR = path.join(ROOT, '.balcao')
const STATE_FILE = path.join(STATE_DIR, 'state.json')
const LOG_DIR = path.join(STATE_DIR, 'logs')
const UPLOAD_DIR = path.join(STATE_DIR, 'uploads')
const API_DIR = path.join(ROOT, 'api')
const WEB_DIR = path.join(ROOT, 'web')

const hash = crypto.createHash('sha1').update(ROOT).digest('hex')
const baseName = path.basename(ROOT).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) || 'copia'
const COPY_ID = `${baseName}_${hash.slice(0, 6)}`
const COMPOSE_PROJECT = `balcao-${COPY_ID}`.replace(/_/g, '-')
const DB_NAME = `balcao_${COPY_ID}`
const hashNum = parseInt(hash.slice(0, 8), 16)

// ---------------------------------------------------------------- utilidades
const log = (msg) => console.log(`[balcao] ${msg}`)
function fail(msg) {
  console.error(`[balcao] ERRO: ${msg}`)
  process.exit(1)
}

function sh(cmd, args, { cwd = ROOT, env = {}, quiet = false, allowFail = false } = {}) {
  const res = spawnSync(cmd, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: quiet ? 'pipe' : ['ignore', 'inherit', 'inherit'],
    encoding: 'utf8',
  })
  if (res.status !== 0 && !allowFail) {
    if (quiet) process.stderr.write(`${res.stdout || ''}${res.stderr || ''}`)
    fail(`comando falhou: ${cmd} ${args.join(' ')} (em ${path.relative(ROOT, cwd) || '.'})`)
  }
  return res
}

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
  } catch {
    return { ports: {}, pids: {} }
  }
}
function writeState(state) {
  fs.mkdirSync(STATE_DIR, { recursive: true })
  fs.writeFileSync(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`)
}

function compose(args, opts = {}) {
  return sh('docker', ['compose', '-p', COMPOSE_PROJECT, '-f', path.join(ROOT, 'docker-compose.yml'), ...args], opts)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---------------------------------------------------------------- pré-requisitos
function checkPrereqs() {
  const major = Number(process.versions.node.split('.')[0])
  if (major < 22) fail(`Node ${process.versions.node} encontrado; o Balcão precisa do Node 22 ou superior.`)
  if (sh('docker', ['info'], { quiet: true, allowFail: true }).status !== 0) {
    fail('Docker não está respondendo. Inicie o Docker e rode de novo.')
  }
  if (sh('docker', ['compose', 'version'], { quiet: true, allowFail: true }).status !== 0) {
    fail('"docker compose" (v2) não encontrado.')
  }
}

function installGitHook() {
  const inGit = sh('git', ['rev-parse', '--is-inside-work-tree'], { quiet: true, allowFail: true })
  if (inGit.status !== 0) return
  sh('git', ['config', 'core.hooksPath', '.githooks'], { quiet: true })
  for (const f of fs.readdirSync(path.join(ROOT, '.githooks'))) fs.chmodSync(path.join(ROOT, '.githooks', f), 0o755)
}

// npm ci só quando o package-lock mudou (respeita o lockfile como está).
function installDeps(dir) {
  const lock = path.join(dir, 'package-lock.json')
  const stamp = path.join(dir, 'node_modules', '.balcao-lock-sha1')
  const sum = crypto.createHash('sha1').update(fs.readFileSync(lock)).digest('hex')
  if (fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === sum) return
  log(`instalando dependências em ${path.relative(ROOT, dir) || '.'} (npm ci)...`)
  sh('npm', ['ci', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: dir })
  fs.writeFileSync(stamp, sum)
}

// ---------------------------------------------------------------- portas
function canListen(port, host) {
  return new Promise((resolve) => {
    const srv = net.createServer()
    srv.once('error', (err) => resolve(err.code === 'EADDRINUSE' || err.code === 'EACCES' ? false : true))
    srv.listen({ port, host, exclusive: true }, () => srv.close(() => resolve(true)))
  })
}
function canConnect(port, host) {
  return new Promise((resolve) => {
    const sock = net.connect({ port, host })
    sock.setTimeout(300)
    sock.once('connect', () => {
      sock.destroy()
      resolve(true)
    })
    sock.once('timeout', () => {
      sock.destroy()
      resolve(false)
    })
    sock.once('error', () => resolve(false))
  })
}
async function isPortFree(port) {
  for (const host of ['127.0.0.1', '::1']) if (await canConnect(port, host)) return false
  for (const host of ['127.0.0.1', '0.0.0.0', '::1', '::']) if (!(await canListen(port, host))) return false
  return true
}

// Portas que outras cópias (worktrees deste repositório) já reservaram, mesmo derrubadas.
function portsOfOtherCopies() {
  const taken = new Set()
  const res = sh('git', ['worktree', 'list', '--porcelain'], { quiet: true, allowFail: true })
  if (res.status !== 0) return taken
  for (const line of res.stdout.split('\n')) {
    if (!line.startsWith('worktree ')) continue
    const dir = line.slice('worktree '.length)
    if (path.resolve(dir) === ROOT) continue
    try {
      const st = JSON.parse(fs.readFileSync(path.join(dir, '.balcao', 'state.json'), 'utf8'))
      Object.values(st.ports || {}).forEach((p) => taken.add(Number(p)))
    } catch {
      // cópia sem estado: nada reservado
    }
  }
  return taken
}

async function pickPort(current, base, span, taken) {
  if (current && !taken.has(current) && (await isPortFree(current))) return current
  const start = base + (hashNum % span)
  for (let i = 0; i < span; i++) {
    const port = base + ((start - base + i) % span)
    if (taken.has(port)) continue
    if (await isPortFree(port)) return port
  }
  fail(`nenhuma porta livre entre ${base} e ${base + span - 1}`)
}

// ---------------------------------------------------------------- processos
function pidAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
// Confere que o pid ainda é um processo desta cópia (evita matar pid reaproveitado).
function pidIsOurs(pid) {
  const res = spawnSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' })
  return res.status === 0 && res.stdout.includes(ROOT)
}

async function stopProcesses(state) {
  const entries = Object.entries(state.pids || {})
  for (const [name, pid] of entries) {
    if (!pid || !pidAlive(pid) || !pidIsOurs(pid)) continue
    log(`parando ${name} (pid ${pid})`)
    try {
      process.kill(-pid, 'SIGTERM') // grupo inteiro: tsx/vite e filhos
    } catch {
      // grupo já saiu
    }
  }
  for (const [, pid] of entries) {
    for (let i = 0; i < 50 && pid && pidAlive(pid); i++) await sleep(100)
    if (pid && pidAlive(pid) && pidIsOurs(pid)) {
      try {
        process.kill(-pid, 'SIGKILL')
      } catch {
        // já saiu
      }
    }
  }
  state.pids = {}
  writeState(state)
}

function startProcess(name, cmd, args, cwd) {
  fs.mkdirSync(LOG_DIR, { recursive: true })
  const file = path.join(LOG_DIR, `${name}.log`)
  const out = fs.openSync(file, 'w')
  const child = spawn(cmd, args, { cwd, detached: true, stdio: ['ignore', out, out], env: { ...process.env, FORCE_COLOR: '0' } })
  child.unref()
  fs.closeSync(out)
  return child.pid
}

function tail(file, n = 25) {
  try {
    return fs.readFileSync(file, 'utf8').trim().split('\n').slice(-n).join('\n')
  } catch {
    return '(sem log)'
  }
}

async function waitFor(label, check, pid, logFile, timeoutMs = 90000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (pid && !pidAlive(pid)) break
    if (await check()) return
    await sleep(500)
  }
  console.error(tail(logFile))
  fail(`${label} não ficou pronto. Log completo: ${path.relative(ROOT, logFile)}`)
}

async function httpOk(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2000) })
    return res.ok
  } catch {
    return false
  }
}

// ---------------------------------------------------------------- arquivos .env
function upsertEnvFile(file, template, values) {
  let text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : template && fs.existsSync(template) ? fs.readFileSync(template, 'utf8') : ''
  for (const [key, value] of Object.entries(values)) {
    const line = `${key}=${value}`
    const re = new RegExp(`^${key}=.*$`, 'm')
    text = re.test(text) ? text.replace(re, line) : `${text.replace(/\n?$/, '\n')}${line}\n`
  }
  fs.writeFileSync(file, text)
}

// ---------------------------------------------------------------- comandos
function dbPublishedPort() {
  const res = compose(['port', 'db', '5432'], { quiet: true, allowFail: true })
  const m = res.status === 0 && res.stdout.trim().match(/:(\d+)\s*$/)
  return m ? Number(m[1]) : null
}

function summary(state) {
  const { api, web, db } = state.ports
  const dbUrl = `postgresql://balcao:balcao@localhost:${db}/${DB_NAME}`
  console.log(`
Balcão no ar — cópia ${COPY_ID}
  API:     http://localhost:${api}        (saúde: http://localhost:${api}/api/health)
  Front:   http://localhost:${web}
  Banco:   ${dbUrl}
           (container do projeto compose "${COMPOSE_PROJECT}", banco ${DB_NAME})
  Anexos:  ${UPLOAD_DIR}
  Worker:  pid ${state.pids.worker} (IA em modo ${state.aiMode})
  Logs:    ${LOG_DIR}/{api,worker,web}.log

  Caixa-preta: npm run contract   (= API_URL=http://localhost:${api} npm test em blackbox/)
  Endereços:   npm run status     (não precisa subir de novo para ver)
  Derrubar:    npm run down`)
}

async function up() {
  checkPrereqs()
  installGitHook()
  for (const dir of [ROOT, API_DIR, WEB_DIR]) installDeps(dir)

  const state = readState()
  await stopProcesses(state) // subida repetida: reinicia só os processos desta cópia

  const taken = portsOfOtherCopies()
  const running = dbPublishedPort()
  state.ports.db = running ?? (await pickPort(state.ports.db, 15432, 500, taken))
  taken.add(state.ports.db)
  state.ports.api = await pickPort(state.ports.api, 4000, 500, taken)
  taken.add(state.ports.api)
  state.ports.web = await pickPort(state.ports.web, 5200, 500, taken)
  writeState(state)

  const { api, web, db } = state.ports
  const dbUrl = `postgresql://balcao:balcao@localhost:${db}/${DB_NAME}`
  fs.mkdirSync(UPLOAD_DIR, { recursive: true })
  upsertEnvFile(path.join(API_DIR, '.env'), path.join(API_DIR, '.env.example'), {
    DATABASE_URL: dbUrl,
    DATABASE_URL_TEST: `postgresql://balcao:balcao@localhost:${db}/${DB_NAME}_test`,
    PORT: api,
    UPLOAD_DIR,
    CORS_ORIGIN: `http://localhost:${web},http://127.0.0.1:${web}`,
  })
  upsertEnvFile(path.join(WEB_DIR, '.env.local'), null, { VITE_API_URL: `http://localhost:${api}`, WEB_PORT: web })
  const apiEnv = fs.readFileSync(path.join(API_DIR, '.env'), 'utf8')
  state.aiMode = (apiEnv.match(/^AI_MODE=(.*)$/m)?.[1] || 'fake').trim() || 'fake'

  log(`subindo Postgres (projeto ${COMPOSE_PROJECT}, porta ${db})...`)
  compose(['up', '-d', '--wait'], { env: { BALCAO_DB_PORT: String(db), BALCAO_DB_NAME: DB_NAME } })

  const prisma = path.join(API_DIR, 'node_modules', '.bin', 'prisma')
  const tsx = path.join(API_DIR, 'node_modules', '.bin', 'tsx')
  log('gerando o Prisma Client, aplicando migrations e carregando a seed...')
  sh(prisma, ['generate'], { cwd: API_DIR, quiet: true })
  sh(prisma, ['migrate', 'deploy'], { cwd: API_DIR, quiet: true, env: { DATABASE_URL: dbUrl } })
  sh(tsx, ['--env-file=.env', path.join(API_DIR, 'prisma', 'seed.ts')], { cwd: API_DIR, quiet: true })

  log('subindo API, worker e front...')
  state.pids.api = startProcess('api', tsx, ['watch', '--env-file=.env', path.join(API_DIR, 'src', 'main.ts')], API_DIR)
  state.pids.worker = startProcess('worker', tsx, ['--env-file=.env', path.join(API_DIR, 'src', 'jobs', 'triage-worker.ts')], API_DIR)
  state.pids.web = startProcess('web', path.join(WEB_DIR, 'node_modules', '.bin', 'vite'), ['--port', String(web), '--strictPort'], WEB_DIR)
  writeState(state)

  await waitFor('API', () => httpOk(`http://localhost:${api}/api/health`), state.pids.api, path.join(LOG_DIR, 'api.log'))
  await waitFor(
    'worker',
    async () => tail(path.join(LOG_DIR, 'worker.log'), 200).includes('worker de triagem rodando'),
    state.pids.worker,
    path.join(LOG_DIR, 'worker.log'),
  )
  await waitFor('front', () => httpOk(`http://localhost:${web}/`), state.pids.web, path.join(LOG_DIR, 'web.log'))

  summary(state)
}

async function down() {
  const purge = process.argv.includes('--purge')
  const state = readState()
  await stopProcesses(state)
  if (sh('docker', ['info'], { quiet: true, allowFail: true }).status === 0) {
    log(`derrubando o Postgres desta cópia (projeto ${COMPOSE_PROJECT})...`)
    compose(['down', ...(purge ? ['-v'] : [])], { quiet: true, allowFail: true })
  }
  if (purge) fs.rmSync(UPLOAD_DIR, { recursive: true, force: true })
  log(`cópia ${COPY_ID} derrubada${purge ? ' (banco e anexos apagados)' : ' (dados preservados; use --purge para apagar)'}.`)
}

async function status() {
  const state = readState()
  if (!state.ports?.api) return log('esta cópia ainda não subiu (rode npm run up).')
  for (const [name, pid] of Object.entries(state.pids || {})) {
    log(`${name.padEnd(6)} pid ${pid} ${pid && pidAlive(pid) && pidIsOurs(pid) ? 'no ar' : 'parado'}`)
  }
  log(`postgres ${dbPublishedPort() ? 'no ar' : 'parado'}`)
  summary(state)
}

// A suíte caixa-preta usa http://localhost:4000 quando API_URL falta: em outra cópia, ela
// testaria a API errada e passaria. Aqui o API_URL sai sempre do estado desta cópia.
async function contract() {
  const state = readState()
  const api = state.ports?.api
  if (!api || !(await httpOk(`http://localhost:${api}/api/health`))) {
    fail('a API desta cópia não está no ar. Rode "npm run up" primeiro.')
  }
  const blackbox = path.join(ROOT, 'blackbox')
  installDeps(blackbox)
  const url = `http://localhost:${api}`
  log(`suíte caixa-preta contra ${url} (API desta cópia)`)
  const res = spawnSync('npm', ['test'], { cwd: blackbox, stdio: 'inherit', env: { ...process.env, API_URL: url } })
  process.exit(res.status ?? 1)
}

const cmd = process.argv[2]
const commands = { up, down, status, contract }
if (!commands[cmd]) fail('uso: node scripts/balcao.mjs up|down|status|contract')
await commands[cmd]()
