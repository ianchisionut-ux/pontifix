import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { ensureFormStorage } from '@/lib/ensure-form-storage'
import { ensureConnectionReceptionStorage } from '@/lib/connection-reception-storage'

const field = z.object({
  id: z.string().min(1).max(100), label: z.string().max(180), page: z.number().int().min(1).max(50),
  x: z.number().min(0).max(1), y: z.number().min(0).max(1), width: z.number().min(.01).max(1),
  height: z.number().min(.01).max(1), fontSize: z.number().min(6).max(40), multiline: z.boolean().optional(), bold: z.boolean().optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  binding: z.string().max(150).optional(), defaultValue: z.string().max(4000).optional(),
})
const stamp = z.object({
  id: z.string().min(1).max(100), stampKey: z.enum(['s1-elmont-stamp', 's2-signature', 's3-signature', 's4-elmont-signed', 's5-verificator-stamp', 'beneficiary-signature']),
  page: z.number().int().min(1).max(100), x: z.number().min(0).max(1), y: z.number().min(0).max(1),
  width: z.number().min(.01).max(1), height: z.number().min(.01).max(1), rotation: z.number().min(-360).max(360),
})
const schema = z.object({
  id: z.string().uuid().optional(), formTemplateId: z.string().min(1).max(300),
  title: z.string().trim().min(2).max(180), sourceType: z.string().max(30).nullable().optional(),
  sourceId: z.string().max(200).nullable().optional(),
  values: z.record(z.string(), z.string().max(10000)), fieldSchema: z.array(field).max(250), stampSchema: z.array(stamp).max(250).default([]),
})

export async function POST(request: NextRequest) {
  const session = await auth()
  const businessId = (session as any)?.businessId as string | undefined
  if (!businessId) return NextResponse.json({ error: 'Neautorizat.' }, { status: 401 })
  if ((session as any)?.role === 'STAFF') return NextResponse.json({ error: 'Cont cu acces doar pentru vizualizare.' }, { status: 403 })
  const parsed = schema.safeParse(await request.json())
  if (!parsed.success) return NextResponse.json({ error: 'Datele cererii sunt invalide.' }, { status: 400 })
  await ensureFormStorage(businessId)
  const [template] = await prisma.$queryRaw<Array<{ category: string; deletedAt: Date | null }>>`SELECT "category", "deletedAt" FROM "FormTemplate" WHERE "id"=${parsed.data.formTemplateId} AND "businessId"=${businessId} LIMIT 1`
  if (!template) return NextResponse.json({ error: 'Model inexistent.' }, { status: 404 })
  if (template.deletedAt && !parsed.data.id) return NextResponse.json({ error: 'Șablonul a fost șters. Se pot modifica doar completările existente.' }, { status: 410 })
  if (parsed.data.sourceType === 'RECEPTION') {
    if (template.category !== 'RECEPTIE' || !parsed.data.sourceId) {
      return NextResponse.json({ error: 'Alege o poziție din registrul de recepții.' }, { status: 400 })
    }
    await ensureConnectionReceptionStorage(businessId)
    const [reference] = await prisma.$queryRaw<Array<{ available: boolean }>>`
      SELECT EXISTS (
        SELECT 1 FROM "ConnectionReception" WHERE "id"=${parsed.data.sourceId} AND "businessId"=${businessId}
      ) OR EXISTS (
        SELECT 1 FROM "FormSubmission"
        WHERE "id"=${parsed.data.id ?? ''} AND "businessId"=${businessId}
          AND "formTemplateId"=${parsed.data.formTemplateId}
          AND "sourceType"='RECEPTION' AND "sourceId"=${parsed.data.sourceId}
      ) AS "available"
    `
    if (!reference?.available) return NextResponse.json({ error: 'Poziția nu există în registrul de recepții.' }, { status: 404 })
  }
  if (template.category === 'DEER') {
    const sourceId = parsed.data.sourceId || ''
    if (parsed.data.sourceType === 'CONNECTION') {
      const rows = await prisma.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "ConnectionCase" WHERE "id"=${sourceId} AND "businessId"=${businessId} LIMIT 1`
      if (!rows.length) return NextResponse.json({ error: 'Branșament inexistent.' }, { status: 404 })
    } else if (parsed.data.sourceType === 'PROJECT') {
      const project = await prisma.project.findFirst({ where: { id: sourceId, businessId }, select: { id: true } })
      if (!project) return NextResponse.json({ error: 'Proiect inexistent.' }, { status: 404 })
    } else return NextResponse.json({ error: 'Alege un branșament sau proiect.' }, { status: 400 })
  }
  const id = parsed.data.id || crypto.randomUUID()
  if (parsed.data.id) {
    const changed = Number(await prisma.$executeRaw`UPDATE "FormSubmission" SET "title"=${parsed.data.title}, "sourceType"=${parsed.data.sourceType || null}, "sourceId"=${parsed.data.sourceId || null}, "values"=${JSON.stringify(parsed.data.values)}::jsonb, "fieldSchema"=${JSON.stringify(parsed.data.fieldSchema)}::jsonb, "stampSchema"=${JSON.stringify(parsed.data.stampSchema)}::jsonb, "updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${id} AND "businessId"=${businessId} AND "formTemplateId"=${parsed.data.formTemplateId}`)
    if (!changed) return NextResponse.json({ error: 'Completarea nu există.' }, { status: 404 })
  } else {
    await prisma.$executeRaw`INSERT INTO "FormSubmission" ("id","businessId","formTemplateId","title","sourceType","sourceId","values","fieldSchema","stampSchema") VALUES (${id},${businessId},${parsed.data.formTemplateId},${parsed.data.title},${parsed.data.sourceType || null},${parsed.data.sourceId || null},${JSON.stringify(parsed.data.values)}::jsonb,${JSON.stringify(parsed.data.fieldSchema)}::jsonb,${JSON.stringify(parsed.data.stampSchema)}::jsonb)`
  }
  revalidatePath(template.category === 'RECEPTIE' ? '/dashboard/bransamente' : '/dashboard/formulare')
  return NextResponse.json({ id })
}
