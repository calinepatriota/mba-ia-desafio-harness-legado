import { Router } from 'express'
import { asyncHandler } from '../errors'
import { Auth, requireRole } from '../middlewares/auth'
import type { StatsService } from '../../services/stats-service'

export default function statsRoutes(stats: StatsService, auth: Auth) {
  const router = Router()

  router.get(
    '/',
    auth.requireAuth,
    requireRole('admin'),
    asyncHandler(async (_req, res) => {
      res.json(await stats.summary())
    }),
  )

  return router
}
