import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HealthRepository } from '../repositories/health-repository'
import { HealthService } from './health-service'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('HealthService', () => {
  it('responde true quando o banco responde ao ping', async () => {
    let pings = 0
    const repository: HealthRepository = {
      pingDatabase: async () => {
        pings++
      },
    }
    expect(await new HealthService(repository).databaseIsUp()).toBe(true)
    expect(pings).toBe(1)
  })

  it('responde false e registra o erro quando o ping falha', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const failure = new Error('conexão recusada')
    const repository: HealthRepository = {
      pingDatabase: async () => {
        throw failure
      },
    }
    expect(await new HealthService(repository).databaseIsUp()).toBe(false)
    expect(log).toHaveBeenCalledWith('health: banco fora', failure)
  })
})
