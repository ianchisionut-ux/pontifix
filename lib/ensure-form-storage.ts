import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import type { DeerDocumentKind } from '@/lib/deer-borderou-shared'

const RECEPTION_PDF_SLUG = 'proces-verbal-receptie-terminarea-lucrarilor'
const RECEPTION_PDF_FILENAME = `${RECEPTION_PDF_SLUG}.pdf`

const INITIAL_FORMS = [
  [RECEPTION_PDF_SLUG, 'Proces-verbal de recepție la terminarea lucrărilor', RECEPTION_PDF_FILENAME],
  ['buletin-verificare-prize-pamant', 'Buletin de verificare - prize de pământ', 'buletin-verificare-prize-pamant.pdf'],
  ['declaratie-conformitate-calitatea-lucrarilor', 'Declarație de conformitate privind calitatea lucrărilor', 'declaratie-conformitate-calitatea-lucrarilor.pdf'],
  ['proces-verbal-receptie-lucrari-ascunse', 'Proces-verbal de recepție calitativă a lucrărilor ascunse', 'proces-verbal-receptie-lucrari-ascunse.pdf'],
  ['buletin-verificare-incercari-cabluri', 'Buletin de verificare - încercări de cabluri', 'buletin-verificare-incercari-cabluri.pdf'],
] as const

export type FormField = {
  id: string; label: string; page: number; x: number; y: number
  width: number; height: number; fontSize: number; multiline?: boolean; bold?: boolean; color?: string
  binding?: string; defaultValue?: string
}

export type StampPlacement = {
  id: string; stampKey: string; page: number; x: number; y: number
  width: number; height: number; rotation: number
}

const ZALAU_REQUEST_FIELDS: FormField[] = [
  { id: 'obiect', label: 'Obiectul lucrării', page: 1, x: .197, y: .271, width: .69, height: .025, fontSize: 12, binding: 'connection.object' },
  { id: 'ocupare', label: 'Suprafață / tip zonă ocupată', page: 1, x: .342, y: .357, width: .28, height: .024, fontSize: 12, defaultValue: 'spații verzi' },
  { id: 'data_inceput', label: 'Data începerii', page: 1, x: .109, y: .482, width: .15, height: .024, fontSize: 12 },
  { id: 'data_final', label: 'Data finalizării', page: 1, x: .453, y: .484, width: .15, height: .024, fontSize: 12 },
  { id: 'firma', label: 'Executant', page: 1, x: .544, y: .517, width: .22, height: .024, fontSize: 12, defaultValue: 'SC ELMONT S.A.' },
  { id: 'firma_oras', label: 'Localitatea firmei', page: 1, x: .242, y: .536, width: .12, height: .024, fontSize: 12, defaultValue: 'Zalău' },
  { id: 'firma_strada', label: 'Strada firmei', page: 1, x: .416, y: .537, width: .24, height: .024, fontSize: 12, defaultValue: '22 Decembrie 1989' },
  { id: 'firma_numar', label: 'Numărul sediului', page: 1, x: .668, y: .538, width: .08, height: .024, fontSize: 12, defaultValue: '113' },
  { id: 'firma_telefon', label: 'Telefonul firmei', page: 1, x: .665, y: .554, width: .19, height: .024, fontSize: 12, defaultValue: '0727700062' },
  { id: 'beneficiar', label: 'Beneficiar', page: 1, x: .494, y: .575, width: .32, height: .025, fontSize: 12, binding: 'connection.Beneficiar' },
  { id: 'beneficiar_oras', label: 'Localitatea beneficiarului', page: 1, x: .25, y: .591, width: .18, height: .024, fontSize: 12, binding: 'connection.Oras' },
  { id: 'beneficiar_telefon', label: 'Telefonul beneficiarului', page: 1, x: .104, y: .607, width: .2, height: .024, fontSize: 12, binding: 'connection.Telefon' },
  { id: 'reprezentant', label: 'Reprezentant', page: 1, x: .666, y: .642, width: .27, height: .024, fontSize: 12, defaultValue: 'Ianchis Ionuț Cristian' },
  { id: 'reprezentant_oras', label: 'Localitatea reprezentantului', page: 1, x: .334, y: .659, width: .14, height: .024, fontSize: 12, defaultValue: 'Zalău' },
  { id: 'judet', label: 'Județ', page: 1, x: .219, y: .677, width: .14, height: .024, fontSize: 12, binding: 'connection.Judet' },
]
const REQUESTS = [
  ['primaria-zalau-bransament', 'Cerere branșament - Primăria Zalău', 'cerere-bransament-primaria-zalau.pdf', ZALAU_REQUEST_FIELDS],
  ['citadin-zalau', 'Cerere Citadin Zalău', 'cerere-citadin-zalau.pdf', []],
  ['apa-somes', 'Cerere aviz Apă Someș', 'cerere-aviz-apa-somes.pdf', []],
  ['delgaz-grid', 'Cerere aviz Delgaz Grid', 'cerere-aviz-delgaz-grid.pdf', []],
  ['orange', 'Cerere aviz Orange', 'cerere-aviz-orange.pdf', []],
] as const

