#!/usr/bin/env node
// Gates do Balcão: roda TODAS as verificações (em paralelo, sem parar na primeira falha)
// e termina com uma linha por violação: "<ID> <arquivo>[:linha] <detalhe>".
// Sai com código 1 se qualquer regra falhar.
//
//   G1  tipos            tsc --noEmit em api/ e web/
//   G2  lint             eslint --max-warnings 0 (eslint.config.mjs)
//   G3  testes unitários vitest run em api/ (api/src/**/*.test.ts)
//   G4  http sem banco   dependency-cruiser (.dependency-cruiser.cjs)
//   G5  env só em config scripts/gates/source-rules.mjs (AST)
//   G6  serviço sem HTTP dependency-cruiser
//   G7  openai só em integrations      dependency-cruiser
//   G8  web não importa api/           dependency-cruiser
//   G9  sem import circular            dependency-cruiser
//   G10 código morto     knip (api/knip.json, web/knip.json)
//   G11 @prisma/client só em repositories (regra própria)  dependency-cruiser
//   G12 sem endereço fixo fora de config/ (regra própria)   scripts/gates/source-rules.mjs
//
// Uso: npm run gates                    (todas)
//      npm run gates -- --only G1,G2    (só algumas; usado pelo hook se precisar)
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const rel = (p) => path.relative(ROOT, path.resolve(p)).split(path.sep).join('/')
const bin = (dir, name) => path.join(ROOT, dir, 'node_modules', '.bin', name)

const onlyArg = process.argv.find((a) => a.startsWith('--only'))
const onlyValue = onlyArg?.includes('=') ? onlyArg.split('=')[1] : onlyArg ? process.argv[process.argv.indexOf(onlyArg) + 1] : ''
const ONLY = onlyValue ? new Set(onlyValue.split(',').map((s) => s.trim().toUpperCase())) : null
const wants = (...ids) => !ONLY || ids.some((id) => ONLY.has(id))

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: ROOT, env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' }, ...opts })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('error', (err) => resolve({ code: 127, stdout, stderr: stderr + String(err) }))
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }))
  })
}

function parseJson(text) {
  const start = text.search(/[[{]/)
  if (start < 0) return null
  try {
    return JSON.parse(text.slice(start))
  } catch {
    return null
  }
}

// Se a ferramenta falhou e nenhuma violação foi extraída, a falha vira uma violação
// genérica: um gate nunca passa em silêncio por erro de configuração/parsing.
function toolFailure(id, target, res) {
  const msg = (res.stderr || res.stdout || '').trim().split('\n').slice(0, 3).join(' | ')
  return [{ rule: id, file: target, detail: `ferramenta falhou (código ${res.code}): ${msg.slice(0, 300)}` }]
}

function preflight() {
  const missing = ['.', 'api', 'web'].filter((d) => !fs.existsSync(path.join(ROOT, d, 'node_modules')))
  if (missing.length) {
    console.error(`Dependências ausentes em: ${missing.join(', ')}. Rode "npm run up" (ou "npm ci" nessas pastas).`)
    process.exit(2)
  }
}

async function ensurePrismaClient() {
  // tsc em api/ depende do client gerado pelo Prisma.
  if (fs.existsSync(path.join(ROOT, 'api', 'node_modules', '.prisma', 'client', 'index.d.ts'))) return
  await run(bin('api', 'prisma'), ['generate'], { cwd: path.join(ROOT, 'api') })
}

// ---------- G1: tsc ----------
async function typecheck(dir) {
  const res = await run(bin(dir, 'tsc'), ['--noEmit', '--pretty', 'false', '-p', 'tsconfig.json'], { cwd: path.join(ROOT, dir) })
  const out = []
  for (const line of (res.stdout + res.stderr).split('\n')) {
    const m = line.match(/^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/)
    if (m) out.push({ rule: 'G1', file: `${rel(path.join(ROOT, dir, m[1]))}:${m[2]}`, detail: `${m[4]} ${m[5]}` })
  }
  return res.code !== 0 && out.length === 0 ? toolFailure('G1', dir, res) : out
}

// ---------- G2: eslint ----------
async function lint() {
  const res = await run(bin('.', 'eslint'), ['--format', 'json', '--max-warnings', '0', 'api', 'web'])
  const data = parseJson(res.stdout)
  const out = []
  for (const file of data || []) {
    for (const m of file.messages) {
      const sev = m.severity === 2 ? 'erro' : 'warning'
      out.push({ rule: 'G2', file: `${rel(file.filePath)}:${m.line ?? 0}`, detail: `${m.ruleId ?? 'parse'} (${sev}) ${m.message}` })
    }
  }
  return res.code !== 0 && out.length === 0 ? toolFailure('G2', 'api,web', res) : out
}

// ---------- G3: vitest ----------
async function unitTests() {
  const outFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'balcao-gates-')), 'vitest.json')
  const res = await run(bin('api', 'vitest'), ['run', '--reporter=json', `--outputFile=${outFile}`], {
    cwd: path.join(ROOT, 'api'),
  })
  const data = fs.existsSync(outFile) ? parseJson(fs.readFileSync(outFile, 'utf8')) : null
  const out = []
  for (const suite of data?.testResults || []) {
    if (suite.status === 'passed') continue
    const failed = (suite.assertionResults || []).filter((a) => a.status === 'failed').map((a) => a.title)
    const why = failed.length ? `falhou: ${failed.join('; ')}` : (suite.message || 'suíte falhou').split('\n')[0]
    out.push({ rule: 'G3', file: rel(suite.name), detail: why.slice(0, 200) })
  }
  return res.code !== 0 && out.length === 0 ? toolFailure('G3', 'api', res) : out
}

