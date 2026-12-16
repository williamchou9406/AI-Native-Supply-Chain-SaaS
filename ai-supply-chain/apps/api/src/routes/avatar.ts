import { Router } from 'express'
import { z } from 'zod'
import { ok, fail } from '../http'
import { authMiddleware } from '../middleware/auth'
import { generateAvatar, getAvatar, saveAvatar } from '../modules/avatar/avatarService'
import { suggestAvatarName } from '../modules/avatar/nameGenerator'
import { audit } from '../modules/audit/auditService'

export const avatarRouter = Router()
avatarRouter.use(authMiddleware)

const configSchema = z.object({
  name: z.string().min(1).max(20),
  presetId: z.string().min(1).max(40),
  assetType: z.enum(['glb', 'vrm']),
  primaryColor: z.string(), accentColor: z.string(), hairColor: z.string(), outfitColor: z.string(),
  accessory: z.enum(['badge', 'glowRing', 'headset', 'none']),
  expressionSet: z.array(z.string()).max(12),
  voiceEnabled: z.boolean(),
  persona: z.enum(['professional', 'warm', 'playful', 'witty']).optional().default('playful'),
})

avatarRouter.get('/config', async (req, res) => {
  const config = await getAvatar(req.user!.tenantId, req.user!.id)
  ok(res, { config })
})

avatarRouter.put('/config', async (req, res) => {
  const parsed = configSchema.safeParse(req.body)
  if (!parsed.success) { fail(res, 400, parsed.error.issues[0].message); return }
  const config = await saveAvatar(req.user!.tenantId, req.user!.id, parsed.data)
  await audit(req.user!, 'avatar.save', config.presetId)
  ok(res, { config })
})

avatarRouter.post('/generate', async (req, res) => {
  const parsed = z.object({ style: z.enum(['tech', 'nature', 'warm']), tone: z.enum(['calm', 'lively', 'professional']), nameHint: z.string().optional() }).safeParse(req.body)
  if (!parsed.success) { fail(res, 400, parsed.error.issues[0].message); return }
  ok(res, { config: generateAvatar(parsed.data), suggestedName: suggestAvatarName(parsed.data) })
})