let tableReady: Promise<void> | null = null
async function ensureTable() {
  if (!tableReady) {
    tableReady = (async () => {
      const [schema] = await prisma.$queryRaw<{ ready: boolean }[]>`
        SELECT to_regclass('"FormTemplate"') IS NOT NULL
          AND (SELECT COUNT(*) FROM pg_attribute WHERE attrelid = to_regclass('"FormTemplate"')
            AND attname IN ('fieldSchema', 'stampSchema', 'deerDocumentKind', 'deletedAt') AND attnum > 0 AND NOT attisdropped) = 4
          AND to_regclass('"FormTemplate_businessId_category_sortOrder_idx"') IS NOT NULL
          AND to_regclass('"FormSubmission"') IS NOT NULL
          AND to_regclass('"FormSubmission_businessId_updatedAt_idx"') IS NOT NULL
          AND (SELECT COUNT(*) FROM pg_attribute WHERE attrelid = to_regclass('"FormSubmission"')
            AND attname = 'stampSchema' AND attnum > 0 AND NOT attisdropped) = 1 AS "ready"
      `
      if (schema?.ready) return
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "FormTemplate" (
      "id" TEXT NOT NULL, "businessId" TEXT NOT NULL, "title" TEXT NOT NULL,
      "category" TEXT NOT NULL DEFAULT 'FORMULAR', "documentPathname" TEXT NOT NULL,
      "documentName" TEXT NOT NULL, "sortOrder" INTEGER NOT NULL DEFAULT 0,
      "fieldSchema" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "FormTemplate_pkey" PRIMARY KEY ("id")
    )`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "FormTemplate" ADD COLUMN IF NOT EXISTS "fieldSchema" JSONB NOT NULL DEFAULT '[]'::jsonb`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "FormTemplate" ADD COLUMN IF NOT EXISTS "stampSchema" JSONB NOT NULL DEFAULT '[]'::jsonb`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "FormTemplate" ADD COLUMN IF NOT EXISTS "deerDocumentKind" TEXT`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "FormTemplate" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3)`)
      await prisma.$executeRawUnsafe(`UPDATE "FormTemplate" SET "deerDocumentKind"=CASE
        WHEN "title" ~* 'borderou' OR "documentName" ~* '(borderou|DINV900)' THEN 'BORDEROU'
        WHEN "title" ~* 'predare.?primire' OR "documentName" ~* '(predare.?primire|DINV901)' THEN 'PV_PREDARE_PRIMIRE'
        WHEN "title" ~* '(înștiințare.*(montare|BMP)|instiintare.*(montare|BMP))' OR "documentName" ~* '(DINV906|instiintare.*(montare|BMP))' THEN 'INSTIINTARE_BMP'
        ELSE NULL END WHERE "category"='DEER' AND "deerDocumentKind" IS NULL`)
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "FormTemplate_businessId_category_sortOrder_idx" ON "FormTemplate"("businessId", "category", "sortOrder")`)
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "FormSubmission" (
        "id" TEXT NOT NULL, "businessId" TEXT NOT NULL, "formTemplateId" TEXT NOT NULL,
        "title" TEXT NOT NULL, "sourceType" TEXT, "sourceId" TEXT,
        "values" JSONB NOT NULL DEFAULT '{}'::jsonb, "fieldSchema" JSONB NOT NULL DEFAULT '[]'::jsonb,
        "stampSchema" JSONB NOT NULL DEFAULT '[]'::jsonb,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "FormSubmission_pkey" PRIMARY KEY ("id")
      )`)
      await prisma.$executeRawUnsafe(`ALTER TABLE "FormSubmission" ADD COLUMN IF NOT EXISTS "stampSchema" JSONB NOT NULL DEFAULT '[]'::jsonb`)
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "FormSubmission_businessId_updatedAt_idx" ON "FormSubmission"("businessId", "updatedAt" DESC)`)
    })().catch((error) => { tableReady = null; throw error })
  }
  await tableReady
}

