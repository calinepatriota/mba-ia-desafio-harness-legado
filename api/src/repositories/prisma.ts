import { PrismaClient } from '@prisma/client'
import { databaseUrl, env } from '../config/env'

// Única conexão com o banco da API e do worker (G11).
export const prisma = new PrismaClient({
  datasources: { db: { url: databaseUrl() } },
  log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
})
