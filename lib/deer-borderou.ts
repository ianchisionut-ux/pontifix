import { createHash, randomUUID } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { extractDeerDossierNumber } from '@/lib/deer-submission'
import { ensureConnectionStorage } from '@/lib/ensure-connection-storage'
import { ensureProjectDeerRegistryStorage } from '@/lib/project-deer-registry'
import { DATR_EMAIL_FILENAME_PATTERN, DEER_DOCUMENT_IGNORED, type DeerDocumentKind } from '@/lib/deer-borderou-shared'

export type DeerBorderou = {
  id: string
  connectionId: string | null
  projectId: string | null
  documentKind: DeerDocumentKind
  documentPathname: string
  documentName: string
  source: string
  sender: string | null
  subject: string | null
  dossierNumber: string | null
  beneficiary: string | null
  receivedAt: Date
  notificationStatus: string
}

let ready: Promise<void> | null = null
export function ensureDeerBorderouStorage() {
  if (!ready) ready = prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "DeerBorderou" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "businessId" TEXT NOT NULL,
    "connectionId" TEXT,
    "projectId" TEXT,
    "documentKind" TEXT NOT NULL DEFAULT 'BORDEROU',
    "documentPathname" TEXT NOT NULL,
    "documentData" BYTEA,
    "documentName" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "sender" TEXT,
    "subject" TEXT,
    "dossierNumber" TEXT,
    "beneficiary" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notificationStatus" TEXT NOT NULL DEFAULT 'READ',
    CONSTRAINT "DeerBorderou_business_source_unique" UNIQUE ("businessId", "sourceKey")
  )`).then(async () => {
    await prisma.$executeRawUnsafe(`ALTER TABLE "DeerBorderou" ADD COLUMN IF NOT EXISTS "documentData" BYTEA`)
    await prisma.$executeRawUnsafe(`ALTER TABLE "DeerBorderou" ADD COLUMN IF NOT EXISTS "documentKind" TEXT NOT NULL DEFAULT 'BORDEROU'`)
    await prisma.$executeRawUnsafe(`ALTER TABLE "DeerBorderou" ADD COLUMN IF NOT EXISTS "notificationStatus" TEXT NOT NULL DEFAULT 'READ'`)
    await prisma.$executeRawUnsafe(`ALTER TABLE "DeerBorderou" ADD COLUMN IF NOT EXISTS "projectId" TEXT`)
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "DeerBorderou_business_project_idx" ON "DeerBorderou" ("businessId", "projectId")`)
  }).catch((error) => { ready = null; throw error })
  return ready
}

export function normalizePerson(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim().replace(/\s+/g, ' ')
}

export function extractDeerEmailIdentity(text: string, selectedDossierNumber?: string) {
  const dossierNumber = selectedDossierNumber === undefined ? extractDeerDossierNumber(text) : selectedDossierNumber
  const numberPosition = dossierNumber ? text.indexOf(dossierNumber) : -1
  const afterNumber = numberPosition >= 0 ? text.slice(numberPosition + dossierNumber.length) : ''
  const after = afterNumber.match(/^\s*[,;:–-]\s*([A-ZĂÂÎȘȚ][A-ZĂÂÎȘȚ\s-]{3,80})(?=\s*[,.;]|\s+achitat|\s+pentru|\s+este|$)/i)?.[1]?.trim()
  const before = text.match(/(?:utilizatorului|beneficiar(?:ului)?|solicitant(?:ului)?)\s+([A-ZĂÂÎȘȚ][A-ZĂÂÎȘȚ\s-]{3,80})\s*[.,;:]\s*ATR\s*nr\.?\s*\d{13}/i)?.[1]?.trim()
  const labelled = text.match(/(?:^|[\r\n])\s*(?:beneficiar|solicitant|utilizator)\s*[:–-]\s*([^\r\n,;]{3,80})/i)?.[1]?.trim()
  const beneficiary = labelled || after || before || ''
  return { dossierNumber, beneficiary }
}

type CaseMatch = { id: string; fields: Record<string, string>; deerSubmission: { dossierNumber?: string } | null }
type ProjectMatch = { id: string; beneficiary: string | null; deerSubmission: { dossierNumber?: string } | null }
export type DeerAssociation = { connectionId: string | null; projectId: string | null }

function normalizedCompany(value: string) {
  return normalizePerson(value).replace(/^(?:S ?C) /, '').replace(/\bS R L\b/g, 'SRL').replace(/\bS A\b/g, 'SA')
}

