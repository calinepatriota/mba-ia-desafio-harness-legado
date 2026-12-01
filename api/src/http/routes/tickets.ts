import { Router } from 'express'
import multer from 'multer'
import { asyncHandler } from '../errors'
import { Auth, currentUser } from '../middlewares/auth'
import type { Services } from '../types'
import { ReplyWithAuthor, Ticket } from '../../domain/ticket'

function toTicketJson(t: Ticket) {
  return {
    id: t.id,
    title: t.title,
    description: t.description,
    status: t.status,
    category: t.category,
    priority: t.priority,
    triageStatus: t.triageStatus,
    customerId: t.customerId,
    assigneeId: t.assigneeId,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  }
}

function toReplyJson(r: ReplyWithAuthor) {
  return {
    id: r.id,
    ticketId: r.ticketId,
    authorId: r.authorId,
    body: r.body,
    createdAt: r.createdAt.toISOString(),
    author: r.author,
  }
}

export default function ticketRoutes(services: Services, auth: Auth) {
  const { tickets, attachments, suggestions } = services
  const router = Router()
  const upload = multer({ storage: multer.memoryStorage() })

  router.use(auth.requireAuth)

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const result = await tickets.list(currentUser(req), { status: req.query.status, page: req.query.page })
      res.json({ ...result, items: result.items.map(toTicketJson) })
    }),
  )

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const ticket = await tickets.create(currentUser(req), req.body)
      res.status(201).json(toTicketJson(ticket))
    }),
  )

  router.get(
    '/:id',
    asyncHandler(async (req, res) => {
      const ticket = await tickets.getDetails(currentUser(req), req.params.id)
      res.json({
        ...toTicketJson(ticket),
        replies: ticket.replies.map(toReplyJson),
        attachments: ticket.attachments,
      })
    }),
  )

  router.post(
    '/:id/assign',
    asyncHandler(async (req, res) => {
      res.json(toTicketJson(await tickets.assign(currentUser(req), req.params.id)))
    }),
  )

  router.post(
    '/:id/resolve',
    asyncHandler(async (req, res) => {
      res.json(toTicketJson(await tickets.resolve(currentUser(req), req.params.id)))
    }),
  )

  router.post(
    '/:id/replies',
    asyncHandler(async (req, res) => {
      const reply = await tickets.addReply(currentUser(req), req.params.id, req.body)
      res.status(201).json(toReplyJson(reply))
    }),
  )

  router.post(
    '/:id/attachments',
    upload.single('file'),
    asyncHandler(async (req, res) => {
      const attachment = await attachments.upload(currentUser(req), req.params.id, req.file)
      res.status(201).json(attachment)
    }),
  )

  router.post(
    '/:id/suggest-reply',
    asyncHandler(async (req, res) => {
      const suggestion = await suggestions.suggest(currentUser(req), req.params.id)
      res.json({ suggestion })
    }),
  )

  return router
}
