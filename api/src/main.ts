import { env } from './config/env'
import { buildServices } from './container'
import { createApp } from './http/app'

const app = createApp({ corsOrigins: env.corsOrigins, jwtSecret: env.JWT_SECRET, services: buildServices() })

app.listen(env.PORT, () => {
  console.log(`API rodando na porta ${env.PORT}`)
})
