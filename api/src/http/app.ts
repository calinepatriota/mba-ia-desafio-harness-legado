import express from 'express'
import cors from 'cors'
import healthRoutes from './routes/health'
import authRoutes from './routes/auth'
import ticketRoutes from './routes/tickets'
import attachmentRoutes from './routes/attachments'
import statsRoutes from './routes/stats'
import { errorHandler, notFoundHandler } from './errors'
import { createAuth } from './middlewares/auth'
import type { AppDeps } from './types'

// A API recebe serviços prontos (montados em src/container.ts): http/ não conhece
// repositórios nem Prisma (G4) e não lê ambiente (G5).
export function createApp({ corsOrigins, jwtSecret, services }: AppDeps) {
  const app = express()
  const auth = createAuth(jwtSecret)

  app.use(cors({ origin: corsOrigins }))
  app.use(express.json())

  app.use('/api/health', healthRoutes(services.health))
  app.use('/api/auth', authRoutes(services.auth, auth))
  app.use('/api/tickets', ticketRoutes(services, auth))
  app.use('/api/attachments', attachmentRoutes(services.attachments, auth))
  app.use('/api/stats', statsRoutes(services.stats, auth))

  app.use(notFoundHandler)
  app.use(errorHandler)
  return app
}
