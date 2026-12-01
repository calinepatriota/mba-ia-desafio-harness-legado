// Único lugar do front que lê import.meta.env (G5).
// O `npm run up` grava VITE_API_URL em web/.env.local com a API desta cópia.
export const API_URL: string = import.meta.env.VITE_API_URL || 'http://localhost:4000'
