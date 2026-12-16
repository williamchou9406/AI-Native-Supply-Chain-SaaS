import dotenv from 'dotenv'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.resolve(__dirname, '../../../.env') })

export const config = {
  dbDriver: (process.env.DB_DRIVER || 'sqlite') as 'sqlite' | 'postgres',
  databaseUrl: process.env.DATABASE_URL || 'file:./dev.db',
  jwtSecret: process.env.JWT_SECRET || 'dev-secret-change-in-production',
  aiMode: (process.env.AI_MODE || 'mock') as 'mock' | 'real',
  aiEndpoint: process.env.AI_ENDPOINT || '',
  aiApiKey: process.env.AI_API_KEY || '',
  apiPort: Number(process.env.API_PORT || 3001),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
}
