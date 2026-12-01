// Raiz de composição: liga repositórios, integrações e serviços.
// É o único lugar (além do worker) que junta essas camadas; http/ recebe tudo pronto.
import { env } from './config/env'
import { attachmentRepository } from './repositories/attachment-repository'
import { healthRepository } from './repositories/health-repository'
import { replyRepository } from './repositories/reply-repository'
import { ticketRepository } from './repositories/ticket-repository'
import { userRepository } from './repositories/user-repository'
import { suggestReply } from './integrations/ai-client'
import { AttachmentService } from './services/attachment-service'
import { AuthService } from './services/auth-service'
import { HealthService } from './services/health-service'
import { StatsService } from './services/stats-service'
import { SuggestionService } from './services/suggestion-service'
import { TicketService } from './services/ticket-service'

export function buildServices() {
  const tickets = new TicketService(ticketRepository, replyRepository)
  return {
    auth: new AuthService(userRepository),
    tickets,
    attachments: new AttachmentService(attachmentRepository, tickets, env.UPLOAD_DIR),
    stats: new StatsService(ticketRepository),
    health: new HealthService(healthRepository),
    suggestions: new SuggestionService(tickets, userRepository, suggestReply),
  }
}
