import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { ensureQuoteStorage } from '@/lib/ensure-quote-storage'
import { ensureMessageStorage } from '@/lib/ensure-message-storage'
import { DATR_EMAIL_FILENAME_PATTERN, DEER_DOCUMENT_IGNORED } from '@/lib/deer-borderou-shared'

export const dynamic = 'force-dynamic'

export async function GET() {
  const session = await auth()
  const businessId = (session as any)?.businessId as string | undefined
  const userId = (session as any)?.userId as string | undefined
  if (!businessId || !userId) return NextResponse.json({ error: 'Neautorizat.' }, { status: 401 })
  const canSeeDeer = (session as any)?.role === 'SUPER_ADMIN'
  if (canSeeDeer) {
    const { ensureDeerBorderouStorage } = await import('@/lib/deer-borderou')
    await ensureDeerBorderouStorage()
  }
  async function readCounts() {
    if (!canSeeDeer) return prisma.$queryRaw<Array<{ offers: bigint; messages: bigint; deer: bigint }>>`
      SELECT
        (SELECT COUNT(*) FROM "QuoteRequest" WHERE "status"='NEW' AND ("businessId"=${businessId} OR "businessId" IS NULL))::bigint AS "offers",
        (SELECT COUNT(*) FROM "CustomerMessage" WHERE "status"='NEW' AND ("businessId"=${businessId} OR "businessId" IS NULL))::bigint AS "messages",
        0::bigint AS "deer"
    `
    return prisma.$queryRaw<Array<{ offers: bigint; messages: bigint; deer: bigint }>>`
      SELECT
        (SELECT COUNT(*) FROM "QuoteRequest" WHERE "status"='NEW' AND ("businessId"=${businessId} OR "businessId" IS NULL))::bigint AS "offers",
        (SELECT COUNT(*) FROM "CustomerMessage" WHERE "status"='NEW' AND ("businessId"=${businessId} OR "businessId" IS NULL))::bigint AS "messages",
        (SELECT COUNT(*) FROM "DeerBorderou" WHERE "businessId"=${businessId} AND "source"='EMAIL' AND "notificationStatus" NOT IN ('READ', ${DEER_DOCUMENT_IGNORED})
          AND "documentName" !~* ${DATR_EMAIL_FILENAME_PATTERN})::bigint AS "deer"
    `
  }

  let rows: Array<{ offers: bigint; messages: bigint; deer: bigint }>
  try {
    rows = await readCounts()
  } catch (error) {
    const details = error as { code?: string; meta?: { code?: string } }
    if (details.code !== 'P2010' && details.code !== '42P01' && details.meta?.code !== '42P01') throw error
    await Promise.all([ensureQuoteStorage(), ensureMessageStorage()])
    rows = await readCounts()
  }
  return NextResponse.json({
    needsOperatorCount: Number(rows[0]?.messages || 0),
    unseenConfirmationsCount: 0,
    newOffersCount: Number(rows[0]?.offers || 0),
    deerDocumentsCount: canSeeDeer ? Number(rows[0]?.deer || 0) : 0,
  })
}
