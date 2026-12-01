import { describe, expect, it } from 'vitest'
import { TriageService } from './triage-service'
import { Ticket } from '../domain/ticket'
import type { TicketUpdate } from '../repositories/ticket-repository'

function ticket(id: string, title: string): Ticket {
  const now = new Date()
  return {
    id,
    title,
    description: 'descrição qualquer',
    status: 'open',
    category: null,
    priority: null,
    triageStatus: 'pending',
    customerId: 'c1',
    assigneeId: null,
    createdAt: now,
    updatedAt: now,
  }
}

describe('TriageService', () => {
  it('marca done com a classificação e failed quando a IA falha', async () => {
    const updates: Record<string, TicketUpdate> = {}
    const repo = {
      findPendingTriage: async () => [ticket('t1', 'Fatura'), ticket('t2', 'quebra')],
      update: async (id: string, data: TicketUpdate) => {
        updates[id] = data
        return ticket(id, '')
      },
    }
    const service = new TriageService(repo, async (t) => {
      if (t.title === 'quebra') throw new Error('falhou')
      return { category: 'billing', priority: 'high' }
    })
    await service.runOnce()
    expect(updates).toEqual({
      t1: { category: 'billing', priority: 'high', triageStatus: 'done' },
      t2: { triageStatus: 'failed' },
    })
  })
})
