export const DEER_DOCUMENT_KINDS = ['BORDEROU', 'PV_PREDARE_PRIMIRE', 'INSTIINTARE_BMP'] as const
export type DeerDocumentKind = typeof DEER_DOCUMENT_KINDS[number] | 'OTHER'
export const DEER_DOCUMENT_IGNORED = 'IGNORED'
export const DEER_DIRECT_EMAIL_SENDERS = [
  'angelica.sabou@distributie-energie.ro',
  'irimies.dorina@distributie-energie.ro',
] as const
export const DEER_EMAIL_SENDERS = [
  'noreply_energieelectrica_mn@distributie-energie.ro',
  'noreply_energieelectrica_tn@distributie-energie.ro',
  ...DEER_DIRECT_EMAIL_SENDERS,
] as const
export function isDeerEmailSender(address: string) {
  return DEER_EMAIL_SENDERS.includes(address.trim().toLowerCase() as typeof DEER_EMAIL_SENDERS[number])
}
// DATR files are technical connection notices, not incoming documents for the DEER forms inbox.
export const DATR_EMAIL_FILENAME_PATTERN = '(^|[^[:alnum:]])DATR([[:digit:]]+|[^[:alnum:]]|$)'
export function isDatrEmailAttachment(name: string) {
  return /(^|[^a-z0-9])datr(\d+|[^a-z0-9]|$)/i.test(name)
}
function exactDossierNumbers(text: string) {
  return [...new Set([...text.matchAll(/(?<!\d)\d{13}(?!\d)/g)].map((match) => match[0]))]
}

type DeerDossierEvidence = { dossierNumber: string; labelled: boolean; conflicting?: boolean }
const noDossier = { dossierNumber: '', labelled: false }
const conflictingDossiers = { ...noDossier, conflicting: true }

// Prefer explicitly labelled DEER numbers; a CNP alone must not be used as a dossier number.
export function deerEmailDossierEvidence(messageText: string, filename: string): DeerDossierEvidence {
  const filenameNumbers = exactDossierNumbers(filename)
  const filenameLabelledNumbers = [...new Set([...filename.matchAll(/(?:^|[^a-z0-9])(?:ATR|dosar)(?![a-z0-9])[^\d]{0,20}(\d{13})(?!\d)/gi)].map((match) => match[1]))]
  const labelledNumbers = [...new Set([...messageText.matchAll(/\b(?:ATR|dosar(?:ului)?|solicitare(?:a|ii)?|aviz(?:ului)?(?:\s+tehnic)?(?:\s+de\s+racordare)?)\b[^\d\n]{0,35}(\d{13})(?!\d)/gi)].map((match) => match[1]))]
  const withoutPersonalIds = messageText.replace(/\b(?:CNP|CUI|CIF)\b[^\d\n]{0,12}\d{13}(?!\d)/gi, '')
  const messageNumbers = exactDossierNumbers(withoutPersonalIds)
  if (filenameNumbers.length > 1 || messageNumbers.length > 1) return conflictingDossiers
  if (filenameNumbers.length && messageNumbers.length && filenameNumbers[0] !== messageNumbers[0]) return conflictingDossiers
  const dossierNumber = filenameNumbers[0] || messageNumbers[0] || ''
  return { dossierNumber, labelled: (labelledNumbers.length === 1 && labelledNumbers[0] === dossierNumber) || (filenameLabelledNumbers.length === 1 && filenameLabelledNumbers[0] === dossierNumber) }
}

export function isMultiDossierDeerDocument(text: string) {
  return /\b(?:[2-9]|[1-9]\d+)\s+(?:lucrari|dosare|obiective|beneficiari)\b/i.test(text.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
}

export function deerPdfDossierEvidence(email: DeerDossierEvidence, pdfText: string): DeerDossierEvidence {
  if (email.conflicting || isMultiDossierDeerDocument(pdfText)) return conflictingDossiers
  const normal = pdfText.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const numbers = [...new Set([...normal.matchAll(/\b(?:A\s*\.?\s*T\s*\.?\s*R\.?|aviz(?:ul|ului)?\s+tehnic\s+de\s+racordare|(?:numar(?:ul)?|nr\.?)\s+(?:de\s+)?dosar(?:ului)?)[\s:.;/#–-]*(?:(?:nr\.?|numar(?:ul)?)\s*[:.#–-]?\s*)?(\d{13})(?!\d)/gi)].map((match) => match[1]))]
  if (numbers.length > 1 || (numbers.length === 1 && email.dossierNumber && email.dossierNumber !== numbers[0])) return conflictingDossiers
  return numbers.length === 1 ? { dossierNumber: numbers[0], labelled: true } : email
}

export function deerPvSubjectBeneficiary(subject: string, dossierNumber: string) {
  const parsed = subject.trim().match(/^PVRTL[\s,;/]+PV\s+PIF[\s,;:/]+([^\d\r\n]{4,100}?)\s+(\d{13})$/i)
  return parsed?.[2] === dossierNumber ? parsed[1] : ''
}

export const DEER_DOCUMENT_LABELS: Record<DeerDocumentKind, string> = {
  BORDEROU: 'Borderou DEER',
  PV_PREDARE_PRIMIRE: 'PV predare-primire',
  INSTIINTARE_BMP: 'Înștiințare montare BMP',
  OTHER: 'Alt document DEER',
}

export function deerDocumentKindFromName(name: string): DeerDocumentKind | null {
  const normalized = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  if (/\bborderou\b|dinv900/.test(normalized)) return 'BORDEROU'
  if (/predare[\s_-]*primire|dinv901/.test(normalized)) return 'PV_PREDARE_PRIMIRE'
  if (/instiintare.*(?:montare|bmp)|montare.*bmp|dinv906/.test(normalized)) return 'INSTIINTARE_BMP'
  return null
}

export function deerDocumentKindForTemplate(template: { category: string; title: string; documentName: string; deerDocumentKind?: DeerDocumentKind | null }): DeerDocumentKind | null {
  return template.category === 'DEER' ? template.deerDocumentKind || deerDocumentKindFromName(template.title) || deerDocumentKindFromName(template.documentName) : null
}

export type DeerBorderouDto = {
  id: string
  connectionId: string | null
  projectId: string | null
  documentKind: DeerDocumentKind
  documentName: string
  source: string
  sender: string | null
  subject: string | null
  dossierNumber: string | null
  beneficiary: string | null
  receivedAt: string
  notificationStatus: string
}