// ---------- G4 G6 G7 G8 G9 G11: dependency-cruiser ----------
async function dependencies() {
  const res = await run(bin('.', 'depcruise'), ['api/src', 'web', '--config', '.dependency-cruiser.cjs', '--output-type', 'json'])
  const data = parseJson(res.stdout)
  const out = []
  for (const v of data?.summary?.violations || []) {
    const rule = v.rule.name
    if (rule === 'G9' && Array.isArray(v.cycle)) {
      const names = v.cycle.map((c) => (typeof c === 'string' ? c : c.name))
      out.push({ rule, file: v.from, detail: `ciclo: ${[v.from, ...names].join(' -> ')}` })
    } else {
      out.push({ rule, file: v.from, detail: `importa ${v.to}` })
    }
  }
  return res.code !== 0 && out.length === 0 ? toolFailure('G4', 'depcruise', res) : out
}

// ---------- G5 G12: AST ----------
async function sourceRules() {
  const res = await run(process.execPath, [path.join(ROOT, 'scripts', 'gates', 'source-rules.mjs')])
  const data = parseJson(res.stdout)
  if (!Array.isArray(data)) return toolFailure('G5', 'source-rules', res)
  return data.map((v) => ({ rule: v.rule, file: `${v.file}:${v.line}`, detail: v.message }))
}

