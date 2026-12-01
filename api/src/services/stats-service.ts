import type { TicketStatsRepository } from '../repositories/ticket-repository'
import { CountRow } from '../domain/ticket'

function fill<K extends string>(initial: Record<string, number>, rows: CountRow<K>[]) {
  const result = { ...initial }
  for (const row of rows) result[row.key || 'untriaged'] = row.count
  return result
}

export class StatsService {
  constructor(private tickets: TicketStatsRepository) {}

  async summary() {
    const counts = await this.tickets.counts()
    return {
      byStatus: fill({ open: 0, in_progress: 0, resolved: 0 }, counts.byStatus),
      byCategory: fill({ billing: 0, technical: 0, account: 0, other: 0, untriaged: 0 }, counts.byCategory),
      byPriority: fill({ low: 0, medium: 0, high: 0, urgent: 0, untriaged: 0 }, counts.byPriority),
    }
  }
}
