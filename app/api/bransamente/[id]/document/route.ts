import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getConnectionAccess } from '@/lib/connection-access'
import { connectionFieldsSchema } from '@/lib/connection-fields'
import { generateConnectionA3Pdf } from '@/lib/connection-a3-document'
import { connectionDocumentName, generateConnectionDocx } from '@/lib/connection-docx'
import { ensureConnectionStorage } from '@/lib/ensure-connection-storage'

export const runtime = 'nodejs'
export const maxDuration = 60

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const access = await getConnectionAccess()
  if (!access) return NextResponse.json({ error: 'Neautorizat.' }, { status: 401 })
  const type = request.nextUrl.searchParams.get('type') === 'a3' ? 'a3' : 'contract'
  const requestedPart = request.nextUrl.searchParams.get('part')
  const part = type === 'a3' ? 'full' :
    requestedPart === 'contract-notification' ||
    requestedPart === 'contract-only' ||
    requestedPart === 'notification-only' ||
    requestedPart === 'memorandum-only' ||
    requestedPart === 'request-only' ? requestedPart : 'full'
  await ensureConnectionStorage()
  const { id } = await params
  const rows = await prisma.$queryRaw<Array<{ fields: unknown }>>`
    SELECT "fields" FROM "ConnectionCase" WHERE "id"=${id} AND "businessId"=${access.businessId} LIMIT 1
  `
  if (!rows[0]) return NextResponse.json({ error: 'Branșament inexistent.' }, { status: 404 })
  const parsed = connectionFieldsSchema.safeParse(rows[0].fields)
  if (!parsed.success) return NextResponse.json({ error: 'Datele documentului sunt invalide.' }, { status: 500 })
  const filename = connectionDocumentName(parsed.data, type, part)
  const isPdf = request.nextUrl.searchParams.get('format') === 'pdf'
  if (isPdf && type === 'a3') {
    try {
      const pdf = await generateConnectionA3Pdf(parsed.data)
      return new Response(new Uint8Array(pdf), { headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename.replace(/\.docx$/i, '.pdf')}"`,
        'Cache-Control': 'private, no-store',
      } })
    } catch (error) {
      console.error('A3 PDF generation failed:', error)
      return NextResponse.json({ error: 'Dosarul A3 nu a putut fi generat în format PDF.' }, { status: 500 })
    }
  }
  const buffer = await generateConnectionDocx(parsed.data, type, part)
  if (isPdf) {
    const serviceUrl = process.env.SOFTJ_INTERNAL_URL
    if (!serviceUrl) return NextResponse.json({ error: 'Conversia PDF nu este configurată pe server.' }, { status: 503 })
    try {
      const response = await fetch(new URL('/convert-docx', serviceUrl), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ docxBase64: buffer.toString('base64') }),
        cache: 'no-store', signal: AbortSignal.timeout(55_000),
      })
      const converted = await response.json().catch(() => ({}))
      if (!response.ok || !converted.ok || !converted.pdfBase64) {
        return NextResponse.json({ error: converted.error || 'Documentul nu a putut fi convertit în PDF.' }, { status: response.status >= 400 ? response.status : 502 })
      }
      const pdf = Buffer.from(converted.pdfBase64, 'base64')
      if (pdf.subarray(0, 5).toString() !== '%PDF-') throw new Error('Serviciul a returnat un PDF invalid.')
      return new Response(new Uint8Array(pdf), { headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${filename.replace(/\.docx$/i, '.pdf')}"`,
        'Cache-Control': 'private, no-store',
      } })
    } catch (cause) {
      return NextResponse.json({ error: cause instanceof Error ? cause.message : 'Conversia PDF a eșuat.' }, { status: 502 })
    }
  }
  return new Response(new Uint8Array(buffer), { headers: {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'no-store',
  } })
}