export function matchDeerAssociation(cases: CaseMatch[], projects: ProjectMatch[], dossierNumber: string, beneficiary: string, allowNumberOnly = false, subjectBeneficiary = ''): DeerAssociation | null {
  const name = normalizePerson(beneficiary)
  const companyInSubject = name ? '' : normalizedCompany(subjectBeneficiary)
  if (!/^\d{13}$/.test(dossierNumber) || (!name && !companyInSubject && !allowNumberOnly)) return null
  const samePerson = (value: string) => {
    if (companyInSubject) return normalizedCompany(value) === companyInSubject
    const caseName = normalizePerson(value)
    return !name || caseName === name ||
      (caseName.split(' ').length >= 2 && name.startsWith(`${caseName} `)) ||
      (name.split(' ').length >= 2 && caseName.startsWith(`${name} `))
  }
  const connectionMatches = cases.filter((item) => {
    const submissionNumber = extractDeerDossierNumber(item.deerSubmission?.dossierNumber || '')
    const atrNumber = extractDeerDossierNumber(item.fields.ATR || '')
    return submissionNumber === dossierNumber || atrNumber === dossierNumber
  })
  const projectMatches = projects.filter((item) => {
    const number = extractDeerDossierNumber(item.deerSubmission?.dossierNumber || '')
    return number === dossierNumber
  })
  // A repeated number in either registry needs manual review, even if names differ.
  if (connectionMatches.length + projectMatches.length !== 1) return null
  if (connectionMatches[0]) {
    return samePerson(connectionMatches[0].fields.Beneficiar || '')
      ? { connectionId: connectionMatches[0].id, projectId: null } : null
  }
  return samePerson(projectMatches[0].beneficiary || '')
    ? { connectionId: null, projectId: projectMatches[0].id } : null
}

export async function findDeerAssociation(businessId: string, dossierNumber: string, beneficiary: string, allowNumberOnly = false, subjectBeneficiary = '') {
  if (!/^\d{13}$/.test(dossierNumber) || (!beneficiary && !subjectBeneficiary && !allowNumberOnly)) return null
  await Promise.all([ensureConnectionStorage(), ensureProjectDeerRegistryStorage()])
  const [cases, projects] = await Promise.all([
    prisma.$queryRaw<CaseMatch[]>`
      SELECT "id", "fields", "deerSubmission" FROM "ConnectionCase"
      WHERE "businessId"=${businessId} AND (
        regexp_replace(COALESCE("deerSubmission"->>'dossierNumber', ''), '[^0-9]', '', 'g') LIKE ${`%${dossierNumber}%`}
        OR regexp_replace(COALESCE("fields"->>'ATR', ''), '[^0-9]', '', 'g') LIKE ${`%${dossierNumber}%`}
      )
    `,
    prisma.$queryRaw<ProjectMatch[]>`
      SELECT p."id", p."beneficiary", r."deerSubmission"
      FROM "ProjectDeerRegistry" r JOIN "Project" p ON p."id"=r."projectId" AND p."businessId"=r."businessId"
      WHERE r."businessId"=${businessId}
        AND regexp_replace(COALESCE(r."deerSubmission"->>'dossierNumber', ''), '[^0-9]', '', 'g') LIKE ${`%${dossierNumber}%`}
    `,
  ])
  return matchDeerAssociation(cases, projects, dossierNumber, beneficiary, allowNumberOnly, subjectBeneficiary)
}

export async function listDeerBorderouri(businessId: string) {
  await ensureDeerBorderouStorage()
  return prisma.$queryRaw<DeerBorderou[]>`
    SELECT "id", "connectionId", "projectId", "documentKind", "documentPathname", "documentName", "source", "sender", "subject", "dossierNumber", "beneficiary", "receivedAt", "notificationStatus"
    FROM "DeerBorderou" WHERE "businessId"=${businessId}
      AND "notificationStatus"<>${DEER_DOCUMENT_IGNORED}
      AND ("source"<>'EMAIL' OR "documentName" !~* ${DATR_EMAIL_FILENAME_PATTERN})
    ORDER BY "receivedAt" DESC, "createdAt" DESC
  `
}

export async function saveDeerBorderou(input: {
  businessId: string; connectionId: string | null; projectId?: string | null; documentPathname: string; documentName: string
  documentKind: DeerDocumentKind
  documentData?: Buffer
  source: 'EMAIL' | 'UPLOAD'; sourceKey?: string; sender?: string; subject?: string
  dossierNumber?: string; beneficiary?: string; receivedAt?: Date
}) {
  await ensureDeerBorderouStorage()
  const id = randomUUID()
  const sourceKey = input.sourceKey || `upload:${id}`
  const receivedAt = input.receivedAt || new Date()
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "DeerBorderou" ("id", "businessId", "connectionId", "projectId", "documentKind", "documentPathname", "documentData", "documentName", "source", "sourceKey", "sender", "subject", "dossierNumber", "beneficiary", "receivedAt", "notificationStatus")
    VALUES (${id}, ${input.businessId}, ${input.connectionId}, ${input.projectId || null}, ${input.documentKind}, ${input.documentPathname}, ${input.documentData || null}, ${input.documentName}, ${input.source}, ${sourceKey}, ${input.sender || null}, ${input.subject || null}, ${input.dossierNumber || null}, ${input.beneficiary || null}, ${receivedAt}, ${input.source === 'EMAIL' ? 'PENDING' : 'READ'})
    ON CONFLICT ("businessId", "sourceKey") DO NOTHING
  `)
  return id
}

export function emailAttachmentKey(messageId: string, filename: string, content: Buffer) {
  return createHash('sha256').update(messageId).update('\0').update(filename).update('\0').update(content).digest('hex')
}
