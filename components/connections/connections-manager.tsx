'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { uploadPresigned } from '@vercel/blob/client'
import { Archive, ClipboardList, CreditCard, Eye, FileText, FileUp, LayoutGrid, List, Loader2, Mail, MessageCircle, MessageSquareText, Plus, Save, Search, ShieldCheck, Trash2, WandSparkles, X } from 'lucide-react'
import { CONNECTION_FIELD_GROUPS, CONNECTION_FIELD_LABELS, connectionFieldsSchema, defaultConnectionFields, getConnectionBeneficiaryType, isConnectionFieldVisibleForBeneficiary, normalizeConnectionBeneficiaryFields, type ConnectionBeneficiaryType, type ConnectionCaseDto, type ConnectionFields } from '@/lib/connection-fields'
import { CONNECTION_STATUSES, CONNECTION_STATUS_META, type ConnectionStatus } from '@/lib/connection-status'
import { AdminConnectionAccordion } from '@/components/connections/admin-connection-accordion'
import { CONNECTION_WHATSAPP_TEMPLATES, renderConnectionWhatsAppTemplate, type ConnectionWhatsAppTemplateKey } from '@/lib/connection-whatsapp-templates'
import { IdentityCardScanner } from '@/components/identity-cards/identity-card-scanner'
import { parseRomanianAddress } from '@/lib/romanian-address'
import { ConnectionDeerPanel } from '@/components/connections/connection-deer-panel'
import { ConnectionA3DownloadButtons, ConnectionDocumentButtons } from '@/components/connections/connection-document-buttons'
import { DEER_ACTIONS, DEER_STATUS_META } from '@/lib/deer-submission'
import { SecurePdfViewerButton } from '@/components/secure-pdf-viewer-button'
import type { ProjectDeerRegisterRow } from '@/lib/project-deer-registry'

type MunicipalityEmail = { id: string; label: string; email: string }
type DtacDraft = { subject: string; to: string; body: string; html: string }
type SaveProgress = { id: string; status: 'idle' | 'saving' | 'saved' | 'error'; error?: string }

// Legacy dossiers may omit newer CI fields. Compare their effective values so
// opening an old dossier does not trigger an unnecessary write to the server.
const fieldsEqual = (a: ConnectionFields, b: ConnectionFields) =>
  JSON.stringify(normalizeConnectionBeneficiaryFields(a)) === JSON.stringify(normalizeConnectionBeneficiaryFields(b))

type DeerActionHistoryEntry = ConnectionCaseDto['deerSubmission']['actionHistory'][number]

function deerActionHistory(item: ConnectionCaseDto): DeerActionHistoryEntry[] {
  if (item.deerSubmission.actionHistory.length) return item.deerSubmission.actionHistory
  return item.deerSubmittedAt
    ? [{ action: item.deerSubmission.action, submittedAt: item.deerSubmittedAt }]
    : []
}

type IdentificationField = 'Beneficiar' | 'CNP' | 'CUI' | 'Telefon' | 'Entitate' | 'NrRegCom' | 'ReprezentantLegal' | 'FunctieReprezentant'

function IdentificationFields({
  fields, canEdit, onTypeChange, onFieldChange, onClear,
}: {
  fields: ConnectionFields
  canEdit: boolean
  onTypeChange: (type: ConnectionBeneficiaryType) => void
  onFieldChange: (field: IdentificationField, value: string) => void
  onClear: () => void
}) {
  const type = getConnectionBeneficiaryType(fields)
  const inputs: { field: IdentificationField; label: string; inputMode?: 'numeric' | 'tel'; maxLength?: number }[] = [
    { field: 'Beneficiar', label: type === 'PF' ? 'Nume și prenume' : 'Denumire persoană juridică' },
    type === 'PF'
      ? { field: 'CNP', label: 'CNP', inputMode: 'numeric', maxLength: 13 }
      : { field: 'CUI', label: 'CUI / CIF', maxLength: 20 },
    { field: 'Telefon', label: 'Telefon', inputMode: 'tel' },
    { field: 'Entitate', label: 'Entitate / UAT' },
    ...(type === 'PJ' ? [
      { field: 'NrRegCom' as const, label: 'Nr. Registrul Comerțului (dacă există)' },
      { field: 'ReprezentantLegal' as const, label: 'Reprezentant legal (opțional)' },
      { field: 'FunctieReprezentant' as const, label: 'Funcția reprezentantului (opțional)' },
    ] : []),
  ]

  return <fieldset>
    <div className="mb-3 flex items-center justify-between">
      <legend className="text-sm font-black uppercase tracking-[.08em] text-[#0d5d8b]">Identificare</legend>
      {canEdit && <button type="button" onClick={onClear} className="inline-flex items-center gap-1 text-xs font-bold text-slate-400 hover:text-rose-500"><X size={13}/> Golește secțiunea</button>}
    </div>
    <div className="mb-3 inline-flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1" role="group" aria-label="Tip beneficiar">
      {([{ type: 'PF', label: 'Persoană fizică' }, { type: 'PJ', label: 'Persoană juridică' }] as const).map((option) => <button
        key={option.type} type="button" disabled={!canEdit} aria-pressed={type === option.type}
        onClick={() => onTypeChange(option.type)}
        className={`rounded-lg px-4 py-2 text-sm font-bold transition disabled:cursor-default ${type === option.type ? 'bg-[#0d5d8b] text-white shadow-sm' : 'text-slate-600 hover:bg-white'}`}
      >{option.label}</button>)}
    </div>
    <p className="mb-3 text-xs text-slate-500">Contractul și notificarea completează automat rubrica pentru {type === 'PF' ? 'persoană fizică' : 'persoană juridică'}.</p>
    <div className="grid gap-3 md:grid-cols-2">{inputs.map(({ field, label, inputMode, maxLength }) => <label key={field} className="text-xs font-bold text-slate-500">
      {label}<input disabled={!canEdit} value={fields[field]} onChange={(event) => onFieldChange(field, event.target.value)} inputMode={inputMode} maxLength={maxLength} className="input-field mt-1.5 w-full bg-white disabled:bg-slate-50 disabled:text-slate-700"/>
    </label>)}</div>
  </fieldset>
}