// ---------- G10: knip ----------
const KNIP_KINDS = {
  files: 'arquivo sem uso',
  dependencies: 'dependência sem uso',
  devDependencies: 'devDependency sem uso',
  optionalPeerDependencies: 'peerDependency sem uso',
  exports: 'export sem uso',
  nsExports: 'export sem uso',
  types: 'tipo exportado sem uso',
  nsTypes: 'tipo exportado sem uso',
  enumMembers: 'membro de enum sem uso',
  classMembers: 'membro de classe sem uso',
  namespaceMembers: 'membro de namespace sem uso',
  duplicates: 'export duplicado',
  unlisted: 'dependência não declarada',
  unresolved: 'import não resolvido',
  binaries: 'binário não declarado',
}
async function deadCode(dir) {
  const res = await run(bin('.', 'knip'), ['--directory', dir, '--reporter', 'json', '--no-progress', '--no-config-hints'])
  const data = parseJson(res.stdout)
  const out = []
  const issues = Array.isArray(data?.issues) ? data.issues : []
  for (const issue of issues) {
    const file = rel(path.join(ROOT, dir, issue.file))
    for (const [kind, label] of Object.entries(KNIP_KINDS)) {
      const list = issue[kind]
      const items = Array.isArray(list) ? list : list && typeof list === 'object' ? Object.values(list).flat() : []
      for (const item of items) {
        const name = Array.isArray(item) ? item.map((i) => i.name).join(', ') : item.name
        if (kind === 'files') out.push({ rule: 'G10', file, detail: label })
        else out.push({ rule: 'G10', file: item.line ? `${file}:${item.line}` : file, name, detail: `${label}: ${name}` })
      }
    }
  }
  for (const f of Array.isArray(data?.files) ? data.files : []) {
    const file = rel(path.join(ROOT, dir, f))
    if (!out.some((o) => o.file === file)) out.push({ rule: 'G10', file, detail: 'arquivo sem uso' })
  }
  return res.code !== 0 && out.length === 0 ? toolFailure('G10', dir, res) : out
}

const GATES = [
  { ids: ['G1'], label: 'G1 tipos (tsc api)', run: () => typecheck('api') },
  { ids: ['G1'], label: 'G1 tipos (tsc web)', run: () => typecheck('web') },
  { ids: ['G2'], label: 'G2 lint (eslint)', run: lint },
  { ids: ['G3'], label: 'G3 testes unitários (vitest)', run: unitTests },
  { ids: ['G4', 'G6', 'G7', 'G8', 'G9', 'G11'], label: 'G4 G6 G7 G8 G9 G11 dependências (depcruise)', run: dependencies },
  { ids: ['G5', 'G12'], label: 'G5 G12 env e endereços (AST)', run: sourceRules },
  { ids: ['G10'], label: 'G10 código morto (knip api)', run: () => deadCode('api') },
  { ids: ['G10'], label: 'G10 código morto (knip web)', run: () => deadCode('web') },
]

preflight()
await ensurePrismaClient()
const started = Date.now()
const selected = GATES.filter((g) => wants(...g.ids))
const results = await Promise.all(
  selected.map(async (g) => {
    const t = Date.now()
    let violations
    try {
      violations = await g.run()
    } catch (err) {
      violations = [{ rule: g.ids[0], file: '-', detail: `erro no gate: ${err.message}` }]
    }
    if (ONLY) violations = violations.filter((v) => ONLY.has(v.rule))
    return { ...g, violations, ms: Date.now() - t }
  }),
)

console.log('Gates do Balcão')
for (const r of results) {
  const status = r.violations.length ? `FALHOU (${r.violations.length})` : 'ok'
  console.log(`  ${r.label.padEnd(46)} ${status.padEnd(12)} ${(r.ms / 1000).toFixed(1)}s`)
}

const all = results.flatMap((r) => r.violations)
const order = (id) => Number(id.replace(/\D/g, '')) || 99
all.sort((a, b) => order(a.rule) - order(b.rule) || a.file.localeCompare(b.file))
const unique = [...new Map(all.map((v) => [`${v.rule} ${v.file} ${v.detail}`, v])).values()]

console.log(`\nTempo total: ${((Date.now() - started) / 1000).toFixed(1)}s`)
if (unique.length === 0) {
  console.log('Todas as regras passaram.')
  process.exit(0)
}
console.log(`\nViolações (${unique.length}):`)
for (const v of unique) {
  // Formato: ID arquivo[:linha] [dependência] — detalhe
  console.log(`${v.rule} ${v.file}${v.name && v.file.split(':')[0].endsWith('package.json') ? ` ${v.name}` : ''} — ${v.detail}`)
}
process.exit(1)
