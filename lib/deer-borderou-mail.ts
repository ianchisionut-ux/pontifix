import { ImapFlow } from 'imapflow'
import { simpleParser } from 'mailparser'
import { prisma } from '@/lib/prisma'
import { decrypt } from '@/lib/crypto'
import { getStoredEmailSettings } from '@/lib/email-settings'
import { emailAttachmentKey, ensureDeerBorderouStorage, extractDeerEmailIdentity, findDeerAssociation, saveDeerBorderou } from '@/lib/deer-borderou'
import { DEER_DIRECT_EMAIL_SENDERS, DEER_DOCUMENT_IGNORED, DEER_EMAIL_SENDERS, deerDocumentKindFromName, deerEmailDossierEvidence, deerPdfDossierEvidence, deerPvSubjectBeneficiary, isDatrEmailAttachment, isDeerEmailSender, isMultiDossierDeerDocument } from '@/lib/deer-borderou-shared'
import { extractDeerPdfSelectableText } from '@/lib/deer-pdf-text'

const MAX_PDF_BYTES = 20 * 1024 * 1024

export async function syncDeerBorderouri(businessId: string) {
  const settings = await getStoredEmailSettings(businessId)
  if (!settings?.enabled || !settings.smtpPasswordEncrypted) throw new Error('Configurează mai întâi contul Yahoo în Setări → E-mail.')
  const password = decrypt(settings.smtpPasswordEncrypted).replace(/\s+/g, '')
  const client = new ImapFlow({
    host: 'imap.mail.yahoo.com', port: 993, secure: true,
    auth: { user: settings.fromEmail, pass: password }, logger: false,
    connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000,
  })
  await ensureDeerBorderouStorage()
  const result: {
    scanned: number; imported: number; matched: number; pending: number; corrected: number
    newDocuments: Array<{ id: string; documentName: string; documentKind: string; beneficiary: string; dossierNumber: string; connectionId: string | null; projectId: string | null }>
  } = { scanned: 0, imported: 0, matched: 0, pending: 0, corrected: 0, newDocuments: [] }
  try {
    await client.connect()
    await client.mailboxOpen('INBOX', { readOnly: true })
    const since = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000)
    const uidGroups = []
    for (const sender of DEER_EMAIL_SENDERS) uidGroups.push(await client.search({ from: sender, since }, { uid: true }))
    const uids = [...new Set(uidGroups.flatMap((group) => Array.isArray(group) ? group : []))].sort((a, b) => a - b).slice(-100)
    for (const uid of uids) {
      const message = await client.fetchOne(uid, { source: true, envelope: true, internalDate: true }, { uid: true })
      if (!message || !message.source) continue
      result.scanned++
      const mail = await simpleParser(message.source, { skipHtmlToText: false })
      const sender = mail.from?.value?.[0]?.address?.toLowerCase() || ''
      if (!isDeerEmailSender(sender)) continue
      const subject = mail.subject || ''
      const html = typeof mail.html === 'string' ? mail.html : ''
      const messageText = `${subject}\n${mail.text || ''}\n${html.replace(/<[^>]*>/g, ' ')}\n${html}`
      const directSender = DEER_DIRECT_EMAIL_SENDERS.some((address) => address === sender)
      for (const attachment of mail.attachments) {
        const filename = attachment.filename || ''
        if (!/\.pdf$/i.test(filename) || isDatrEmailAttachment(filename)) continue
        const documentKind = deerDocumentKindFromName(filename) || 'OTHER'
        const content = attachment.content
        if (!content || content.length < 100 || content.length > MAX_PDF_BYTES || content.subarray(0, 5).toString() !== '%PDF-') continue
        const sourceKey = emailAttachmentKey(mail.messageId || String(uid), filename, content)
        const [existing] = await prisma.$queryRaw<Array<{ id: string; connectionId: string | null; projectId: string | null; notificationStatus: string }>>`
          SELECT "id", "connectionId", "projectId", "notificationStatus" FROM "DeerBorderou" WHERE "businessId"=${businessId} AND "sourceKey"=${sourceKey} LIMIT 1
        `
        if (existing?.connectionId || existing?.projectId || existing?.notificationStatus === DEER_DOCUMENT_IGNORED) continue
        const multipleDossiers = directSender && isMultiDossierDeerDocument(`${subject}\n${filename}`)
        let evidence = deerEmailDossierEvidence(messageText, filename)
        const needsPdf = directSender && !multipleDossiers && !evidence.conflicting && !evidence.labelled
        const pdfText = needsPdf ? await extractDeerPdfSelectableText(content) : ''
        if (pdfText) evidence = deerPdfDossierEvidence(evidence, pdfText)
        const dossierNumber = multipleDossiers ? '' : evidence.dossierNumber
        const { beneficiary } = extractDeerEmailIdentity(messageText, dossierNumber)
        const subjectBeneficiary = pdfText && !beneficiary && sender === 'irimies.dorina@distributie-energie.ro' ? deerPvSubjectBeneficiary(subject, dossierNumber) : ''
        const recordedBeneficiary = beneficiary || subjectBeneficiary
        const association = needsPdf && !pdfText ? null : await findDeerAssociation(businessId, dossierNumber, beneficiary, evidence.labelled, subjectBeneficiary)
        const connectionId = association?.connectionId || null
        const projectId = association?.projectId || null
        if (existing) {
          if (association) {
            const updated = await prisma.$executeRaw`
              UPDATE "DeerBorderou" SET "connectionId"=${connectionId}, "projectId"=${projectId}, "documentKind"=${documentKind}, "dossierNumber"=${dossierNumber}, "beneficiary"=${recordedBeneficiary}
              WHERE "id"=${existing.id} AND "businessId"=${businessId} AND "source"='EMAIL' AND "connectionId" IS NULL AND "projectId" IS NULL
                AND "notificationStatus"<>${DEER_DOCUMENT_IGNORED}
            `
            result.corrected += updated
          }
          continue
        }
        const id = await saveDeerBorderou({
          businessId, connectionId, projectId, documentKind, documentPathname: `db:${sourceKey}`, documentData: content, documentName: filename,
          source: 'EMAIL', sourceKey, sender, subject, dossierNumber, beneficiary: recordedBeneficiary,
          receivedAt: mail.date || (message.internalDate ? new Date(message.internalDate) : new Date()),
        })
        result.imported++
        result.newDocuments.push({ id, documentName: filename, documentKind, beneficiary: recordedBeneficiary, dossierNumber, connectionId, projectId })
        if (connectionId || projectId) result.matched++
        else result.pending++
      }
    }
    return result
  } finally {
    try { await client.logout() } catch { client.close() }
  }
}
