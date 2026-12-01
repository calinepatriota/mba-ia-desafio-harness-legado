import { Prisma, PrismaClient, Role } from '@prisma/client'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

// Idempotente: pode rodar a cada `npm run up` sem duplicar nada nem falhar.
// Contas: upsert por e-mail (a senha volta a ser a da seed). Chamados de exemplo:
// criados só se o cliente da seed ainda não tem um chamado com aquele título.
async function upsertUser(name: string, email: string, password: string, role: Role) {
  const passwordHash = await bcrypt.hash(password, 10)
  return prisma.user.upsert({
    where: { email },
    update: { passwordHash, role },
    create: { name, email, passwordHash, role },
  })
}

async function ensureTicket(customerId: string, data: Omit<Prisma.TicketUncheckedCreateInput, 'customerId'>) {
  const existing = await prisma.ticket.findFirst({ where: { customerId, title: data.title } })
  if (!existing) await prisma.ticket.create({ data: { ...data, customerId } })
}

async function main() {
  const admin = await upsertUser('Admin', 'admin@balcao.dev', 'Admin@123', 'admin')
  const agent = await upsertUser('Ana Atendente', 'agente@balcao.dev', 'Agente@123', 'agent')
  const customer = await upsertUser('Carlos Cliente', 'cliente@balcao.dev', 'Cliente@123', 'customer')

  await ensureTicket(customer.id, {
    title: 'Não consigo emitir a segunda via do boleto',
    description: 'Quando clico em segunda via aparece uma tela em branco. Preciso pagar até sexta.',
  })

  await ensureTicket(customer.id, {
    title: 'Erro ao salvar o perfil',
    description: 'Ao alterar o telefone no perfil aparece a mensagem "erro inesperado".',
    status: 'in_progress',
    category: 'technical',
    priority: 'medium',
    triageStatus: 'done',
    assigneeId: agent.id,
    replies: {
      create: [{ authorId: agent.id, body: 'Oi, Carlos! Já estamos olhando o problema.' }],
    },
  })

  await ensureTicket(customer.id, {
    title: 'Dúvida sobre troca de senha',
    description: 'Qual o tamanho mínimo de senha que o sistema aceita?',
    status: 'resolved',
    category: 'account',
    priority: 'low',
    triageStatus: 'done',
    assigneeId: agent.id,
    replies: {
      create: [
        { authorId: agent.id, body: 'A senha precisa ter pelo menos 8 caracteres.' },
        { authorId: customer.id, body: 'Obrigado!' },
      ],
    },
  })

  console.log(`seed ok: ${admin.email}, ${agent.email}, ${customer.email}`)
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
