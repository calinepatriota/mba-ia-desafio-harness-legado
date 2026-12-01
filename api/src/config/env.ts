import { z } from 'zod'

// Único lugar da API que lê process.env (G5). Os padrões abaixo reproduzem o
// comportamento de antes; o `npm run up` grava em api/.env os valores da cópia.
const schema = z.object({
  DATABASE_URL: z.string().default(''),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  JWT_SECRET: z.string().min(1).default('dev-secret'),
  AI_MODE: z.string().default('fake'),
  OPENAI_API_KEY: z.string().optional(),
  UPLOAD_DIR: z.string().min(1).default('/tmp/balcao/uploads'),
  CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  TRIAGE_INTERVAL_MS: z.coerce.number().int().positive().default(2000),
})

const parsed = schema.parse(process.env)

export const env = {
  ...parsed,
  // Lista separada por vírgula: o front da cópia em localhost e em 127.0.0.1.
  corsOrigins: parsed.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean),
}

export function databaseUrl() {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL não definida (rode npm run up ou preencha api/.env)')
  return env.DATABASE_URL
}
