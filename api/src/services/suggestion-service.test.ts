import { describe, expect, it } from 'vitest'
import { AppError } from '../domain/errors'
import { CurrentUser, Ticket, User } from '../domain/ticket'
import { SuggestionService } from './suggestion-service'

const ticket: Ticket = {
  id: 't1',
  title: 'Não consigo pagar',
  description: 'O boleto vem com valor errado',
  status: 'open',
  category: null,
  priority: null,
  triageStatus: 'pending',
  customerId: 'c1',
  assigneeId: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
}

const maria: User = {
  id: 'c1',
  name: 'Maria',
  email: 'maria@x.com',
  passwordHash: 'hash',
  role: 'customer',
  createdAt: new Date('2026-01-01T00:00:00Z'),
}

type SuggestInput = { customerName: string; title: string; description: string }

function setup(options: { customer?: User | null; getById?: (user: CurrentUser, id: string) => Promise<Ticket> } = {}) {
  const calls = { getById: [] as Array<[CurrentUser, string]>, findById: [] as string[], suggest: [] as SuggestInput[] }
  const service = new SuggestionService(
    {
      getById: async (user, id) => {
        calls.getById.push([user, id])
        return options.getById ? options.getById(user, id) : ticket
      },
    },
    {
      findById: async (id) => {
        calls.findById.push(id)
        return options.customer === undefined ? maria : options.customer
      },
    },
    async (input) => {
      calls.suggest.push(input)
      return `Olá, ${input.customerName}!`
    },
  )
  return { service, calls }
}

describe('SuggestionService', () => {
  it('recusa cliente com 403 forbidden sem consultar o chamado', async () => {
    const { service, calls } = setup()
    const err = await service.suggest({ id: 'c1', role: 'customer' }, 't1').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(AppError)
    expect(err).toMatchObject({ status: 403, code: 'forbidden' })
    expect(calls.getById).toEqual([])
    expect(calls.suggest).toEqual([])
  })

  it.each(['agent', 'admin'] as const)('gera sugestão para %s com nome, título e descrição do chamado', async (role) => {
    const { service, calls } = setup()
    const user: CurrentUser = { id: 'a1', role }
    expect(await service.suggest(user, 't1')).toBe('Olá, Maria!')
    expect(calls.getById).toEqual([[user, 't1']])
    expect(calls.findById).toEqual(['c1'])
    expect(calls.suggest).toEqual([
      { customerName: 'Maria', title: 'Não consigo pagar', description: 'O boleto vem com valor errado' },
    ])
  })

  it('usa "cliente" quando o autor do chamado não existe mais', async () => {
    const { service, calls } = setup({ customer: null })
    expect(await service.suggest({ id: 'a1', role: 'agent' }, 't1')).toBe('Olá, cliente!')
    expect(calls.suggest[0].customerName).toBe('cliente')
  })

  it('propaga o erro do chamado não encontrado sem pedir sugestão', async () => {
    const notFound = new AppError(404, 'not_found', 'Chamado não encontrado')
    const { service, calls } = setup({
      getById: async () => {
        throw notFound
      },
    })
    await expect(service.suggest({ id: 'a1', role: 'agent' }, 'nao-existe')).rejects.toBe(notFound)
    expect(calls.findById).toEqual([])
    expect(calls.suggest).toEqual([])
  })
})
