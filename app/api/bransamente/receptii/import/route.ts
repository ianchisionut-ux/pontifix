import { NextRequest, NextResponse } from 'next/server'
import ExcelJS from 'exceljs'
import { prisma } from '@/lib/prisma'
import { getConnectionAccess } from '@/lib/connection-access'
import { ensureConnectionReceptionStorage } from '@/lib/connection-reception-storage'

type ImportPosition = { year: number; orderNumber: number }
type ImportedReception = ImportPosition & {
  workType: string; beneficiary: string; location: string; lot: string
  approvalNumber: string; expirationDate: string; received: boolean
}
type ExistingReception = ImportPosition & { id: string; sourceKey: string }

function positionKey({ year, orderNumber }: ImportPosition) {
  return `${year}/${orderNumber}`
}

function cellText(value: ExcelJS.CellValue) {
  if (value == null) return ''
  if (value instanceof Date) return value.toLocaleDateString('ro-RO')
  if (typeof value === 'object') {
    if ('text' in value) return String(value.text || '').trim()
    if ('result' in value) return String(value.result || '').trim()
    if ('richText' in value) return value.richText.map((part) => part.text).join('').trim()
  }
  return String(value).trim()
}

export async function POST(request: NextRequest) {
  const access = await getConnectionAccess()
  if (!access) return NextResponse.json({ error: 'Neautorizat.' }, { status: 401 })
  if (!access.canManage) return NextResponse.json({ error: 'Doar Super Adminul poate importa registrul.' }, { status: 403 })
  const form = await request.formData()
  const file = form.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'Selectează fișierul Excel.' }, { status: 400 })
  if (file.size > 10 * 1024 * 1024) return NextResponse.json({ error: 'Fișierul depășește 10 MB.' }, { status: 400 })

  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await file.arrayBuffer() as unknown as Parameters<typeof workbook.xlsx.load>[0])
  const sheet = workbook.getWorksheet('Sheet1') || workbook.worksheets.find((item) => item.rowCount > 0)
  if (!sheet) return NextResponse.json({ error: 'Fișierul nu conține nicio foaie.' }, { status: 400 })

  let currentYear = 2022
  const rows: ImportedReception[] = []
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return
    const first = cellText(row.getCell(1).value)
    const yearMarker = cellText(row.getCell(3).value)
    const detectedYear = Number.parseInt(yearMarker, 10)
    const populated = [2, 3, 4, 5, 6, 7, 8].some((column) => cellText(row.getCell(column).value))
    if (/^20\d{2}$/.test(yearMarker) && !first && !cellText(row.getCell(2).value)) {
      currentYear = detectedYear
      return
    }
    if (!populated) return
    const orderNumber = Number.parseInt(first, 10)
    if (!Number.isFinite(orderNumber)) return
    const receivedText = cellText(row.getCell(8).value).toLocaleLowerCase('ro-RO')
    rows.push({
      year: currentYear,
      orderNumber,
      workType: cellText(row.getCell(2).value),
      beneficiary: cellText(row.getCell(3).value),
      location: cellText(row.getCell(4).value),
      lot: cellText(row.getCell(5).value),
      approvalNumber: cellText(row.getCell(6).value),
      expirationDate: cellText(row.getCell(7).value),
      received: ['da', 'receptionat', 'recepționat', 'x'].includes(receivedText),
    })
  })
  if (!rows.length) return NextResponse.json({ error: 'Nu am găsit poziții valide în registru.' }, { status: 400 })

  const inputPositions = new Set<string>()
  for (const row of rows) {
    const position = positionKey(row)
    if (inputPositions.has(position)) return NextResponse.json({ error: `Poziția ${position} apare de mai multe ori în fișierul Excel.` }, { status: 400 })
    inputPositions.add(position)
  }

  await ensureConnectionReceptionStorage(access.businessId)
  const duplicate = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`connection-reception-import:${access.businessId}`}))`
    const previousRows = await tx.$queryRaw<ExistingReception[]>`
      SELECT "id", "sourceKey", "year", "orderNumber"
      FROM "ConnectionReception"
      WHERE "businessId"=${access.businessId} AND "sourceKey" LIKE 'Receptii.xlsx:%'
      FOR UPDATE
    `
    const retained = new Map<string, ExistingReception>()
    const removedIds: string[] = []
    for (const row of previousRows) {
      const position = positionKey(row)
      if (!inputPositions.has(position)) {
        removedIds.push(row.id)
        continue
      }
      if (retained.has(position)) return position
      retained.set(position, row)
    }

    // Keep saved PDFs linked to the same register position when Excel rows move.
    const incomingRows = rows.map((row) => {
      const previous = retained.get(positionKey(row))
      const id = previous?.id ?? crypto.randomUUID()
      return { ...row, id, sourceKey: previous?.sourceKey ?? `Receptii.xlsx:${id}` }
    })

    if (removedIds.length) {
      await tx.$executeRaw`
        DELETE FROM "ConnectionReception"
        WHERE "businessId"=${access.businessId} AND "sourceKey" LIKE 'Receptii.xlsx:%'
          AND "id" IN (SELECT value FROM jsonb_array_elements_text(${JSON.stringify(removedIds)}::jsonb))
      `
    }
    await tx.$executeRaw`
      INSERT INTO "ConnectionReception" (
        "id", "businessId", "sourceKey", "year", "orderNumber", "workType", "beneficiary",
        "location", "lot", "approvalNumber", "expirationDate", "received", "receivedAt", "notes"
      )
      SELECT
        source."id", ${access.businessId}, source."sourceKey",
        source."year", source."orderNumber", source."workType", source."beneficiary",
        source."location", source."lot", source."approvalNumber", source."expirationDate",
        source."received", CASE WHEN source."received" THEN CURRENT_TIMESTAMP ELSE NULL END, ''
      FROM jsonb_to_recordset(CAST(${JSON.stringify(incomingRows)} AS jsonb)) AS source(
        "id" TEXT, "sourceKey" TEXT, "year" INTEGER, "orderNumber" INTEGER, "workType" TEXT,
        "beneficiary" TEXT, "location" TEXT, "lot" TEXT, "approvalNumber" TEXT,
        "expirationDate" TEXT, "received" BOOLEAN
      )
      ON CONFLICT ("id") DO UPDATE SET
        "workType"=EXCLUDED."workType",
        "beneficiary"=EXCLUDED."beneficiary", "location"=EXCLUDED."location", "lot"=EXCLUDED."lot",
        "approvalNumber"=EXCLUDED."approvalNumber", "expirationDate"=EXCLUDED."expirationDate",
        "received"=EXCLUDED."received",
        "receivedAt"=CASE WHEN EXCLUDED."received" THEN COALESCE("ConnectionReception"."receivedAt", EXCLUDED."receivedAt") ELSE NULL END,
        "updatedAt"=CURRENT_TIMESTAMP
    `
    return null
  })
  if (duplicate) return NextResponse.json({ error: `Poziția ${duplicate} apare de mai multe ori în registru. Corectează duplicatul înainte de import.` }, { status: 409 })
  return NextResponse.json({ success: true, imported: rows.length })
}
