// Regras de dependência e arquitetura (G4, G6, G7, G8, G9 e G11).
// tsPreCompilationDeps: true faz o depcruise enxergar imports só de tipo
// (`import type`), que o TypeScript apaga na compilação. Sem isso, G6 e G8
// deixariam passar `import type { Request } from 'express'`.
// Cada regra casa tanto o caminho resolvido (node_modules/...) quanto o
// especificador cru, para o caso de o pacote não estar instalado.
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'G4',
      comment: 'api/src/http/ não importa @prisma/client nem api/src/repositories/: rota fala com serviço.',
      severity: 'error',
      from: { path: '^api/src/http/' },
      to: { path: ['^api/src/repositories/', '(^|node_modules/)(@prisma/client|\\.prisma/client)(/|$)'] },
    },
    {
      name: 'G6',
      comment: 'api/src/services/ não conhece Express, multer nem api/src/http/ (nem por import de tipo).',
      severity: 'error',
      from: { path: '^api/src/services/' },
      to: {
        path: ['^api/src/http/', '(^|node_modules/)(@types/)?(express|express-serve-static-core|multer)(/|$)'],
      },
    },
    {
      name: 'G7',
      comment: 'O pacote openai só é importado em api/src/integrations/.',
      severity: 'error',
      from: { pathNot: '^api/src/integrations/' },
      to: { path: '(^|node_modules/)openai(/|$)' },
    },
    {
      name: 'G8',
      comment: 'Nada em web/ importa arquivos de api/ (nem por import de tipo).',
      severity: 'error',
      from: { path: '^web/' },
      to: { path: '^api/' },
    },
    {
      name: 'G9',
      comment: 'Sem import circular em api/src/ e web/src/.',
      severity: 'error',
      from: { path: '^(api|web)/src/' },
      to: { circular: true },
    },
    {
      name: 'G11',
      comment:
        'Regra própria: @prisma/client só em api/src/repositories/. O worker abria o próprio PrismaClient lendo process.env; ' +
        'todo acesso ao banco passa pelos repositórios.',
      severity: 'error',
      from: { path: '^api/src/', pathNot: '^api/src/repositories/' },
      to: { path: '(^|node_modules/)(@prisma/client|\\.prisma/client)(/|$)' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)dist/' },
    tsPreCompilationDeps: true,
    detectJSDocImports: true,
    moduleSystems: ['es6', 'cjs', 'tsd', 'amd'],
    enhancedResolveOptions: {
      extensions: ['.ts', '.tsx', '.d.ts', '.mts', '.cts', '.js', '.mjs', '.cjs', '.jsx', '.json'],
    },
  },
}
