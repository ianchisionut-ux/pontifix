import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { ensureFormStorage } from '@/lib/ensure-form-storage'

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  const businessId = (session as any)?.businessId as string | undefined
  if (!businessId) return NextResponse.json({ error: 'Neautorizat.' }, { status: 401 })
  if ((session as any)?.role === 'STAFF') return NextResponse.json({ error: 'Cont cu acces doar pentru vizualizare.' }, { status: 403 })
  await ensureFormStorage(businessId)
  const { id } = await params
  const [deleted] = await prisma.$queryRaw<Array<{ category: string | null }>>`
    DELETE FROM "FormSubmission" AS submission
    WHERE submission."id"=${id} AND submission."businessId"=${businessId}
    RETURNING (
      SELECT template."category" FROM "FormTemplate" AS template
      WHERE template."id"=submission."formTemplateId" AND template."businessId"=submission."businessId"
    ) AS "category"
  `
  if (!deleted) return NextResponse.json({ error: 'Completarea nu există.' }, { status: 404 })
  revalidatePath(deleted.category === 'RECEPTIE' ? '/dashboard/bransamente' : '/dashboard/formulare')
  return NextResponse.json({ success: true })
}
