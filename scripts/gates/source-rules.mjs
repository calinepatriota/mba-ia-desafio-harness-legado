// Regras de código-fonte que nenhuma ferramenta pronta cobre bem.
// Usa o parser do TypeScript (AST), não regex, para pegar as variações:
// process.env.X, process['env'], const { env } = process, import { env } from 'node:process',
// globalThis.process.env, import.meta.env, import.meta['env'], const { env } = import.meta...
//
//   G5  process.env só em api/src/config/; import.meta.env só em web/src/config/.
//   G12 (regra própria) nada de endereço fixo (localhost, 127.0.0.1, 0.0.0.0, /tmp/)
//       em api/src/ e web/src/ fora de config/.
//
// Uso: node scripts/gates/source-rules.mjs  -> imprime JSON [{ rule, file, line, message }]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const ts = require('typescript')

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const SOURCE_EXT = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/

function walk(dir) {
  const out = []
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walk(full))
    else if (SOURCE_EXT.test(entry.name)) out.push(full)
  }
  return out
}

const FIXED_ADDRESS = /\blocalhost\b|\b127\.0\.0\.1\b|\b0\.0\.0\.0\b|\[::1?\]|(^|[^\w.])\/tmp\//i
const META_OK = new Set(['url', 'hot', 'dirname', 'filename', 'resolve', 'glob'])

function propName(node) {
  if (ts.isPropertyAccessExpression(node)) return node.name.text
  if (ts.isElementAccessExpression(node)) {
    const arg = node.argumentExpression
    if (ts.isStringLiteralLike(arg)) return arg.text
    return '<dinâmico>'
  }
  return undefined
}

function bindingHasEnv(pattern) {
  if (!ts.isObjectBindingPattern(pattern)) return false
  return pattern.elements.some((el) => {
    const key = el.propertyName ?? el.name
    if (!key) return true
    if (ts.isIdentifier(key) || ts.isStringLiteralLike(key)) return key.text === 'env'
    return true // chave computada: não dá para provar que não é env
  })
}

function checkFile(abs, rel, { envRule, fixedRule }) {
  const text = fs.readFileSync(abs, 'utf8')
  const kind = /\.(tsx|jsx)$/.test(abs) ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const sf = ts.createSourceFile(abs, text, ts.ScriptTarget.Latest, true, kind)
  const found = []
  const add = (rule, node, message) => {
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
    found.push({ rule, file: rel, line: line + 1, message })
  }

  // nomes locais que apontam para o módulo process (import process from 'node:process', const p = process)
  const processAliases = new Set(['process'])

  function isProcessExpr(node) {
    if (ts.isIdentifier(node)) return processAliases.has(node.text)
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'process') {
      return ts.isIdentifier(node.expression) && ['globalThis', 'global', 'window', 'self'].includes(node.expression.text)
    }
    if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
      return node.argumentExpression.text === 'process'
    }
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)) {
      return isProcessExpr(node.expression)
    }
    return false
  }

  function visit(node) {
    if (envRule === 'process') {
      // import process from 'process' / import { env } from 'node:process' / require('process')
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const mod = node.moduleSpecifier.text
        if (mod === 'process' || mod === 'node:process') {
          const clause = node.importClause
          if (clause?.name) processAliases.add(clause.name.text)
          const nb = clause?.namedBindings
          if (nb && ts.isNamespaceImport(nb)) processAliases.add(nb.name.text)
          if (nb && ts.isNamedImports(nb)) {
            for (const el of nb.elements) {
              if ((el.propertyName ?? el.name).text === 'env') add('G5', el, `import de env de '${mod}' fora de api/src/config/`)
            }
          }
        }
      }
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'require') {
        const [arg] = node.arguments
        if (arg && ts.isStringLiteralLike(arg) && (arg.text === 'process' || arg.text === 'node:process')) {
          add('G5', node, `require('${arg.text}') fora de api/src/config/`)
        }
      }
      // process.env / process['env'] / globalThis.process.env
      if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) && isProcessExpr(node.expression)) {
        const name = propName(node)
        if (name === 'env' || name === '<dinâmico>') add('G5', node, 'process.env fora de api/src/config/')
      }
      // const { env } = process  /  const p = process
      if (ts.isVariableDeclaration(node) && node.initializer && isProcessExpr(node.initializer)) {
        if (bindingHasEnv(node.name)) add('G5', node, 'desestruturação de env a partir de process fora de api/src/config/')
        else if (ts.isIdentifier(node.name)) processAliases.add(node.name.text)
      }
    }

    if (envRule === 'meta' && ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword) {
      const parent = node.parent
      const name = propName(parent)
      if (name !== undefined && parent.expression === node) {
        if (!META_OK.has(name)) add('G5', node, `import.meta.${name} fora de web/src/config/`)
      } else if (ts.isVariableDeclaration(parent) && bindingHasEnv(parent.name)) {
        add('G5', node, 'desestruturação de env a partir de import.meta fora de web/src/config/')
      } else if (!(ts.isCallExpression(parent) && parent.expression === node)) {
        add('G5', node, 'import.meta usado como valor fora de web/src/config/ (pode vazar import.meta.env)')
      }
    }

    if (fixedRule && (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node))) {
      if (FIXED_ADDRESS.test(node.text)) add('G12', node, `endereço fixo "${node.text.slice(0, 60)}" fora de config/`)
    }

    ts.forEachChild(node, visit)
  }
  visit(sf)
  return found
}

const targets = [
  { dir: 'api/src', configDir: 'api/src/config/', envRule: 'process' },
  { dir: 'web/src', configDir: 'web/src/config/', envRule: 'meta' },
]

const violations = []
for (const t of targets) {
  for (const abs of walk(path.join(ROOT, t.dir))) {
    const rel = path.relative(ROOT, abs).split(path.sep).join('/')
    const inConfig = rel.startsWith(t.configDir)
    violations.push(...checkFile(abs, rel, { envRule: inConfig ? null : t.envRule, fixedRule: !inConfig }))
  }
}
process.stdout.write(JSON.stringify(violations))
