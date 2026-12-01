import type { AuthService } from '../services/auth-service'
import type { TicketService } from '../services/ticket-service'
import type { AttachmentService } from '../services/attachment-service'
import type { StatsService } from '../services/stats-service'
import type { HealthService } from '../services/health-service'
import type { SuggestionService } from '../services/suggestion-service'

// Tipos compartilhados entre app.ts e as rotas. Ficam aqui (e não em app.ts)
// para que as rotas não importem app.ts, o que criaria ciclo (G9).
export type Services = {
  auth: AuthService
  tickets: TicketService
  attachments: AttachmentService
  stats: StatsService
  health: HealthService
  suggestions: SuggestionService
}

export type AppDeps = {
  corsOrigins: string[]
  jwtSecret: string
  services: Services
}