export async function ensureFormStorage(businessId: string) {
  await ensureTable()
  const rows = [
    ...INITIAL_FORMS.map(([slug, title, filename], index) => Prisma.sql`(${`${businessId}:formular:${slug}`}, ${businessId}, ${title}, 'FORMULAR', ${`asset:${filename}`}, ${filename}, ${index}, '[]'::jsonb)`),
    ...REQUESTS.map(([slug, title, filename, fields], index) => Prisma.sql`(${`${businessId}:cerere:${slug}`}, ${businessId}, ${title}, 'CERERE', ${`asset:${filename}`}, ${filename}, ${index}, ${JSON.stringify(fields)}::jsonb)`),
  ]
  await Promise.all([
    prisma.$executeRaw(Prisma.sql`
      INSERT INTO "FormTemplate" ("id", "businessId", "title", "category", "documentPathname", "documentName", "sortOrder", "fieldSchema")
      VALUES ${Prisma.join(rows)} ON CONFLICT ("id") DO NOTHING
    `),
    ensureReceptionTemplates(businessId),
  ])
  await prisma.$executeRaw`
    INSERT INTO "FormTemplate" ("id", "businessId", "title", "category", "documentPathname", "documentName", "deerDocumentKind", "sortOrder")
    SELECT ${`${businessId}:deer:instiintare-bmp`}, ${businessId}, 'Înștiințare montare BMP', 'DEER', 'case-document:INSTIINTARE_BMP', 'PDF primit de la DEER', 'INSTIINTARE_BMP', 100
    WHERE NOT EXISTS (SELECT 1 FROM "FormTemplate" WHERE "businessId"=${businessId} AND "category"='DEER' AND "deerDocumentKind"='INSTIINTARE_BMP')
    ON CONFLICT ("id") DO NOTHING
  `
  await prisma.$executeRaw`
    INSERT INTO "FormTemplate" ("id", "businessId", "title", "category", "documentPathname", "documentName", "sortOrder")
    VALUES (${`${businessId}:deer:connection-contract`}, ${businessId}, 'Contract + notificare', 'DEER', 'connection-document:contract', 'PDF generat din dosarul branșamentului', 101)
    ON CONFLICT ("id") DO NOTHING
  `
  await prisma.$executeRaw`
    UPDATE "FormTemplate" SET "title"='Contract + notificare', "updatedAt"=CURRENT_TIMESTAMP
    WHERE "id"=${`${businessId}:deer:connection-contract`} AND "title"='Contract + notificare + memoriu'
  `
}

const receptionTemplatesReady = new Map<string, Promise<void>>()