export function ConnectionsManager({ initialCases, projectRegisterRows, canManage, canEditDeerDate, onAddReception }: { initialCases: ConnectionCaseDto[]; projectRegisterRows: ProjectDeerRegisterRow[]; canManage: boolean; canEditDeerDate: boolean; onAddReception?: (item: ConnectionCaseDto) => void }) {
  const [items, setItems] = useState(initialCases)
  const [selectedId, setSelectedId] = useState(initialCases[0]?.id || '')
  const selected = items.find((item) => item.id === selectedId) || null
  const [draft, setDraft] = useState<ConnectionFields>(normalizeConnectionBeneficiaryFields(selected?.fields || defaultConnectionFields()))
  const [saveProgress, setSaveProgress] = useState<SaveProgress | null>(null)
  const localDraftsRef = useRef(new Map<string, ConnectionFields>())
  const pendingSaveRef = useRef(new Map<string, { id: string; fields: ConnectionFields; manual: boolean }>())
  const activeSaveRef = useRef<{ id: string; fields: ConnectionFields; manual: boolean } | null>(null)
  const saveWaitersRef = useRef(new Map<string, Array<{ fields: ConnectionFields; resolve: () => void; reject: (error: Error) => void }>>())
  const saveRunningRef = useRef(false)
  const draftRef = useRef(draft)
  const selectedIdRef = useRef(selectedId)
  const itemsRef = useRef(items)
  draftRef.current = draft
  selectedIdRef.current = selectedId
  itemsRef.current = items
  const [query, setQuery] = useState('')
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list')
  const [showRegister, setShowRegister] = useState(false)
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [ciOpen, setCiOpen] = useState(false)
  const [deerOpen, setDeerOpen] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const [whatsAppOpen, setWhatsAppOpen] = useState(false)
  const [messageConnectionId, setMessageConnectionId] = useState(initialCases[0]?.id || '')
  const [messageTemplate, setMessageTemplate] = useState<ConnectionWhatsAppTemplateKey>('PROGRAMMED')
  const [messageText, setMessageText] = useState('')
  const [municipalityEmail, setMunicipalityEmail] = useState('')
  const [municipalityLabel, setMunicipalityLabel] = useState('')
  const [municipalityEmails, setMunicipalityEmails] = useState<MunicipalityEmail[]>([])
  const [dtacDraft, setDtacDraft] = useState<DtacDraft | null>(null)
  const [dtacCopied, setDtacCopied] = useState(false)
  const [dtacCopyError, setDtacCopyError] = useState('')
  const [dtacSaving, setDtacSaving] = useState(false)
  const [dtacSaved, setDtacSaved] = useState(false)

  useEffect(() => { setDtacDraft(null); setDtacCopied(false); setDtacSaved(false) }, [messageConnectionId, municipalityEmail])

  useEffect(() => {
    // Move drafts written by older releases into memory and remove identity data
    // from browser storage. New edits remain in memory until saved to the server.
    for (const item of initialCases) {
      try {
        const key = `elmont:bransament-draft:${item.id}`
        const raw = sessionStorage.getItem(key)
        if (!raw) continue
        const parsed = connectionFieldsSchema.safeParse(JSON.parse(raw))
        if (parsed.success && !fieldsEqual(parsed.data, item.fields)) localDraftsRef.current.set(item.id, parsed.data)
        sessionStorage.removeItem(key)
      } catch { /* Ignore unavailable or invalid legacy browser storage. */ }
    }
  // Only migrate data present when this editor opens.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const previous = itemsRef.current.find((item) => item.id === selectedId)
    setItems(initialCases)
    const next = initialCases.find((item) => item.id === selectedId) || initialCases[0]
    setSelectedId(next?.id || '')
    setDraft((current) => {
      if (!next) return defaultConnectionFields()
      const local = localDraftsRef.current.get(next.id)
      if (local) return local
      if (previous?.id === next.id && !fieldsEqual(current, previous.fields)) return current
      return normalizeConnectionBeneficiaryFields(next.fields)
    })
  }, [initialCases])

  useEffect(() => {
    if (!canManage || !selectedId) return
    const currentCase = items.find((item) => item.id === selectedId)
    if (!currentCase) return
    if (fieldsEqual(draft, currentCase.fields)) {
      const active = activeSaveRef.current
      if (active?.id === selectedId && !fieldsEqual(active.fields, draft)) {
        localDraftsRef.current.set(selectedId, { ...draft })
        pendingSaveRef.current.set(selectedId, { id: selectedId, fields: { ...draft }, manual: false })
        return
      }
      localDraftsRef.current.delete(selectedId)
      pendingSaveRef.current.delete(selectedId)
      return
    }
    localDraftsRef.current.set(selectedId, { ...draft })
    setSaveProgress((current) => current?.id === selectedId && (current.status === 'error' || current.status === 'saving') ? current : { id: selectedId, status: 'idle' })
    const timer = window.setTimeout(() => queueSave(selectedId, draft, false), 25_000)
    return () => window.clearTimeout(timer)
  }, [draft, selectedId, items, canManage])

  useEffect(() => {
    if (!canManage) return
    const warnAboutUnsavedChanges = (event: BeforeUnloadEvent) => {
      const currentCase = itemsRef.current.find((item) => item.id === selectedIdRef.current)
      const currentIsDirty = currentCase && !fieldsEqual(draftRef.current, currentCase.fields)
      if (!currentIsDirty && !localDraftsRef.current.size && !pendingSaveRef.current.size && !activeSaveRef.current) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnAboutUnsavedChanges)
    return () => window.removeEventListener('beforeunload', warnAboutUnsavedChanges)
  }, [canManage])

  useEffect(() => {
    fetch('/api/bransamente/municipality-emails')
      .then((response) => response.ok ? response.json() : [])
      .then((contacts: MunicipalityEmail[]) => setMunicipalityEmails(Array.isArray(contacts) ? contacts : []))
      .catch(() => undefined)
  }, [])

  const visible = useMemo(() => items.filter((item) => {
    const haystack = `${item.nib} ${item.sequenceNumber} ${item.fields.Beneficiar} ${item.fields.Telefon} ${item.fields.ATR} ${item.fields.Amplasament}`.toLocaleLowerCase('ro-RO')
    return haystack.includes(query.toLocaleLowerCase('ro-RO'))
  }), [items, query])

  function select(item: ConnectionCaseDto) {
    if (item.id === selectedId) return
    if (selected && !fieldsEqual(draft, selected.fields)) {
      localDraftsRef.current.set(selected.id, { ...draft })
      queueSave(selected.id, draft, false)
    }
    setSelectedId(item.id)
    setDraft(localDraftsRef.current.get(item.id) || normalizeConnectionBeneficiaryFields(item.fields))
    setSaveProgress(null)
    setNotice('')
    setCiOpen(false)
    setDeerOpen(false)
  }

  async function createCase(file?: File) {
    if (!canManage) return
    if (file && file.type !== 'application/pdf') return alert('ATR-ul trebuie să fie PDF.')
    if (file && file.size > 20 * 1024 * 1024) return alert('ATR-ul poate avea maximum 20 MB.')
    const contractNumber = window.prompt('Introdu Numărul contractului pentru acest branșament:')?.trim()
    if (!contractNumber) return
    if (!/\d/.test(contractNumber)) return alert('Numărul contractului trebuie să conțină cel puțin o cifră.')
    const contractSequence = Number.parseInt(contractNumber.match(/\d+/)?.[0] || '0', 10)
    const existing = file ? items.find((item) => item.sequenceNumber === contractSequence || item.fields.NrContract.trim() === contractNumber) : undefined
    setBusy('create')
    setNotice(existing ? `Actualizez ${existing.nib} din ATR-ul nou…` : file ? 'Citesc ATR-ul…' : 'Creez fișa…')
    try {
      const fields: ConnectionFields = existing
        ? normalizeConnectionBeneficiaryFields(existing.fields)
        : defaultConnectionFields()
      fields.NrContract = contractNumber
      let atrPathname: string | null = null
      let atrName: string | null = null
      if (file) {
        try {
          const { analyzeAtrInBrowser } = await import('@/lib/browser-atr-ocr')
          const ocr = await analyzeAtrInBrowser(file, setNotice)
          const hints = parseRomanianAddress(ocr.customerAddress || ocr.workAddress)
          if (ocr.customerName) fields.Beneficiar = ocr.customerName
          if (!existing && ocr.customerName && !ocr.customerId) fields.TipBeneficiar = getConnectionBeneficiaryType({ Beneficiar: ocr.customerName })
          if (ocr.customerPhone) fields.Telefon = ocr.customerPhone
          if (ocr.customerId) {
            const beneficiaryType = getConnectionBeneficiaryType({ Beneficiar: ocr.customerName || fields.Beneficiar, CnpCif: ocr.customerId })
            fields.TipBeneficiar = beneficiaryType
            fields.CnpCif = ocr.customerId
            if (beneficiaryType === 'PF') fields.CNP = ocr.customerId
            else fields.CUI = ocr.customerId
          }
          if (ocr.workAddress) {
            fields.Amplasament = ocr.workAddress
            fields.AmplasamentA3 = ocr.workAddress
          }
          const atrLabel = [ocr.atrNumber && `nr. ${ocr.atrNumber}`, ocr.atrDate && `din ${ocr.atrDate}`].filter(Boolean).join(' ')
          if (atrLabel) fields.ATR = atrLabel
          if (ocr.pta) fields.PTA = ocr.pta
          if (ocr.solution) fields.Solutia = ocr.solution
          if (hints.county) fields.Judet = hints.county
          if (hints.city) fields.Oras = hints.city
          if (hints.village) fields.Sat = hints.village
          if (hints.street) fields.Strada = hints.street
          if (hints.number) fields.Nr = hints.number
          if (hints.block) fields.Bloc = hints.block
          if (hints.apartment) fields.Ap = hints.apartment
        } catch {
          setNotice('OCR-ul nu a găsit toate datele. ATR-ul se salvează și completezi manual.')
        }
        setNotice(existing ? 'Înlocuiesc ATR-ul și actualizez dosarul…' : 'Salvez ATR-ul în dosar…')
        const blob = await uploadPresigned(`bransamente/${crypto.randomUUID()}/${file.name}`, file, { access: 'private', handleUploadUrl: '/api/bransamente/upload' })
        atrPathname = blob.pathname
        atrName = file.name
      }
      const response = await fetch('/api/bransamente', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: normalizeConnectionBeneficiaryFields(fields), atrPathname, atrName, overwriteExisting: Boolean(file) }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || 'Fișa nu a putut fi creată.')
      window.location.reload()
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Fișa nu a putut fi creată.')
      setBusy('')
      setNotice('')
    }
  }
  function settleSaveWaiters(id: string, fields: ConnectionFields, error?: Error) {
    const waiters = saveWaitersRef.current.get(id) || []
    const remaining = waiters.filter((waiter) => {
      if (!fieldsEqual(waiter.fields, fields)) return true
      if (error) waiter.reject(error)
      else waiter.resolve()
      return false
    })
    if (remaining.length) saveWaitersRef.current.set(id, remaining)
    else saveWaitersRef.current.delete(id)
  }

  function queueSave(id: string, fields: ConnectionFields, manual: boolean) {
    if (!canManage) return
    const active = activeSaveRef.current
    if (active?.id === id && fieldsEqual(active.fields, fields)) {
      active.manual ||= manual
      return
    }
    const currentCase = itemsRef.current.find((item) => item.id === id)
    if (active?.id !== id && currentCase && fieldsEqual(currentCase.fields, fields)) {
      pendingSaveRef.current.delete(id)
      localDraftsRef.current.delete(id)
      if (manual) setSaveProgress({ id, status: 'saved' })
      settleSaveWaiters(id, fields)
      return
    }
    const pending = pendingSaveRef.current.get(id)
    if (pending && fieldsEqual(pending.fields, fields)) {
      pending.manual ||= manual
      return
    }
    localDraftsRef.current.set(id, { ...fields })
    pendingSaveRef.current.set(id, { id, fields: { ...fields }, manual })
    void flushQueuedSaves()
  }

  async function flushQueuedSaves() {
    if (saveRunningRef.current) return
    saveRunningRef.current = true
    try {
      while (pendingSaveRef.current.size) {
        const job = pendingSaveRef.current.values().next().value!
        pendingSaveRef.current.delete(job.id)
        activeSaveRef.current = job
        setSaveProgress({ id: job.id, status: 'saving' })
        try {
          const response = await fetch(`/api/bransamente/${job.id}`, {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: job.fields }),
          })
          const body = await response.json().catch(() => ({}))
          if (!response.ok) throw new Error(body.error || 'Datele nu au putut fi salvate.')
          setItems((current) => current.map((item) => item.id === job.id ? {
            ...item, fields: job.fields, nib: body.nib || item.nib,
            sequenceNumber: body.sequenceNumber || item.sequenceNumber, updatedAt: new Date().toISOString(),
          } : item).sort((a, b) => b.sequenceNumber - a.sequenceNumber))
          const local = localDraftsRef.current.get(job.id)
          if (local && fieldsEqual(local, job.fields)) localDraftsRef.current.delete(job.id)
          settleSaveWaiters(job.id, job.fields)
          if (selectedIdRef.current === job.id) {
            setSaveProgress({ id: job.id, status: fieldsEqual(draftRef.current, job.fields) ? 'saved' : 'idle' })
            if (job.manual) setNotice(`Date salvate. Identificare actuală: ${body.nib || ''}.`)
          }
        } catch (error) {
          settleSaveWaiters(job.id, job.fields, error instanceof Error ? error : new Error('Datele nu au putut fi salvate.'))
          if (selectedIdRef.current === job.id) {
            const message = error instanceof Error ? error.message : 'Datele nu au putut fi salvate.'
            setSaveProgress({ id: job.id, status: 'error', error: message })
            if (job.manual) setNotice(message)
          }
        } finally { activeSaveRef.current = null }
      }
    } finally { saveRunningRef.current = false }
  }

  function save() {
    if (!selected || !canManage) return
    queueSave(selected.id, draft, true)
  }

  function saveBeforeMessage(id: string, fields: ConnectionFields) {
    return new Promise<void>((resolve, reject) => {
      const waiters = saveWaitersRef.current.get(id) || []
      waiters.push({ fields: { ...fields }, resolve, reject })
      saveWaitersRef.current.set(id, waiters)
      queueSave(id, fields, false)
    })
  }

  async function changeStatus(status: ConnectionStatus) {
    if (!selected || !canManage) return
    setBusy('status')
    const response = await fetch(`/api/bransamente/${selected.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) })
    const body = await response.json().catch(() => ({}))
    setBusy('')
    if (!response.ok) return alert(body.error || 'Stadiul nu a putut fi salvat.')
    setItems((current) => current.map((item) => item.id === selected.id ? { ...item, status, updatedAt: new Date().toISOString() } : item))
    setNotice(`Stadiu actualizat: ${CONNECTION_STATUS_META[status].label}.`)
    if (status === 'PROGRAMAT') openWhatsAppCenter('PROGRAMMED', selected.id)
  }
  function templateText(key: ConnectionWhatsAppTemplateKey, connectionId: string) {
    const item = items.find((entry) => entry.id === connectionId)
    if (!item) return ''
    const fields = selected?.id === item.id ? draft : item.fields
    return renderConnectionWhatsAppTemplate(key, { nib: item.nib, fields })
  }

  function openWhatsAppCenter(key: ConnectionWhatsAppTemplateKey = 'PROGRAMMED', connectionId = selected?.id || items[0]?.id || '') {
    if (!connectionId) return alert('Nu există branșamente disponibile.')
    setMessageConnectionId(connectionId)
    setMessageTemplate(key)
    setMessageText(templateText(key, connectionId))
    const item = items.find((entry) => entry.id === connectionId)
    const entity = item?.fields.Entitate?.trim() || ''
    const saved = municipalityEmails.find((contact) => entity && contact.label.toLocaleLowerCase('ro-RO').includes(entity.toLocaleLowerCase('ro-RO')))
    setMunicipalityLabel(entity)
    setMunicipalityEmail(saved?.email || '')
    setWhatsAppOpen(true)
  }

  function chooseMessageConnection(connectionId: string) {
    setMessageConnectionId(connectionId)
    setMessageText(templateText(messageTemplate, connectionId))
    const item = items.find((entry) => entry.id === connectionId)
    const entity = item?.fields.Entitate?.trim() || ''
    const saved = municipalityEmails.find((contact) => entity && contact.label.toLocaleLowerCase('ro-RO').includes(entity.toLocaleLowerCase('ro-RO')))
    setMunicipalityLabel(entity)
    setMunicipalityEmail(saved?.email || '')
  }

  function chooseMessageTemplate(key: ConnectionWhatsAppTemplateKey) {
    setMessageTemplate(key)
    setMessageText(templateText(key, messageConnectionId))
  }

  async function sendWhatsAppMessage() {
    const item = items.find((entry) => entry.id === messageConnectionId)
    if (!item || !canManage) return
    const fields = selected?.id === item.id ? draft : item.fields
    if (!fields.Telefon.trim()) return alert('Branșamentul selectat nu are număr de telefon.')
    if (!messageText.trim()) return alert('Mesajul este gol.')
    setBusy('whatsapp')
    setNotice('Trimit mesajul WhatsApp…')
    try {
      if (selected?.id === item.id && !fieldsEqual(draft, item.fields)) {
        await saveBeforeMessage(item.id, draft)
      }
      const response = await fetch(`/api/bransamente/${item.id}/send-whatsapp`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: messageText }) })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || 'Mesajul nu a putut fi trimis.')
      if (body.sent) setNotice('Mesajul WhatsApp a fost trimis beneficiarului.')
      else if (body.fallbackUrl) {
        window.open(body.fallbackUrl, '_blank', 'noopener,noreferrer')
        setNotice('Am deschis WhatsApp cu mesajul completat. Verifică și apasă Trimite.')
      }
      setWhatsAppOpen(false)
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Mesajul nu a putut fi trimis.')
      setNotice('')
    } finally { setBusy('') }
  }
  async function sendSmsMessage() {
    const item = items.find((entry) => entry.id === messageConnectionId)
    if (!item || !canManage) return
    const fields = selected?.id === item.id ? draft : item.fields
    if (!fields.Telefon.trim()) return alert('Branșamentul selectat nu are număr de telefon.')
    if (!messageText.trim() || messageText.length > 1200) return alert('Mesajul SMS trebuie să aibă între 1 și 1200 de caractere.')
    setBusy('sms')
    setNotice('Trimit SMS-ul către telefonul gateway…')
    try {
      if (selected?.id === item.id && !fieldsEqual(draft, item.fields)) {
        await saveBeforeMessage(item.id, draft)
      }
      const response = await fetch(`/api/bransamente/${item.id}/send-sms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: messageText }) })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || 'SMS-ul nu a putut fi pus în coadă.')
      setNotice('SMS-ul a fost pus în coadă. Verifică starea Trimis pe sms.elmont.ro.')
      setWhatsAppOpen(false)
    } catch (error) {
      alert(error instanceof Error ? error.message : 'SMS-ul nu a putut fi trimis.')
      setNotice('')
    } finally { setBusy('') }
  }
  async function saveMunicipalityEmail() {
    if (!municipalityLabel.trim() || !municipalityEmail.trim()) return alert('Completează denumirea primăriei și adresa de e-mail.')
    setBusy('municipality-email')
    try {
      const response = await fetch('/api/bransamente/municipality-emails', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label: municipalityLabel, email: municipalityEmail }) })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || 'Adresa nu a putut fi salvată.')
      setMunicipalityEmails((current) => [...current.filter((contact) => contact.id !== body.id && contact.email !== body.email), body].sort((a, b) => a.label.localeCompare(b.label, 'ro')))
      setMunicipalityEmail(body.email)
      setMunicipalityLabel(body.label)
      setNotice('Adresa primăriei a fost salvată în agendă.')
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Adresa nu a putut fi salvată.')
    } finally { setBusy('') }
  }

  async function deleteMunicipalityEmail() {
    const contact = municipalityEmails.find((item) => item.email === municipalityEmail)
    if (!contact || !confirm(`Ștergi din agendă ${contact.label} – ${contact.email}?`)) return
    setBusy('municipality-email')
    try {
      const response = await fetch(`/api/bransamente/municipality-emails?id=${encodeURIComponent(contact.id)}`, { method: 'DELETE' })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || 'Adresa nu a putut fi ștearsă.')
      setMunicipalityEmails((current) => current.filter((item) => item.id !== contact.id))
      setMunicipalityEmail('')
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Adresa nu a putut fi ștearsă.')
    } finally { setBusy('') }
  }

  function prepareYahooDtacDraft() {
    const item = items.find((entry) => entry.id === messageConnectionId)
    if (!item || !canManage) return
    const fields = selected?.id === item.id ? draft : item.fields
    const beneficiary = fields.Beneficiar.trim() || 'BENEFICIAR'
    const location = fields.Amplasament.trim() || fields.AmplasamentA3.trim() || 'amplasament necompletat'
    const subject = `⚡DTAC - ${beneficiary}`
    const body = [
      'Bună ziua,',
      '',
      `Vă transmitem atașată documentația DTAC pentru beneficiarul ${beneficiary}, aferentă amplasamentului ${location}.`,
      'Beneficiarul se va prezenta pentru achitarea taxei. După achitarea acesteia, vă rugăm să ne transmiteți autorizația scanată la această adresă de e-mail.',
      'Vă mulțumim pentru sprijin și colaborare.',
      '',
      'Cu stimă,',
      '',
      '────────────────────────────────────────────────',
      'S.C. ELMONT S.A. ZALĂU',
      '☎ Tel. fix/fax: 0260 611 192',
      '📍 Adresa: Str. 22 Decembrie 1989 nr. 113, Zalău, jud. Sălaj',
      '=============================================',
      '🖥 Dep. Proiectare',
      '0730 004 210 - sing. Berar L.',
      '0727 700 062 - tehn. Ianchis I.',
      '=============================================',
    ].join('\r\n')
    const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] || character)
    const html = `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.48;color:#111">
      <p style="margin:0 0 2px"><em>Bună ziua,</em></p>
      <p style="margin:0">Vă transmitem atașată documentația DTAC pentru beneficiarul <strong>${escapeHtml(beneficiary)}</strong>, aferentă amplasamentului <strong>${escapeHtml(location)}</strong>.<br>
      Beneficiarul se va prezenta pentru achitarea taxei. După achitarea acesteia, vă rugăm să ne transmiteți <strong><em>autorizația scanată</em></strong> la această adresă de e-mail.<br>
      Vă mulțumim pentru sprijin și colaborare.</p>
      <p style="margin:24px 0 40px"><em>Cu stimă,</em></p>
      <div style="border-top:2px solid #172b3d;padding-top:5px;font-size:13px;line-height:1.7">
        <strong style="font-size:16px">S.C. ELMONT S.A. ZALĂU</strong><br>
        ☎ Tel. fix/fax: 0260 611 192<br>
        📍 Adresa: Str. 22 Decembrie 1989 nr. 113, Zalău, jud. Sălaj<br>
        =============================================<br>
        🖥 Dep. Proiectare<br>
        0730 004 210 - sing. Berar L.<br>
        <strong>0727 700 062 - tehn. Ianchis I.</strong><br>
        =============================================
      </div>
    </div>`
    setDtacDraft({ subject, to: municipalityEmail.trim(), body, html })
    setDtacCopied(false)
    setDtacCopyError('')
    setDtacSaved(false)
  }

  async function saveYahooDtacDraft() {
    if (!dtacDraft || dtacSaving) return
    if (!dtacDraft.to) { setDtacCopyError('Completează adresa de e-mail a primăriei.'); return }
    setDtacSaving(true)
    setDtacCopyError('')
    try {
      const response = await fetch('/api/bransamente/dtac-draft', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dtacDraft),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.error || 'Schița nu a putut fi salvată în Yahoo.')
      setDtacSaved(true)
    } catch (error) {
      setDtacCopyError(error instanceof Error ? error.message : 'Schița nu a putut fi salvată în Yahoo.')
    } finally { setDtacSaving(false) }
  }

  async function copyYahooDtacDraft() {
    if (!dtacDraft) return
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([dtacDraft.html], { type: 'text/html' }),
        'text/plain': new Blob([dtacDraft.body], { type: 'text/plain' }),
      })])
      setDtacCopied(true)
      setDtacCopyError('')
    } catch {
      setDtacCopied(false)
      setDtacCopyError('Browserul a blocat copierea. Permite accesul la clipboard și apasă din nou.')
    }
  }

  function openYahooDtacDraft() {
    if (!dtacDraft || !dtacCopied) return
    const query = new URLSearchParams({ subject: dtacDraft.subject })
    if (dtacDraft.to) query.set('to', dtacDraft.to)
    window.open(`https://compose.mail.yahoo.com/?${query.toString()}`, '_blank', 'noopener,noreferrer')
  }
  async function remove() {
    if (!selected || !canManage || !confirm(`Ștergi definitiv dosarul ${selected.fields.Beneficiar || 'fără nume'}?`)) return
    setBusy('delete')
    const response = await fetch(`/api/bransamente/${selected.id}`, { method: 'DELETE' })
    setBusy('')
    if (!response.ok) return alert('Dosarul nu a putut fi șters.')
    pendingSaveRef.current.delete(selected.id)
    localDraftsRef.current.delete(selected.id)
    const remaining = items.filter((item) => item.id !== selected.id)
    setItems(remaining)
    setSelectedId(remaining[0]?.id || '')
    setDraft(normalizeConnectionBeneficiaryFields(remaining[0]?.fields || defaultConnectionFields()))
  }

  function changeBeneficiaryType(type: ConnectionBeneficiaryType) {
    if (!canManage) return
    setDraft((current) => normalizeConnectionBeneficiaryFields({
      ...current,
      TipBeneficiar: type,
      CnpCif: type === 'PF' ? current.CNP : current.CUI,
    }))
    if (type === 'PJ') setCiOpen(false)
  }

  function changeIdentificationField(field: IdentificationField, value: string) {
    if (!canManage) return
    setDraft((current) => normalizeConnectionBeneficiaryFields({
      ...current,
      [field]: value,
      ...(field === (getConnectionBeneficiaryType(current) === 'PF' ? 'CNP' : 'CUI') ? { CnpCif: value } : {}),
    }))
  }

  function changeConnectionField(field: keyof ConnectionFields, value: string) {
    if (!canManage) return
    setDraft((current) => ({
      ...current,
      [field]: value,
      ...(field === 'NrSX' ? { CiNumar: value } : {}),
      ...(field === 'DataSX' ? { CiValabilaDeLa: value } : {}),
      ...(field === 'DataExpirareSX' ? { CiValabilaPanaLa: value } : {}),
    }))
  }

  function clearIdentification() {
    if (!canManage) return
    setDraft((current) => ({
      ...current,
      TipBeneficiar: 'PF', Beneficiar: '', CNP: '', CUI: '', CnpCif: '', Telefon: '', Entitate: '',
      NrRegCom: '', ReprezentantLegal: '', FunctieReprezentant: '',
    }))
    setCiOpen(false)
  }

  function clearGroup(fields: readonly string[]) {
    if (!canManage) return
    const allFields = fields.includes('NrSX') ? [...fields, 'CiSerie', 'CiNumar', 'CiEmisaDe', 'CiValabilaDeLa', 'CiValabilaPanaLa'] : fields
    setDraft((current) => ({ ...current, ...Object.fromEntries(allFields.map((field) => [field, ''])) } as ConnectionFields))
  }

  const documentDirty = Boolean(canManage && selected && (
    !fieldsEqual(draft, selected.fields)
    || (saveProgress?.id === selected.id && saveProgress.status === 'saving')
  ))

  return <div>
    <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
      <div><span className="text-xs font-black uppercase tracking-[.16em] text-[#197fb5]">Documentații electrice</span><h1 className="mt-1 text-3xl font-bold tracking-tight text-[#082b4d]">Branșamente</h1><p className="mt-1 text-sm text-slate-500">ATR → verificare date → contract, notificare și dosar A3.</p></div>
      <div className="flex flex-wrap items-center gap-2"><div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm" aria-label="Mod de vizualizare"><button type="button" onClick={() => setViewMode('list')} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-bold ${viewMode === 'list' ? 'bg-[#0d5d8b] text-white' : 'text-slate-500 hover:bg-slate-50'}`} title="Lista compacta"><List size={17}/><span className="hidden sm:inline">Lista</span></button><button type="button" onClick={() => setViewMode('grid')} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-bold ${viewMode === 'grid' ? 'bg-[#0d5d8b] text-white' : 'text-slate-500 hover:bg-slate-50'}`} title="Grila extinsa"><LayoutGrid size={17}/><span className="hidden sm:inline">Grila</span></button></div><button type="button" onClick={()=>setShowRegister((value)=>!value)} className={`btn-secondary inline-flex items-center gap-2 ${showRegister ? '!border-[#197fb5] !bg-[#edf7fc]' : ''}`}><ClipboardList size={17}/> Registru DEER</button>{canManage ? <><button onClick={()=>openWhatsAppCenter('PROGRAMMED')} disabled={!!busy || !items.length} className="btn-secondary inline-flex items-center gap-2"><MessageCircle size={17}/> Mesaje și e-mail</button><input ref={fileInput} type="file" accept="application/pdf,.pdf" className="sr-only" onChange={(event) => createCase(event.target.files?.[0])}/><button onClick={() => fileInput.current?.click()} disabled={!!busy} className="btn-primary inline-flex items-center gap-2">{busy === 'create' ? <Loader2 size={17} className="animate-spin"/> : <FileUp size={17}/>} Încarcă ATR</button><button onClick={() => createCase()} disabled={!!busy} className="btn-secondary inline-flex items-center gap-2"><Plus size={17}/> Fișă fără ATR</button></> : <span className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-4 py-2 text-sm font-bold text-slate-600"><Eye size={16}/> Mod vizualizare</span>}</div>
    </header>
    {showRegister && <section className="mb-5 overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4"><div><h2 className="font-bold text-[#082b4d]">Registrul branșamentelor / dosarelor DEER</h2><p className="text-xs text-slate-500">Pentru fiecare dosar sunt afișate toate acțiunile depuse și data fiecăreia.</p></div><span className="rounded-full bg-[#edf7fc] px-3 py-1 text-xs font-black text-[#0d5d8b]">{items.length} dosare</span></div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1250px] border-collapse text-left text-sm">
          <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
            <tr><th className="px-4 py-3">Nr.</th><th className="px-4 py-3">NIB</th><th className="px-4 py-3">Beneficiar</th><th className="px-4 py-3">CNP / CIF</th><th className="px-4 py-3">ATR</th><th className="px-4 py-3">Stadiu</th><th className="px-4 py-3">Înregistrat</th><th className="px-4 py-3">Ultima depunere</th><th className="px-4 py-3">Acțiuni DEER și date</th></tr>
          </thead>
          <tbody>{items.map((item) => {
            const history = deerActionHistory(item)
            return <tr key={item.id} className="border-t border-slate-100 align-top text-slate-700">
              <td className="px-4 py-3 font-black text-[#197fb5]">{item.sequenceNumber}</td>
              <td className="px-4 py-3 font-bold text-[#082b4d]">{item.nib}</td>
              <td className="px-4 py-3 font-semibold">{item.fields.Beneficiar || '—'}</td>
              <td className="px-4 py-3">{item.fields.CnpCif || '—'}</td>
              <td className="max-w-[220px] truncate px-4 py-3" title={item.fields.ATR}>{item.fields.ATR || '—'}</td>
              <td className="px-4 py-3"><span className="inline-flex shrink-0 whitespace-nowrap rounded-full px-2 py-1 text-[10px] font-black text-white" style={{ backgroundColor: CONNECTION_STATUS_META[item.status].color }}>{CONNECTION_STATUS_META[item.status].label}</span></td>
              <td className="whitespace-nowrap px-4 py-3">{new Date(item.createdAt).toLocaleDateString('ro-RO', { timeZone: 'Europe/Bucharest' })}</td>
              <td className="whitespace-nowrap px-4 py-3">{item.deerSubmittedAt ? new Date(`${item.deerSubmittedAt}T00:00:00`).toLocaleDateString('ro-RO', { timeZone: 'Europe/Bucharest' }) : 'Nepredat'}</td>
              <td className="px-4 py-3">
                <div className="flex min-w-[300px] flex-col gap-2">
                  {history.length ? history.map((entry, index) => <div key={`${entry.action}-${entry.submittedAt}-${index}`} className="flex items-start justify-between gap-3 rounded-lg bg-slate-50 px-2.5 py-2">
                    <strong className="text-xs text-[#082b4d]">{DEER_ACTIONS.find(([value]) => value === entry.action)?.[1] || entry.action}</strong>
                    <span className="shrink-0 text-xs font-bold text-[#197fb5]">{new Date(`${entry.submittedAt}T00:00:00`).toLocaleDateString('ro-RO', { timeZone: 'Europe/Bucharest' })}</span>
                  </div>) : <span className="text-xs text-slate-400">Nicio acțiune depusă</span>}
                  <span className="text-xs text-slate-500">{item.deerSubmission.registrationNumber || item.deerSubmission.dossierNumber || 'Fără număr DEER'}</span>
                </div>
              </td>
            </tr>
          })}</tbody>
        </table>
      </div>
      <div className="border-t border-slate-200 px-5 py-4"><h3 className="font-bold text-[#082b4d]">Proiecte în registrul DEER</h3><p className="text-xs text-slate-500">Deschide proiectul pentru a înregistra acțiunile depuse și datele lor.</p></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm"><thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Proiect</th><th className="px-4 py-3">Beneficiar</th><th className="px-4 py-3">Nr. dosar / ATR</th><th className="px-4 py-3">Ultima depunere</th><th className="px-4 py-3">Acțiuni DEER</th><th className="px-4 py-3">Deschide</th></tr></thead><tbody>{projectRegisterRows.map((project) => <tr key={project.id} className="border-t border-slate-100 align-top"><td className="px-4 py-3 font-bold text-[#082b4d]">{project.name}</td><td className="px-4 py-3">{project.beneficiary || '—'}</td><td className="px-4 py-3">{project.entry?.deerSubmission.dossierNumber || '—'}</td><td className="whitespace-nowrap px-4 py-3">{project.entry?.deerSubmittedAt ? new Date(`${project.entry.deerSubmittedAt}T00:00:00`).toLocaleDateString('ro-RO') : 'Nepredat'}</td><td className="px-4 py-3 text-xs">{project.entry?.deerSubmission.actionHistory.length ? project.entry.deerSubmission.actionHistory.map((action) => `${DEER_ACTIONS.find(([value]) => value === action.action)?.[1] || action.action} (${new Date(`${action.submittedAt}T00:00:00`).toLocaleDateString('ro-RO')})`).join(' · ') : 'Nicio acțiune depusă'}</td><td className="px-4 py-3"><a className="btn-secondary whitespace-nowrap !px-3 !py-1 text-xs" href={`/dashboard/formulare?tab=DEER&project=${encodeURIComponent(project.id)}&register=1`}>Registru DEER</a></td></tr>)}{!projectRegisterRows.length && <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-400">Nu există proiecte.</td></tr>}</tbody></table></div>
    </section>}
    {!canManage && viewMode === 'list' ? <AdminConnectionAccordion items={visible} query={query} onQueryChange={setQuery}/> : <div className={`grid min-h-[720px] overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-sm ${viewMode === 'list' ? 'xl:grid-cols-[300px_minmax(0,1fr)]' : 'grid-cols-1'}`}>
      <aside className={`border-b border-slate-200 bg-[#f5f9fc] p-4 ${viewMode === 'list' ? 'xl:border-b-0 xl:border-r' : ''}`}>
        <div className="mb-3 flex items-center justify-between"><div><p className="font-bold text-[#082b4d]">Istoric dosare</p><p className="text-xs text-slate-500">{items.length} înregistrări</p></div><Archive size={19} className="text-[#197fb5]"/></div>
        <label className="mb-4 flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2"><Search size={15} className="text-slate-400"/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Caută beneficiar…" className="min-w-0 flex-1 bg-transparent text-sm outline-none"/></label>
        <div className={viewMode === 'grid' ? 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4' : 'space-y-2 xl:max-h-[620px] xl:overflow-y-auto xl:pr-1'}>{visible.map((item) => <button key={item.id} onClick={() => select(item)} className={`w-full rounded-2xl border p-3 text-left transition ${item.id === selectedId ? 'border-[#78bfe1] bg-white shadow-sm' : 'border-transparent bg-[#e9f1f8] hover:border-slate-200 hover:bg-white'}`}><div className="mb-1 flex items-center justify-between gap-2"><span className="text-[10px] font-black text-[#197fb5]">#{item.sequenceNumber} / {item.nib}</span><span className="h-2 w-2 rounded-full" style={{ backgroundColor: CONNECTION_STATUS_META[item.status].color }}/></div><p className="truncate text-sm font-black text-[#082b4d]">{item.fields.Beneficiar || 'Beneficiar necompletat'}</p><p className="mt-1 truncate text-xs text-slate-500">{item.fields.ATR || item.atrName || 'Fișă fără ATR'}</p>{viewMode === 'grid' && <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-200/70 pt-3"><span className="truncate text-xs font-semibold text-slate-500">{item.fields.Telefon || 'Telefon necompletat'}</span><span className="shrink-0 rounded-full px-2 py-1 text-[10px] font-black text-white" style={{ backgroundColor: CONNECTION_STATUS_META[item.status].color }}>{CONNECTION_STATUS_META[item.status].label}</span></div>}<p className="mt-1 text-[11px] text-slate-400">{new Date(item.updatedAt).toLocaleString('ro-RO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Bucharest' })}</p></button>)}{!visible.length && <p className="rounded-2xl border border-dashed border-slate-300 p-5 text-center text-sm text-slate-500">Niciun dosar găsit.</p>}</div>
      </aside>
      <section className="min-w-0 p-5 lg:p-7">{selected ? <>
        <div className="mb-6 flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-5"><div><div className="flex items-center gap-2"><WandSparkles size={20} className="text-[#197fb5]"/><h2 className="text-xl font-bold text-[#082b4d]">{draft.Beneficiar || 'Fișă branșament'}</h2></div><div className="mt-2 flex flex-wrap items-center gap-2"><strong className="rounded-lg bg-[#edf7fc] px-2.5 py-1 text-xs text-[#0d5d8b]">{selected.nib}</strong><span className="rounded-lg px-2.5 py-1 text-xs font-bold text-white" style={{ backgroundColor: CONNECTION_STATUS_META[selected.status].color }}>{CONNECTION_STATUS_META[selected.status].label} · {CONNECTION_STATUS_META[selected.status].progress}%</span></div><p className="mt-1 text-xs text-slate-500">Creat de {selected.createdByEmail || 'administrator'} · actualizat {new Date(selected.updatedAt).toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest' })}</p>{notice && <p className="mt-2 text-sm font-semibold text-emerald-600">{notice}</p>}</div><div className="flex flex-wrap gap-2">{canManage && <select value={selected.status} disabled={busy === 'status'} onChange={(event) => changeStatus(event.target.value as ConnectionStatus)} className="input-field min-w-[210px] bg-white text-sm font-bold">{CONNECTION_STATUSES.map((status) => <option key={status} value={status}>{CONNECTION_STATUS_META[status].label}</option>)}</select>}{getConnectionBeneficiaryType(draft) === 'PF' && <button type="button" onClick={()=>setCiOpen((value)=>!value)} className={`btn-secondary inline-flex items-center gap-2 ${ciOpen ? '!border-[#197fb5] !bg-[#edf7fc]' : ''}`}><CreditCard size={16}/> CI{(draft.CNP || draft.CiSerie || draft.CiNumar) && <span className="h-2 w-2 rounded-full bg-emerald-500"/>}</button>}<button type="button" onClick={()=>setDeerOpen(true)} className="btn-secondary inline-flex items-center gap-2"><ShieldCheck size={16}/> Depunere DEER<span className="h-2 w-2 rounded-full" style={{backgroundColor:DEER_STATUS_META[selected.deerSubmission.status].color}}/></button>{selected.atrPathname && <SecurePdfViewerButton url={`/api/bransamente/${selected.id}/atr`} title={`ATR · ${draft.Beneficiar || selected.nib}`}>ATR</SecurePdfViewerButton>}<ConnectionDocumentButtons id={selected.id} disabled={documentDirty}/><ConnectionA3DownloadButtons id={selected.id} disabled={documentDirty}/>{canManage && onAddReception && <button type="button" className="btn-secondary inline-flex items-center gap-2" disabled={!!busy || documentDirty} title={documentDirty ? 'Salvează dosarul înainte de a prelua datele' : undefined} onClick={() => onAddReception(selected)}><Plus size={16}/> Adaugă recepție</button>}{canManage && <><button onClick={()=>openWhatsAppCenter('PROGRAMMED')} disabled={!!busy || !draft.Telefon.trim()} className="btn-secondary inline-flex items-center gap-2" title="Mesaje predefinite pentru beneficiar">{busy === 'whatsapp' ? <Loader2 size={16} className="animate-spin"/> : <MessageCircle size={16}/>} Mesaje WhatsApp / SMS</button><button onClick={save} disabled={!!busy} className="btn-primary inline-flex items-center gap-2">{busy === 'save' ? <Loader2 size={16} className="animate-spin"/> : <Save size={16}/>} Salvează</button><button onClick={remove} disabled={!!busy} className="round-action text-rose-500" title="Șterge dosarul"><Trash2 size={17}/></button></>}</div></div>
        {canManage && saveProgress?.id === selected.id && <p role={saveProgress.status === 'error' ? 'alert' : 'status'} className={`mb-4 rounded-xl px-3 py-2 text-sm font-semibold ${saveProgress.status === 'error' ? 'bg-rose-50 text-rose-700' : saveProgress.status === 'saved' ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700'}`}>{saveProgress.status === 'error' ? `Salvarea a eșuat: ${saveProgress.error} Modificările sunt păstrate în această pagină. Apasă Salvează pentru a reîncerca.` : saveProgress.status === 'saving' ? 'Se salvează modificările…' : saveProgress.status === 'saved' ? 'Toate modificările sunt salvate.' : 'Modificări nesalvate. Apasă Salvează sau așteaptă 25 de secunde fără editări.'}</p>}
        {ciOpen && getConnectionBeneficiaryType(draft) === 'PF' && <div className="mb-6"><IdentityCardScanner key={selected.id} records={[]} connections={[]} canEdit={canManage} hideSavedRecords onEmbeddedSave={save} embeddedSaving={saveProgress?.id === selected.id && saveProgress.status === 'saving'} embeddedValue={{ fullName: draft.Beneficiar, cnp: draft.CNP, series: draft.CiSerie, number: draft.CiNumar, domicile: draft.CiDomiciliu, issuedBy: draft.CiEmisaDe, validFrom: draft.CiValabilaDeLa, validUntil: draft.CiValabilaPanaLa }} onEmbeddedChange={(data)=>setDraft((current)=>({ ...current, Beneficiar:data.fullName, TipBeneficiar:'PF', CNP:data.cnp, CnpCif:data.cnp, CiSerie:data.series, CiNumar:data.number, CiDomiciliu:data.domicile, CiEmisaDe:data.issuedBy, CiValabilaDeLa:data.validFrom, CiValabilaPanaLa:data.validUntil, NrSX:[data.series, data.number].filter(Boolean).join(' '), DataSX:data.validFrom, DataExpirareSX:data.validUntil }))}/></div>}
        {!canManage && <div className="mb-5 flex items-center gap-2 rounded-2xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-800"><ShieldCheck size={18}/> Date protejate. Poți consulta și descărca documentele dosarului; modificările rămân rezervate Super Adminului.</div>}
        <div className="space-y-7">
          <IdentificationFields fields={draft} canEdit={canManage} onTypeChange={changeBeneficiaryType} onFieldChange={changeIdentificationField} onClear={clearIdentification}/>
          {CONNECTION_FIELD_GROUPS.filter((group) => group.title !== 'Identificare').map((group) => <fieldset key={group.title}>
            <div className="mb-3 flex items-center justify-between">
              <legend className="text-sm font-black uppercase tracking-[.08em] text-[#0d5d8b]">{group.title}</legend>
              {canManage && <button onClick={() => clearGroup(group.fields)} className="inline-flex items-center gap-1 text-xs font-bold text-slate-400 hover:text-rose-500"><X size={13}/> Golește secțiunea</button>}
            </div>
            <div className={`grid gap-3 ${group.title === 'Adresă' || group.title === 'Puteri' ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
              {group.title === 'Contract / Altele' && getConnectionBeneficiaryType(draft) === 'PF' && <>
                <label className="text-xs font-bold text-slate-500">
                  Serie CI
                  <input disabled={!canManage} value={draft.CiSerie} onChange={(event) => changeConnectionField('CiSerie', event.target.value)} className="input-field mt-1.5 w-full bg-white disabled:bg-slate-50 disabled:text-slate-700"/>
                </label>
                <label className="text-xs font-bold text-slate-500">
                  Eliberată de (SPCLEP)
                  <input disabled={!canManage} value={draft.CiEmisaDe} onChange={(event) => changeConnectionField('CiEmisaDe', event.target.value)} placeholder="SPCLEP Zalău" className="input-field mt-1.5 w-full bg-white disabled:bg-slate-50 disabled:text-slate-700"/>
                </label>
              </>}
              {group.fields.filter((field) => isConnectionFieldVisibleForBeneficiary(field, getConnectionBeneficiaryType(draft))).map((field) => {
                const large = field === 'Solutia' || field === 'Amplasament' || field === 'AmplasamentA3'
                const value = field === 'NrSX' ? draft.CiNumar || draft.NrSX : field === 'DataSX' ? draft.CiValabilaDeLa || draft.DataSX : field === 'DataExpirareSX' ? draft.CiValabilaPanaLa || draft.DataExpirareSX : draft[field]
                return <label key={field} className={`text-xs font-bold text-slate-500 ${large ? 'md:col-span-full' : ''}`}>
                  {CONNECTION_FIELD_LABELS[field] || field}
                  {large
                    ? <textarea disabled={!canManage} value={value} onChange={(event) => changeConnectionField(field, event.target.value)} className="input-field mt-1.5 min-h-20 w-full resize-y bg-white disabled:bg-slate-50 disabled:text-slate-700"/>
                    : <input disabled={!canManage} value={value} onChange={(event) => changeConnectionField(field, event.target.value)} className="input-field mt-1.5 w-full bg-white disabled:bg-slate-50 disabled:text-slate-700"/>}
                </label>
              })}
            </div>
          </fieldset>)}
        </div>
      </> : <div className="flex min-h-[600px] flex-col items-center justify-center text-center"><div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#edf7fc] text-[#197fb5]"><FileText size={30}/></div><h2 className="text-xl font-bold text-[#082b4d]">Niciun dosar selectat</h2><p className="mt-2 max-w-md text-sm text-slate-500">{canManage ? 'Încarcă un ATR sau creează o fișă goală. Datele rămân în istoric și documentele Word se generează oricând.' : 'Nu există încă dosare de branșament disponibile pentru consultare.'}</p></div>}</section>
    </div>}
    {deerOpen && selected && <ConnectionDeerPanel item={selected} fields={draft} canEdit={canEditDeerDate} onClose={()=>setDeerOpen(false)} onSaved={(deerSubmission, deerSubmittedAt)=>setItems((current)=>current.map((entry)=>entry.id===selected.id?{...entry,deerSubmission,deerSubmittedAt,updatedAt:new Date().toISOString()}:entry))}/>}
    {canManage && whatsAppOpen && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/45 p-4" role="dialog" aria-modal="true">
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-[26px] bg-white p-5 shadow-2xl lg:p-7">
        <div className="mb-5 flex items-start justify-between gap-4"><div><span className="text-xs font-black uppercase tracking-[.14em] text-[#197fb5]">Comunicare beneficiar și autorități</span><h2 className="mt-1 text-2xl font-bold text-[#082b4d]">Mesaje și e-mail DTAC</h2><p className="mt-1 text-sm text-slate-500">Trimite beneficiarului prin WhatsApp sau SMS ori deschide în Yahoo schița oficială pentru primărie.</p></div><button onClick={()=>setWhatsAppOpen(false)} className="round-action" aria-label="Închide"><X size={18}/></button></div>
        <div className="grid gap-4 md:grid-cols-2"><label className="text-xs font-bold text-slate-500">Branșament<select value={messageConnectionId} onChange={(event)=>chooseMessageConnection(event.target.value)} className="input-field mt-1.5 w-full bg-white">{items.map((item)=><option key={item.id} value={item.id}>{item.nib} · {item.fields.Beneficiar||'Beneficiar necompletat'}</option>)}</select></label><label className="text-xs font-bold text-slate-500">Tip mesaj<select value={messageTemplate} onChange={(event)=>chooseMessageTemplate(event.target.value as ConnectionWhatsAppTemplateKey)} className="input-field mt-1.5 w-full bg-white">{CONNECTION_WHATSAPP_TEMPLATES.map((template)=><option key={template.key} value={template.key}>{template.label}</option>)}</select></label></div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">{CONNECTION_WHATSAPP_TEMPLATES.map((template)=><button key={template.key} type="button" onClick={()=>chooseMessageTemplate(template.key)} className={`rounded-2xl border p-3 text-left transition ${messageTemplate===template.key?'border-[#78bfe1] bg-[#edf7fc]':'border-slate-200 hover:bg-slate-50'}`}><strong className="block text-sm text-[#082b4d]">{template.label}</strong><span className="mt-1 block text-xs text-slate-500">{template.description}</span></button>)}</div>
        <label className="mt-4 block text-xs font-bold text-slate-500">Mesaj către beneficiar · WhatsApp sau SMS<textarea value={messageText} onChange={(event)=>setMessageText(event.target.value)} maxLength={4000} className="input-field mt-1.5 min-h-[150px] w-full resize-y bg-white text-sm leading-6"/></label>
        <p className={`mt-1 text-right text-xs ${messageText.length > 1200 ? 'font-bold text-rose-600' : 'text-slate-500'}`}>{messageText.length}/1200 caractere pentru SMS · mesajele lungi pot costa mai multe SMS-uri</p>
        <section className="mt-4 rounded-2xl border border-[#b9d8e8] bg-[#f4f9fc] p-4">
          <div className="flex flex-wrap items-start justify-between gap-3"><div><strong className="flex items-center gap-2 text-sm text-[#082b4d]"><Mail size={16}/> E-mail DTAC către primărie</strong><p className="mt-1 text-xs text-slate-500">Subiect: ⚡DTAC - {items.find((item)=>item.id===messageConnectionId)?.fields.Beneficiar||'BENEFICIAR'}</p></div><button type="button" onClick={prepareYahooDtacDraft} className="btn-secondary inline-flex items-center gap-2 !border-[#78bfe1] !bg-white"><Mail size={16}/> Previzualizează schița</button></div>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <label className="text-xs font-bold text-slate-500">Adresă salvată<select value={municipalityEmails.some((contact)=>contact.email===municipalityEmail)?municipalityEmail:''} onChange={(event)=>{const contact=municipalityEmails.find((item)=>item.email===event.target.value);setMunicipalityEmail(contact?.email||'');setMunicipalityLabel(contact?.label||items.find((item)=>item.id===messageConnectionId)?.fields.Entitate||'')}} className="input-field mt-1.5 w-full bg-white"><option value="">Adresă nouă / nesalvată</option>{municipalityEmails.map((contact)=><option key={contact.id} value={contact.email}>{contact.label} · {contact.email}</option>)}</select></label>
            <label className="text-xs font-bold text-slate-500">Primăria / instituția<input value={municipalityLabel} onChange={(event)=>setMunicipalityLabel(event.target.value)} placeholder="Primăria Hereclean" className="input-field mt-1.5 w-full bg-white"/></label>
            <label className="text-xs font-bold text-slate-500 md:col-span-2">Adresa e-mail<input type="email" value={municipalityEmail} onChange={(event)=>setMunicipalityEmail(event.target.value)} placeholder="registratura@primarie.ro" className="input-field mt-1.5 w-full bg-white"/></label>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2"><button type="button" onClick={saveMunicipalityEmail} disabled={busy==='municipality-email'} className="btn-secondary inline-flex items-center gap-2 !bg-white"><Save size={15}/> Memorează adresa</button>{municipalityEmails.some((contact)=>contact.email===municipalityEmail)&&<button type="button" onClick={deleteMunicipalityEmail} disabled={busy==='municipality-email'} className="round-action text-rose-500" title="Șterge adresa din agendă"><Trash2 size={15}/></button>}</div>
          <p className="mt-2 text-[11px] leading-5 text-slate-500">Agenda este salvată pentru Elmont și apare tuturor utilizatorilor autorizați. Verifică textul, apoi salvează schița direct în Ciorne Yahoo. Atașează documentația înainte de trimitere.</p>
          {dtacDraft && <div className="mt-4 rounded-2xl border border-[#b9d8e8] bg-white p-4">
            <p className="mb-2 text-xs font-black uppercase tracking-wide text-[#0d5d8b]">Schița e-mailului · {dtacDraft.subject}</p>
            <div className="max-h-[340px] overflow-y-auto rounded-xl border border-slate-200 p-4 text-left" dangerouslySetInnerHTML={{ __html: dtacDraft.html }}/>
            <div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={saveYahooDtacDraft} disabled={dtacSaving || dtacSaved || !dtacDraft.to} className="btn-primary inline-flex items-center gap-2">{dtacSaving && <Loader2 size={16} className="animate-spin"/>}{dtacSaved ? 'Salvat în Ciorne Yahoo' : 'Salvează schița în Yahoo'}</button>{dtacSaved && <a href="https://mail.yahoo.com/n/folders/00_3" target="_blank" rel="noopener noreferrer" className="btn-secondary">Deschide Ciorne Yahoo</a>}</div>
            {dtacSaved && <p className="mt-2 text-sm font-bold text-emerald-700" role="status">Schița cu textul formatat este în Ciorne. Verifică destinatarul și adaugă fișierele DTAC înainte de trimitere.</p>}
            {dtacCopyError && <p className="mt-2 text-sm font-bold text-rose-700" role="alert">{dtacCopyError}</p>}
            {!dtacSaved && <div className="mt-3 border-t border-slate-200 pt-3"><p className="text-xs text-slate-500">Dacă salvarea directă nu funcționează, copiază mesajul și lipește-l în Yahoo.</p><div className="mt-2 flex flex-wrap gap-2"><button type="button" onClick={copyYahooDtacDraft} className="btn-secondary">Copiază mesajul</button><button type="button" onClick={openYahooDtacDraft} disabled={!dtacCopied} className="btn-secondary">Deschide Yahoo pentru lipire</button></div></div>}
          </div>}
        </section>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-slate-500">Destinatar: <strong>{items.find((item)=>item.id===messageConnectionId)?.fields.Telefon||'telefon necompletat'}</strong></p><div className="flex flex-wrap gap-2"><button onClick={()=>setWhatsAppOpen(false)} className="btn-secondary">Renunță</button><button onClick={sendSmsMessage} disabled={!!busy || !messageText.trim() || messageText.length > 1200} className="btn-secondary inline-flex items-center gap-2">{busy==='sms'?<Loader2 size={17} className="animate-spin"/>:<MessageSquareText size={17}/>} Trimite SMS</button><button onClick={sendWhatsAppMessage} disabled={!!busy || !messageText.trim()} className="btn-primary inline-flex items-center gap-2">{busy==='whatsapp'?<Loader2 size={17} className="animate-spin"/>:<MessageCircle size={17}/>} Trimite pe WhatsApp</button></div></div>
      </div>
    </div>}  </div>
}
