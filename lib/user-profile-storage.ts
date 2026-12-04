import { prisma } from '@/lib/prisma'

let ready: Promise<void> | null = null

// User administration already stores display names in this legacy table.
// Retaining it preserves existing names without creating any chat structures.
export function ensureUserProfileStorage() {
  if (!ready) {
    ready = prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "InternalChatProfile" (
      "userId" TEXT NOT NULL,
      "businessId" TEXT NOT NULL,
      "displayName" TEXT NOT NULL,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "InternalChatProfile_pkey" PRIMARY KEY ("userId"),
      CONSTRAINT "InternalChatProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT "InternalChatProfile_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE
    )`).then(async () => {
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "InternalChatProfile_business_idx" ON "InternalChatProfile"("businessId")`)
    }).catch((error) => { ready = null; throw error })
  }
  return ready
}