function ensureReceptionTemplates(businessId: string) {
  const ready = receptionTemplatesReady.get(businessId)
  if (ready) return ready
  const operation = (async () => {
    await ensureTable()
    const fallbackId = `${businessId}:formular:${RECEPTION_PDF_SLUG}`
    // Prefer the configured template and keep its PDF, positions and submissions.
    // The bundled template is used when the business has no custom PV Recepție.
    await prisma.$executeRaw`
      WITH existing AS (
        SELECT "id" FROM "FormTemplate"
        WHERE "businessId"=${businessId} AND "deletedAt" IS NULL
          AND "category" IN ('RECEPTIE', 'CERERE', 'FORMULAR')
          AND "documentPathname"<>''
          AND (
            "id"=${fallbackId}
            OR lower(translate(btrim(regexp_replace("title", '[[:space:]]+', ' ', 'g')),
              'ăâîșşțţĂÂÎȘŞȚŢ', 'aaissttAAISSTT'))='pv receptie'
          )
        ORDER BY ("category"='RECEPTIE') DESC, ("id"=${fallbackId}),
          CASE WHEN jsonb_typeof("fieldSchema")='array' THEN jsonb_array_length("fieldSchema") ELSE 0 END DESC,
          "updatedAt" DESC, "id"
        LIMIT 1
      )
      INSERT INTO "FormTemplate" ("id", "businessId", "title", "category", "documentPathname", "documentName", "sortOrder")
      VALUES
        (COALESCE((SELECT "id" FROM existing), ${fallbackId}), ${businessId}, 'PV Recepție', 'RECEPTIE',
          ${`asset:${RECEPTION_PDF_FILENAME}`}, ${RECEPTION_PDF_FILENAME}, 0),
        (${`${businessId}:receptie:pv-receptie-2`}, ${businessId}, 'PV Recepție 2', 'RECEPTIE', '', '', 1)
      ON CONFLICT ("id") DO UPDATE SET "category"=EXCLUDED."category"
      WHERE "FormTemplate"."category" IN ('CERERE', 'FORMULAR')
    `
  })().catch((error) => {
    receptionTemplatesReady.delete(businessId)
    throw error
  })
  receptionTemplatesReady.set(businessId, operation)
  return operation
}

export async function listReceptionForms(businessId: string, canEdit: boolean): Promise<{
  templates: FormTemplateDto[]; submissions: FormSubmissionDto[]
}> {
  await ensureReceptionTemplates(businessId)
  const [templateRows, submissionRows] = await Promise.all([
    prisma.$queryRaw<Array<Omit<FormTemplateDto, 'updatedAt' | 'deletedAt'> & { updatedAt: Date }>>`
      SELECT "id", "title", "category", "documentPathname", "documentName", "deerDocumentKind",
        "sortOrder", "fieldSchema", "stampSchema", "updatedAt"
      FROM "FormTemplate"
      WHERE "businessId"=${businessId} AND "category"='RECEPTIE' AND "deletedAt" IS NULL
      ORDER BY ("id"=${`${businessId}:receptie:pv-receptie-2`}), "sortOrder", "createdAt"
    `,
    canEdit ? prisma.$queryRaw<Array<Omit<FormSubmissionDto, 'updatedAt' | 'createdAt'> & { updatedAt: Date; createdAt: Date }>>`
      SELECT submission."id", submission."formTemplateId", submission."title", submission."sourceType",
        submission."sourceId", submission."values", submission."fieldSchema", submission."stampSchema",
        submission."createdAt", submission."updatedAt"
      FROM "FormSubmission" AS submission
      JOIN "FormTemplate" AS template
        ON template."id"=submission."formTemplateId" AND template."businessId"=submission."businessId"
      WHERE submission."businessId"=${businessId} AND template."category"='RECEPTIE' AND template."deletedAt" IS NULL
      ORDER BY submission."updatedAt" DESC
    ` : Promise.resolve([]),
  ])
  return {
    templates: templateRows.map((row) => ({
      ...row,
      fieldSchema: Array.isArray(row.fieldSchema) ? row.fieldSchema : [],
      stampSchema: Array.isArray(row.stampSchema) ? row.stampSchema : [],
      updatedAt: row.updatedAt.toISOString(),
    })),
    submissions: submissionRows.map((row) => ({
      ...row,
      values: row.values || {},
      fieldSchema: Array.isArray(row.fieldSchema) ? row.fieldSchema : [],
      stampSchema: Array.isArray(row.stampSchema) ? row.stampSchema : [],
      updatedAt: row.updatedAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    })),
  }
}

export type FormTemplateDto = {
  id: string; title: string; category: 'FORMULAR' | 'CERERE' | 'SEMNARE' | 'DEER' | 'RECEPTIE'
  documentPathname: string; documentName: string; sortOrder: number
  deerDocumentKind?: DeerDocumentKind | null
  fieldSchema: FormField[]; stampSchema: StampPlacement[]; updatedAt: string; deletedAt?: string | null
}
export type FormSubmissionDto = {
  id: string; formTemplateId: string; title: string; sourceType: string | null; sourceId: string | null
  values: Record<string, string>; fieldSchema: FormField[]; stampSchema: StampPlacement[]; createdAt: string; updatedAt: string
}
