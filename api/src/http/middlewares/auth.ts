import { NextFunction, Request, Response } from 'express'
import jwt from 'jsonwebtoken'
import { AppError } from '../../domain/errors'
import { CurrentUser, Role } from '../../domain/ticket'

const users = new WeakMap<Request, CurrentUser>()

export function createAuth(secret: string) {
  function signToken(user: { id: string; role: string }) {
    return jwt.sign({ sub: user.id, role: user.role }, secret, { expiresIn: '8h' })
  }

  function requireAuth(req: Request, res: Response, next: NextFunction) {
    const header = req.headers.authorization
    if (!header || !header.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'unauthorized', message: 'Token ausente' })
    }
    try {
      const payload = jwt.verify(header.slice(7), secret) as jwt.JwtPayload
      users.set(req, { id: String(payload.sub), role: payload.role as Role })
      next()
    } catch {
      return res.status(401).json({ error: 'unauthorized', message: 'Token inválido' })
    }
  }

  return { signToken, requireAuth }
}

export type Auth = ReturnType<typeof createAuth>

export function currentUser(req: Request): CurrentUser {
  const user = users.get(req)
  if (!user) throw new AppError(401, 'unauthorized', 'Token ausente')
  return user
}

export function requireRole(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = users.get(req)
    if (!user || !roles.includes(user.role)) {
      return res.status(403).json({ error: 'forbidden', message: 'Sem permissão' })
    }
    next()
  }
}
