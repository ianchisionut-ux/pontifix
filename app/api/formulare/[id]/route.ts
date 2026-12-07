import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { ensureFormStorage } from '@/lib/ensure-form-storage'

const fieldSchema = z.array(z.object({
  id: z.string().min(1).max(100), label: z.string().max(180), page: z.number().int().min(1).max(50),
  x: z.number().min(0).max(1), y: z.number().min(0).max(1), width: z.number().min(.01).max(1),
  height: z.number().min(.01).max(1), fontSize: z.number().min(6).max(40), multiline: z.boolean().optional(), bold: z.boolean().optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  binding: z.string().max(150).optional(), defaultValue: z.string().max(4000).optional(),
})).max(250)
const stampSchema = z.array(z.object({
  id: z.string().min(1).max(100), stampKey: z.string().min(1).max(80), page: z.number().int().min(1).max(100),
  x: z.number().min(0).max(1), y: z.number().min(0).max(1), width: z.number().min(.01).max(1),
  height: z.number().min(.01).max(1), rotation: z.number().min(-360).max(360),
})).max(250)
const schema = z.object({
  title: z.string().trim().min(2).max(180).optional(),
  documentPathname: z.string().trim().min(2).max(1000).optional(),
  documentName: z.string().trim().min(1).max(255).optional(),
  fieldSchema: fieldSchema.optional(),
  stampSchema: stampSchema.optional(),
}).refine((data) => data.title !== undefined || data.fieldSchema !== undefined || data.stampSchema !== undefined || (!!data.documentPathname && !!data.documentName))

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  const businessId = (session as any)?.businessId as string | undefined
  if (!businessId) return NextResponse.json({ error: 'Neautorizat.' }, { status: 401 })
  if ((session as any)?.role !== 'SUPER_ADMIN') return NextResponse.json({ error: 'Doar Super Adminul poate modifica modelele.' }, { status: 403 })
  const parsed = schema.safeParse(await request.json())
  if (!parsed.success) return NextResponse.json({ error: 'Datele modelului sunt invalide.' }, { status: 400 })
  await ensureFormStorage(businessId)
  const { id } = await params
  const [template] = await prisma.$queryRaw<Array<{ category: string }>>`SELECT "category" FROM "FormTemplate" WHERE "id"=${id} AND "businessId"=${businessId} AND "deletedAt" IS NULL LIMIT 1`
  if (!template) return NextResponse.json({ error: 'Model inexistent.' }, { status: 404 })
  if (parsed.data.title) {
    await prisma.$executeRaw`UPDATE "FormTemplate" SET "title"=${parsed.data.title}, "updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${id} AND "businessId"=${businessId} AND "category"='DEER'`
  }
  if (parsed.data.documentPathname && parsed.data.documentName) {
    await prisma.$executeRaw`UPDATE "FormTemplate" SET "documentPathname"=${parsed.data.documentPathname}, "documentName"=${parsed.data.documentName}, "updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${id} AND "businessId"=${businessId}`
  }
  if (parsed.data.fieldSchema) {
    await prisma.$executeRaw`UPDATE "FormTemplate" SET "fieldSchema"=${JSON.stringify(parsed.data.fieldSchema)}::jsonb, "updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${id} AND "businessId"=${businessId}`
  }
  if (parsed.data.stampSchema) {
    await prisma.$executeRaw`UPDATE "FormTemplate" SET "stampSchema"=${JSON.stringify(parsed.data.stampSchema)}::jsonb, "updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${id} AND "businessId"=${businessId}`
  }
  revalidatePath(template.category === 'RECEPTIE' ? '/dashboard/bransamente' : '/dashboard/formulare')
  return NextResponse.json({ success: true })
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  const businessId = (session as any)?.businessId as string | undefined
  if (!businessId) return NextResponse.json({ error: 'Neautorizat.' }, { status: 401 })
  if ((session as any)?.role !== 'SUPER_ADMIN') return NextResponse.json({ error: 'Doar Super Adminul poate șterge șabloane.' }, { status: 403 })

  await ensureFormStorage(businessId)
  const { id } = await params
  // Keep the template and its PDF for saved completions and already issued signing links.
  // The row also stops the built-in DEER templates from being recreated on the next load.
  const changed = Number(await prisma.$executeRaw`
    UPDATE "FormTemplate" SET "deletedAt"=CURRENT_TIMESTAMP, "updatedAt"=CURRENT_TIMESTAMP
    WHERE "id"=${id} AND "businessId"=${businessId} AND "category"='DEER' AND "deletedAt" IS NULL
  `)
  if (!changed) return NextResponse.json({ error: 'Șablon DEER inexistent.' }, { status: 404 })
  revalidatePath('/dashboard/formulare')
  return NextResponse.json({ success: true })
}
