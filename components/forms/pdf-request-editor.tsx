'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, Grip, Link2, Loader2, Plus, Printer, RefreshCw, Save, Settings2, Stamp, Trash2, X } from 'lucide-react'
import { uploadPresigned } from '@vercel/blob/client'
import { useRouter } from 'next/navigation'
import { useLanguage } from '@/components/language-provider'
import type { ConnectionReceptionDto } from '@/lib/connection-reception-storage'
import type { FormField, FormSubmissionDto, FormTemplateDto, StampPlacement } from '@/lib/ensure-form-storage'
import { CONNECTION_FIELDS, CONNECTION_FIELD_LABELS } from '@/lib/connection-fields'
import type { IdentityCardRecord } from '@/lib/identity-card-storage'
import { deerDocumentKindForTemplate, type DeerBorderouDto } from '@/lib/deer-borderou-shared'
import { RECEPTION_FORM_BINDINGS, receptionBoundValue } from '@/lib/reception-form-fields'
import { BENEFICIARY_SIGNED_KEY, beneficiarySigned, effectiveStampPlacements } from './form-stamps'

export type ConnectionFormOption = { id: string; nib: string; sequenceNumber: number; status: string; deerSubmittedAt: string; createdAt: string; fields: Record<string, string> }
export type ProjectFormOption = { id: string; name: string; beneficiary: string; beneficiaryPhone: string; address: string; certificateNumber: string; certificateDate: string }

const DEER_STAMPS = [
  { key: 'beneficiary-signature', label: 'Semnătura beneficiarului' },
  { key: 's1-elmont-stamp', label: 'Ștampilă ELMONT' },
  { key: 's2-signature', label: 'Semnătură 1' },
  { key: 's3-signature', label: 'Semnătură 2' },
  { key: 's4-elmont-signed', label: 'Ștampilă + semnătură' },
  { key: 's5-verificator-stamp', label: 'Ștampilă verificator' },
] as const

const FIELD_COLORS = [
  { value: '#111827', label: 'Negru' },
  { value: '#082b4d', label: 'Bleumarin' },
  { value: '#197fb5', label: 'Albastru' },
  { value: '#b91c1c', label: 'Roșu' },
  { value: '#15803d', label: 'Verde' },
  { value: '#7e22ce', label: 'Mov' },
  { value: '#475569', label: 'Gri' },
] as const

const transparentStampCache = new Map<string, Promise<string>>()
export function transparentStamp(key: string) {
  const cached = transparentStampCache.get(key)
  if (cached) return cached
  const result = new Promise<string>((resolve, reject) => {
    const image = new Image()
    image.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth; canvas.height = image.naturalHeight
      const context = canvas.getContext('2d', { willReadFrequently: true })!
      context.drawImage(image, 0, 0)
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
      for (let index = 0; index < pixels.data.length; index += 4) {
        const white = Math.min(pixels.data[index], pixels.data[index + 1], pixels.data[index + 2])
        pixels.data[index + 3] = white >= 248 ? 0 : white > 205 ? Math.round(255 * (248 - white) / 43) : pixels.data[index + 3]
      }
      context.putImageData(pixels, 0, 0)
      resolve(canvas.toDataURL('image/png'))
    }
    image.onerror = () => reject(new Error('Semnătura sau ștampila nu a putut fi încărcată.'))
    image.src = `/api/formulare/stamps/${key}`
  })
  transparentStampCache.set(key, result)
  return result
}

export function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Imaginea semnăturii nu a putut fi citită.'))
    image.src = src
  })
}

export async function beneficiarySignatureImage(sourceId: string, sourceType: 'connection' | 'project' = 'connection'): Promise<string | null> {
  const route = sourceType === 'project' ? 'project-signature' : 'beneficiary-signature'
  const response = await fetch(`/api/formulare/${route}/${encodeURIComponent(sourceId)}`, { cache: 'no-store' })
  if (response.status === 404) return null
  if (!response.ok) throw new Error('Semnătura beneficiarului nu a putut fi încărcată.')
  const blob = await response.blob()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('Semnătura beneficiarului nu a putut fi citită.'))
    reader.readAsDataURL(blob)
  })
}

function todayInBucharest() {
  return new Intl.DateTimeFormat('ro-RO', { timeZone: 'Europe/Bucharest', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date())
}

const BINDINGS: ReadonlyArray<readonly [string, string]> = [
  ['', 'Completare manuală'],
  ['system.today', 'Data de azi (editabilă)'],
  ['connection.NIB', 'Branșament: NIB'],
  ['connection.sequenceNumber', 'Branșament: Număr de ordine'],
  ['connection.status', 'Branșament: Stadiu dosar'],
  ['connection.deerSubmittedAt', 'Branșament: Data predării la DEER'],
  ['connection.createdAt', 'Branșament: Data înregistrării'],
  ['connection.object', 'Branșament: Obiect complet'],
  ...CONNECTION_FIELDS.map((field) => [`connection.${field}`, `Branșament: ${CONNECTION_FIELD_LABELS[field] || field}`] as const),
  ['identity.fullName', 'CI: Nume și prenume'], ['identity.cnp', 'CI: CNP'],
  ['identity.series', 'CI: Serie'], ['identity.number', 'CI: Număr'], ['identity.seriesNumber', 'CI: Serie și număr'],
  ['identity.domicile', 'CI: Domiciliu'], ['identity.issuedBy', 'CI: Emisă de'],
  ['identity.validFrom', 'CI: Valabilă de la'], ['identity.validUntil', 'CI: Valabilă până la'],
  ['project.name', 'Proiect: Denumire'], ['project.beneficiary', 'Proiect: Beneficiar'],
  ['project.beneficiaryPhone', 'Proiect: Telefon beneficiar'], ['project.address', 'Proiect: Amplasament / adresă'],
  ['project.certificateNumber', 'Proiect: Număr certificat'], ['project.certificateDate', 'Proiect: Data certificatului'],
]

export function boundValue(binding: string | undefined, connection?: ConnectionFormOption, project?: ProjectFormOption, identity?: IdentityCardRecord, reception?: ConnectionReceptionDto) {
  if (!binding) return ''
  if (binding === 'system.today') return todayInBucharest()
  if (reception) return receptionBoundValue(binding, reception) ?? ''
  if (binding.startsWith('reception.')) return ''
  if (binding === 'identity.seriesNumber') return identity ? [identity.series, identity.number].filter(Boolean).join(' ') : ''
  if (binding.startsWith('identity.')) return identity?.[binding.replace('identity.', '') as keyof IdentityCardRecord] as string || ''
  if (binding.startsWith('project.')) return project?.[binding.replace('project.', '') as keyof ProjectFormOption] || ''
  if (!connection) return ''
  if (binding === 'connection.NIB') return connection.nib
  if (binding === 'connection.sequenceNumber') return String(connection.sequenceNumber)
  if (binding === 'connection.status') return connection.status
  if (binding === 'connection.deerSubmittedAt') return connection.deerSubmittedAt
  if (binding === 'connection.createdAt') return connection.createdAt
  if (binding === 'connection.object') {
    const f = connection.fields
    const address = f.Amplasament || [f.Oras, f.Strada && `Str. ${f.Strada}`, f.Nr && `nr. ${f.Nr}`].filter(Boolean).join(', ')
    return [f.TipBransament, address].filter(Boolean).join(' - ')
  }
  return connection.fields[binding.replace('connection.', '')] || ''
}

function PdfCanvas({ pdf, pageNumber }: { pdf: any; pageNumber: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const page = await pdf.getPage(pageNumber)
      if (cancelled || !ref.current) return
      const viewport = page.getViewport({ scale: 1.75 })
      const canvas = ref.current
      canvas.width = viewport.width
      canvas.height = viewport.height
      await page.render({ canvasContext: canvas.getContext('2d')!, viewport }).promise
    })()
    return () => { cancelled = true }
  }, [pdf, pageNumber])
  return <canvas ref={ref} className="block h-auto w-full bg-white" />
}

export function PdfRequestEditor({ template, initialSubmission, defaultSource, connections, projects, identityCards, borderouri, receptions, canManage, onOpenProjectRegistry, onClose }: {
  template: FormTemplateDto
  initialSubmission?: FormSubmissionDto
  defaultSource?: string
  connections: ConnectionFormOption[]
  projects: ProjectFormOption[]
  identityCards: IdentityCardRecord[]
  borderouri: DeerBorderouDto[]
  receptions?: ConnectionReceptionDto[]
  canManage: boolean
  onOpenProjectRegistry?: () => void
  onClose: () => void
}) {
  const router = useRouter()
  const { tr } = useLanguage()
  const isDeer = template.category === 'DEER'
  const isReception = receptions !== undefined
  const caseDocumentKind = deerDocumentKindForTemplate(template)
  const connectionDocumentType = template.documentPathname === 'connection-document:contract' ? 'contract' : null
  const defaultConnection = isDeer && defaultSource?.startsWith('connection:') ? connections.find((item) => item.id === defaultSource.slice(11)) : undefined
  const defaultProject = isDeer && defaultSource?.startsWith('project:') ? projects.find((item) => item.id === defaultSource.slice(8)) : undefined
  const initialSource = initialSubmission?.sourceId && initialSubmission.sourceType
    ? `${initialSubmission.sourceType.toLowerCase()}:${initialSubmission.sourceId}`
    : isReception && initialSubmission ? '' : defaultSource || ''
  const initialReception = initialSource.startsWith('reception:') ? receptions?.find((item) => item.id === initialSource.slice(10)) : undefined
  const [pdf, setPdf] = useState<any>(null)
  const [pageCount, setPageCount] = useState(0)
  const [fields, setFields] = useState<FormField[]>(() => initialSubmission?.fieldSchema?.length ? initialSubmission.fieldSchema : template.fieldSchema)
  const [placements, setPlacements] = useState<StampPlacement[]>(() => effectiveStampPlacements(template.stampSchema, initialSubmission?.stampSchema))
  const [stampImages, setStampImages] = useState<Record<string, string>>({})
  const [stampKey, setStampKey] = useState<string>('beneficiary-signature')
  const [selectedStampId, setSelectedStampId] = useState('')
  const [values, setValues] = useState<Record<string, string>>(() => {
    const saved = initialSubmission?.values || {}
    return { ...saved, ...Object.fromEntries((initialSubmission?.fieldSchema?.length ? initialSubmission.fieldSchema : template.fieldSchema).map((field) => [field.id, saved[field.id] ?? (boundValue(field.binding, defaultConnection, defaultProject, undefined, initialReception) || field.defaultValue || '')])) }
  })
  const [sourceId, setSourceId] = useState(initialSource)
  const hasDeerSource = sourceId.startsWith('connection:') || sourceId.startsWith('project:')
  const [submissionId, setSubmissionId] = useState(initialSubmission?.id || '')
  const defaultSubject = initialReception?.beneficiary || defaultConnection?.fields.Beneficiar || defaultConnection?.nib || defaultProject?.beneficiary || defaultProject?.name
  const [title, setTitle] = useState(initialSubmission?.title || (defaultSubject ? `${template.title} - ${defaultSubject}` : template.title))
  const fieldSchemaSnapshot = useMemo(() => isReception ? JSON.stringify(fields) : '', [fields, isReception])
  const [savedReception, setSavedReception] = useState(() => isReception ? { title, sourceId, values, fieldSchema: fieldSchemaSnapshot } : null)
  const [savedReceptionModel, setSavedReceptionModel] = useState(() => template.fieldSchema)
  const savedModelSnapshot = useMemo(() => isReception ? JSON.stringify(savedReceptionModel) : '', [isReception, savedReceptionModel])
  const receptionManualValues = useRef(new Set(
    isReception && initialSubmission && !initialSource
      ? Object.keys(initialSubmission.values).filter((id) => initialSubmission.values[id] !== '')
      : [],
  ))
  const receptionTitleEdited = useRef(false)
  const hasUnsavedReceptionContent = !!savedReception && (
    title !== savedReception.title || sourceId !== savedReception.sourceId ||
    fields.some((field) => (values[field.id] ?? '') !== (savedReception.values[field.id] ?? ''))
  )
  const hasUnsavedReceptionChanges = !!savedReception && (
    hasUnsavedReceptionContent || (fieldSchemaSnapshot !== savedReception.fieldSchema && (!!submissionId || fieldSchemaSnapshot !== savedModelSnapshot))
  )
  const [layoutMode, setLayoutMode] = useState(false)
  const [selectedId, setSelectedId] = useState('')
  const [activePage, setActivePage] = useState(1)
  const [printPage, setPrintPage] = useState(1)
  const [busy, setBusy] = useState('')
  const [saveNotice, setSaveNotice] = useState('')
  const [documentVersion, setDocumentVersion] = useState(0)
  const [error, setError] = useState('')
  const drag = useRef<{ id: string; kind: 'move' | 'resize'; startX: number; startY: number; field: FormField; box: DOMRect } | null>(null)
  const stampDrag = useRef<{ id: string; kind: 'move' | 'resize'; startX: number; startY: number; item: StampPlacement; box: DOMRect } | null>(null)
  const caseDocument = caseDocumentKind && (sourceId.startsWith('connection:') || sourceId.startsWith('project:'))
    ? borderouri.find((item) => (sourceId.startsWith('connection:') ? item.connectionId === sourceId.slice(11) : item.projectId === sourceId.slice(8)) && item.documentKind === caseDocumentKind) : undefined
  const documentUrl = connectionDocumentType
    ? sourceId.startsWith('connection:') ? `/api/bransamente/${encodeURIComponent(sourceId.slice(11))}/document?type=${connectionDocumentType}&format=pdf&part=contract-notification&v=${documentVersion}` : ''
    : caseDocumentKind
    ? caseDocument ? `/api/formulare/borderou/${caseDocument.id}/document?v=${documentVersion}` : ''
    : `/api/formulare/${encodeURIComponent(template.id)}/document?v=${documentVersion}`
  const selected = fields.find((field) => field.id === selectedId)
  const selectedStamp = placements.find((item) => item.id === selectedStampId)

  useEffect(() => {
    if (!hasUnsavedReceptionChanges) return
    function beforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [hasUnsavedReceptionChanges])

  useEffect(() => {
    if (!isDeer) return
    let cancelled = false
    Promise.all(DEER_STAMPS.filter((stamp) => stamp.key !== 'beneficiary-signature').map(async (stamp) => [stamp.key, await transparentStamp(stamp.key)] as const))
      .then((entries) => { if (!cancelled) setStampImages(Object.fromEntries(entries)) })
      .catch((cause) => { if (!cancelled) setError(cause instanceof Error ? cause.message : 'Semnăturile nu sunt disponibile.') })
    return () => { cancelled = true }
  }, [isDeer])

  useEffect(() => {
    if (!isDeer || !(sourceId.startsWith('connection:') || sourceId.startsWith('project:'))) return
    let cancelled = false
    const projectSource = sourceId.startsWith('project:')
    setStampImages((all) => { const next = { ...all }; delete next['beneficiary-signature']; return next })
    beneficiarySignatureImage(sourceId.slice(projectSource ? 8 : 11), projectSource ? 'project' : 'connection').then((source) => {
      if (!cancelled && source) setStampImages((all) => ({ ...all, 'beneficiary-signature': source }))
    }).catch((cause) => { if (!cancelled) setError(cause instanceof Error ? cause.message : 'Semnătura nu este disponibilă.') })
    return () => { cancelled = true }
  }, [isDeer, sourceId])

  useEffect(() => {
    setPdf(null); setPageCount(0); setError('')
    if (!documentUrl) { setError('Nu există un PDF asociat dosarului ales.'); return }
    let cancelled = false
    ;(async () => {
      try {
        const pdfjs = await import('pdfjs-dist')
        pdfjs.GlobalWorkerOptions.workerSrc = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`
        const data = await fetch(documentUrl).then((response) => {
          if (!response.ok) throw new Error('PDF-ul nu a putut fi deschis.')
          return response.arrayBuffer()
        })
        const loaded = await pdfjs.getDocument({ data, wasmUrl: '/pdfjs/wasm/' }).promise
        if (!cancelled) { setPdf(loaded); setPageCount(loaded.numPages) }
      } catch (cause) { if (!cancelled) setError(cause instanceof Error ? cause.message : 'PDF indisponibil.') }
    })()
    return () => { cancelled = true }
  }, [documentUrl])

  useEffect(() => {
    function move(event: PointerEvent) {
      const movingStamp = stampDrag.current
      if (movingStamp) {
        const dx = (event.clientX - movingStamp.startX) / movingStamp.box.width
        const dy = (event.clientY - movingStamp.startY) / movingStamp.box.height
        setPlacements((all) => all.map((item) => {
          if (item.id !== movingStamp.id) return item
          if (movingStamp.kind === 'resize') {
            const original = movingStamp.item
            const ratio = original.width / original.height
            const projectedWidth = original.width + (dx + dy / ratio) / 2
            const minWidth = Math.max(.03, .02 * ratio)
            const maxWidth = Math.min(1 - original.x, (1 - original.y) * ratio)
            const width = Math.max(Math.min(minWidth, maxWidth), Math.min(maxWidth, projectedWidth))
            return { ...item, width, height: width / ratio }
          }
          return { ...item, x: Math.max(0, Math.min(1 - item.width, movingStamp.item.x + dx)), y: Math.max(0, Math.min(1 - item.height, movingStamp.item.y + dy)) }
        }))
        return
      }
      const current = drag.current
      if (!current) return
      const dx = (event.clientX - current.startX) / current.box.width
      const dy = (event.clientY - current.startY) / current.box.height
      setFields((all) => all.map((field) => {
        if (field.id !== current.id) return field
        if (current.kind === 'resize') return { ...field, width: Math.max(.04, Math.min(1 - field.x, current.field.width + dx)), height: Math.max(.018, Math.min(1 - field.y, current.field.height + dy)) }
        return { ...field, x: Math.max(0, Math.min(1 - field.width, current.field.x + dx)), y: Math.max(0, Math.min(1 - field.height, current.field.y + dy)) }
      }))
    }
    function up() { drag.current = null; stampDrag.current = null }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
  }, [])

  function chooseSource(value: string) {
    if (isReception && value === sourceId) return
    const switchingReceptionSource = isReception && !!sourceId
    if (switchingReceptionSource && hasUnsavedReceptionChanges && !window.confirm('Completarea are modificări nesalvate. Vrei să schimbi sursa fără să le salvezi?')) return
    setSourceId(value)
    if (isReception) setSaveNotice('')
    const [kind, ...idParts] = value.split(':')
    const id = idParts.join(':')
    const connection = kind === 'connection' ? connections.find((item) => item.id === id) : undefined
    const project = kind === 'project' ? projects.find((item) => item.id === id) : undefined
    const identity = kind === 'identity' ? identityCards.find((item) => item.id === id) : connection ? identityCards.find((item) => item.connectionCaseId === connection.id) : undefined
    const reception = kind === 'reception' ? receptions?.find((item) => item.id === id) : undefined
    if (!connection && !project && !identity && !isReception) return
    const subject = reception?.beneficiary || connection?.fields.Beneficiar || connection?.nib || project?.beneficiary || project?.name || identity?.fullName
    const sourceTitle = subject ? `${template.title} - ${subject}` : template.title
    if (switchingReceptionSource) {
      // Start a new document when leaving a recipient, keeping their saved document intact.
      const newValues = Object.fromEntries(savedReceptionModel.map((field) => [
        field.id,
        boundValue(field.binding, connection, project, identity, reception) || field.defaultValue || '',
      ]))
      receptionManualValues.current.clear()
      receptionTitleEdited.current = false
      setSubmissionId('')
      setSelectedId('')
      setFields(savedReceptionModel)
      setTitle(sourceTitle)
      setValues(newValues)
      setSavedReception({ title: sourceTitle, sourceId: value, values: newValues, fieldSchema: savedModelSnapshot })
      return
    }
    const manualValuesToKeep = isReception ? new Set(receptionManualValues.current) : undefined
    setValues((current) => {
      const next = { ...current }
      for (const field of fields) {
        if (!field.binding || manualValuesToKeep?.has(field.id)) continue
        const value = boundValue(field.binding, connection, project, identity, reception)
        next[field.id] = isReception ? value : value || next[field.id] || ''
      }
      return next
    })
    if (!submissionId && (subject || isReception) && !receptionTitleEdited.current) setTitle(sourceTitle)
  }

  function startDrag(event: React.PointerEvent, field: FormField, kind: 'move' | 'resize') {
    event.preventDefault(); event.stopPropagation()
    const box = (event.currentTarget.closest('[data-pdf-page]') as HTMLElement).getBoundingClientRect()
    drag.current = { id: field.id, kind, startX: event.clientX, startY: event.clientY, field: { ...field }, box }
    setSelectedId(field.id)
  }

  function addField() {
    const label = window.prompt('Denumirea câmpului nou:', 'Câmp nou')?.trim()
    if (!label) return
    const id = `field_${Date.now()}`
    setFields((all) => [...all, { id, label, page: activePage, x: .1, y: .1, width: .25, height: .028, fontSize: 12 }])
    setValues((current) => ({ ...current, [id]: '' }))
    setSelectedId(id); setLayoutMode(true)
  }

  function addTodayField() {
    const id = `today_${crypto.randomUUID()}`
    setFields((all) => [...all, { id, label: 'Data completării', binding: 'system.today', page: activePage, x: .1, y: .1, width: .2, height: .028, fontSize: 12 }])
    setValues((current) => ({ ...current, [id]: todayInBucharest() }))
    setSelectedId(id); setLayoutMode(true)
  }

  async function addStamp() {
    if (!isDeer || !pdf) return
    try {
      const image = stampKey === 'beneficiary-signature' ? null : await loadImage(stampImages[stampKey] || await transparentStamp(stampKey))
      const page = await pdf.getPage(activePage)
      const viewport = page.getViewport({ scale: 1 })
      const width = stampKey.includes('signature') ? .18 : .16
      const height = Math.min(.3, width * (viewport.width / viewport.height) / (image ? image.naturalWidth / image.naturalHeight : 3))
      const item: StampPlacement = { id: crypto.randomUUID(), stampKey, page: activePage, x: .5 - width / 2, y: .7 - height / 2, width, height, rotation: 0 }
      setPlacements((all) => [...all, item]); setSelectedStampId(item.id); setError('')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Semnătura nu a putut fi adăugată.') }
  }

  function startStampDrag(event: React.PointerEvent, item: StampPlacement, kind: 'move' | 'resize' = 'move') {
    event.preventDefault(); event.stopPropagation()
    const box = (event.currentTarget.closest('[data-pdf-page]') as HTMLElement).getBoundingClientRect()
    stampDrag.current = { id: item.id, kind, startX: event.clientX, startY: event.clientY, item: { ...item }, box }
    setSelectedStampId(item.id)
  }

  function resizeStamp(factor: number) {
    if (!selectedStamp) return
    const scale = Math.min(factor, (1 - selectedStamp.x) / selectedStamp.width, (1 - selectedStamp.y) / selectedStamp.height)
    setPlacements((all) => all.map((item) => item.id === selectedStamp.id ? { ...item, width: Math.max(.03, item.width * scale), height: Math.max(.02, item.height * scale) } : item))
  }

  function showPage(pageNumber: number) {
    setActivePage(pageNumber)
    document.querySelector(`[data-pdf-page-number="${pageNumber}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function updateField(patch: Partial<FormField>) {
    setFields((all) => all.map((field) => field.id === selectedId ? { ...field, ...patch } : field))
  }

  function setFieldValue(field: FormField, value: string) {
    if (isReception) receptionManualValues.current.add(field.id)
    setValues((all) => ({ ...all, [field.id]: value }))
    if (!field.binding && field.defaultValue !== undefined && (!isReception || (layoutMode && !sourceId))) {
      setFields((all) => all.map((item) => item.id === field.id ? { ...item, defaultValue: value } : item))
    }
  }

  async function replacePdf(file?: File) {
    if (!file) return
    if (file.type !== 'application/pdf') return setError('Fișierul trebuie să fie PDF.')
    if (file.size > 20 * 1024 * 1024) return setError('PDF-ul poate avea maximum 20 MB.')
    setBusy('replace'); setError('')
    try {
      const safeId = template.id.replace(/[^a-zA-Z0-9_-]/g, '-')
      const blob = await uploadPresigned(`formulare/${safeId}/${Date.now()}-${file.name}`, file, { access: 'private', handleUploadUrl: '/api/formulare/upload' })
      const response = await fetch(`/api/formulare/${encodeURIComponent(template.id)}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentPathname: blob.pathname, documentName: file.name }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || 'PDF-ul nu a putut fi înlocuit.')
      setPdf(null); setPageCount(0); setDocumentVersion(Date.now()); router.refresh()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'PDF-ul nu a putut fi înlocuit.') }
    finally { setBusy('') }
  }

  async function saveModel() {
    setBusy('model'); setError(''); setSaveNotice('')
    try {
      const response = await fetch(`/api/formulare/${encodeURIComponent(template.id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fieldSchema: fields, ...(isDeer ? { stampSchema: placements } : {}) }) })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || 'Modelul nu a putut fi salvat.')
      if (isDeer && submissionId) {
        if (beneficiarySigned(values) && !placements.some((item) => item.stampKey === 'beneficiary-signature')) throw new Error('Șablonul a fost salvat. Debifează „Beneficiarul a semnat acest document” înainte de a șterge ultima poziție a semnăturii.')
        const saved = await fetch('/api/formulare/submissions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          id: submissionId, formTemplateId: template.id, title,
          sourceType: sourceId.split(':')[0].toUpperCase(), sourceId: sourceId.split(':').slice(1).join(':'), values, fieldSchema: fields, stampSchema: placements,
        }) })
        const result = await saved.json().catch(() => ({}))
        if (!saved.ok) throw new Error(result.error || 'Poziția din completarea acestui dosar nu a putut fi salvată.')
      }
      if (isDeer && submissionId) setSaveNotice('Șablonul și pozițiile acestui dosar au fost salvate.')
      else if (isReception) {
        setSavedReceptionModel(fields)
        const completionStillEdited = hasUnsavedReceptionContent || (!!submissionId && fieldSchemaSnapshot !== savedReception?.fieldSchema)
        setSaveNotice(completionStillEdited ? 'Șablonul a fost salvat. Apasă „Salvează completarea” pentru a păstra și documentul curent.' : 'Șablonul a fost salvat.')
      }
      else setSaveNotice('Șablonul a fost salvat. Pentru a apărea la „Completări salvate”, alege un dosar și apasă „Salvează completarea”.')
      router.refresh()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Modelul nu a putut fi salvat.') }
    finally { setBusy('') }
  }

  async function saveSubmission(nextValues: Record<string, string> = values, signatureOnly = false) {
    if (isDeer && !(sourceId.startsWith('connection:') || sourceId.startsWith('project:'))) return setError('Alege un branșament sau proiect pentru acest document DEER.')
    if (isDeer && beneficiarySigned(nextValues) && !placements.some((item) => item.stampKey === 'beneficiary-signature')) return setError('Așază semnătura beneficiarului pe PDF înainte de a marca documentul ca semnat.')
    if (isDeer && beneficiarySigned(nextValues) && !stampImages['beneficiary-signature']) return setError('Salvează mai întâi semnătura beneficiarului pentru acest dosar.')
    setBusy(signatureOnly ? 'signature' : 'save'); setError(''); setSaveNotice('')
    try {
      const response = await fetch('/api/formulare/submissions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        id: submissionId || undefined, formTemplateId: template.id, title,
        sourceType: sourceId ? sourceId.split(':')[0].toUpperCase() : null,
        sourceId: sourceId ? sourceId.split(':').slice(1).join(':') : null, values: nextValues, fieldSchema: fields, stampSchema: isDeer ? placements : [],
      }) })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || 'Cererea nu a putut fi salvată.')
      setSubmissionId(body.id)
      if (isReception) setSavedReception({ title, sourceId, values: nextValues, fieldSchema: fieldSchemaSnapshot })
      if (signatureOnly) setValues(nextValues)
      setSaveNotice(signatureOnly ? 'Alegerea semnăturii a fost salvată. Va apărea imediat în „Previzualizează toate”.' : 'Completarea a fost salvată și va apărea în lista „Completări salvate”.')
      router.refresh()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Cererea nu a putut fi salvată.') }
    finally { setBusy('') }
  }

  async function generatePdf(onlyPage?: number) {
    if (!pdf) throw new Error('PDF-ul se încarcă încă.')
    if (isDeer && beneficiarySigned(values) && !placements.some((item) => item.stampKey === 'beneficiary-signature')) {
      throw new Error('Așază semnătura beneficiarului pe PDF înainte de export.')
    }
    if (isDeer && beneficiarySigned(values) && !stampImages['beneficiary-signature']) {
      throw new Error('Beneficiarul este marcat ca semnatar, dar semnătura lui nu este înregistrată pentru acest dosar.')
    }
    const { PDFDocument } = await import('pdf-lib')
    const output = await PDFDocument.create()
    const pages = onlyPage ? [onlyPage] : Array.from({ length: pageCount }, (_, index) => index + 1)
    for (const pageNumber of pages) {
      const page = await pdf.getPage(pageNumber)
      const viewport = page.getViewport({ scale: 2.5 })
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height)
      const context = canvas.getContext('2d')!
      await page.render({ canvasContext: context, viewport }).promise
      context.textBaseline = 'top'
      for (const field of fields.filter((item) => item.page === pageNumber)) {
        const value = values[field.id] || ''
        if (!value) continue
        const size = field.fontSize * 2.5
        context.fillStyle = field.color || '#111827'
        context.font = `${field.bold ? 'bold ' : ''}${size}px Arial, sans-serif`
        const x = field.x * canvas.width, y = field.y * canvas.height, maxWidth = field.width * canvas.width
        if (field.multiline) {
          const words = value.split(/\s+/); let line = '', lineNo = 0
          for (const word of words) {
            const test = line ? `${line} ${word}` : word
            if (context.measureText(test).width > maxWidth && line) { context.fillText(line, x, y + lineNo++ * size * 1.18); line = word } else line = test
          }
          if (line) context.fillText(line, x, y + lineNo * size * 1.18)
        } else context.fillText(value, x, y, maxWidth)
      }
      if (isDeer) for (const item of placements.filter((stamp) => stamp.page === pageNumber)) {
        if (item.stampKey === 'beneficiary-signature' && !beneficiarySigned(values)) continue
        const source = stampImages[item.stampKey] || (item.stampKey === 'beneficiary-signature' ? null : await transparentStamp(item.stampKey))
        if (!source) continue
        const image = await loadImage(source)
        const width = item.width * canvas.width, height = item.height * canvas.height
        context.save()
        context.translate((item.x + item.width / 2) * canvas.width, (item.y + item.height / 2) * canvas.height)
        context.rotate(item.rotation * Math.PI / 180)
        context.drawImage(image, -width / 2, -height / 2, width, height)
        context.restore()
      }
      const png = await output.embedPng(canvas.toDataURL('image/png'))
      const outPage = output.addPage([viewport.width / 2.5, viewport.height / 2.5])
      outPage.drawImage(png, { x: 0, y: 0, width: outPage.getWidth(), height: outPage.getHeight() })
    }
    return output.save()
  }

  async function downloadOrPrint(print: boolean) {
    if (isDeer && !(sourceId.startsWith('connection:') || sourceId.startsWith('project:'))) return setError('Alege un branșament sau proiect înainte de export.')
    setBusy(print ? 'print' : 'download'); setError('')
    try {
      const bytes = await generatePdf(print && printPage > 0 ? printPage : undefined)
      const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' })
      const url = URL.createObjectURL(blob)
      if (print) {
        const frame = document.createElement('iframe')
        frame.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;right:0;bottom:0'
        frame.src = url
        frame.onload = () => {
          const printWindow = frame.contentWindow
          if (!printWindow) return
          let cleaned = false
          const cleanup = () => {
            if (cleaned) return
            cleaned = true
            frame.remove()
            URL.revokeObjectURL(url)
          }
          printWindow.addEventListener('afterprint', cleanup, { once: true })
          printWindow.focus()
          printWindow.print()
          setTimeout(cleanup, 10 * 60 * 1000)
        }
        document.body.appendChild(frame)
      } else {
        const link = document.createElement('a'); link.href = url; link.download = `${title.replace(/[^a-z0-9ăâîșț -]/gi, '').replace(/\s+/g, '-') || 'cerere'}.pdf`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 2000)
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'PDF-ul nu a putut fi generat.') }
    finally { setBusy('') }
  }

  const selectedConnection = useMemo(() => sourceId.startsWith('connection:') ? connections.find((item) => item.id === sourceId.slice(11)) : undefined, [connections, sourceId])
  const selectedProject = useMemo(() => sourceId.startsWith('project:') ? projects.find((item) => item.id === sourceId.slice(8)) : undefined, [projects, sourceId])
  const selectedIdentity = useMemo(() => sourceId.startsWith('identity:') ? identityCards.find((item) => item.id === sourceId.slice(9)) : selectedConnection ? identityCards.find((item) => item.connectionCaseId === selectedConnection.id) : undefined, [identityCards, selectedConnection, sourceId])
  const selectedReception = sourceId.startsWith('reception:') ? receptions?.find((item) => item.id === sourceId.slice(10)) : undefined
  const bindings = isReception ? [...BINDINGS.slice(0, 2), ...RECEPTION_FORM_BINDINGS, ...BINDINGS.slice(2)] : BINDINGS

  function changeFieldBinding(binding: string) {
    if (!selected) return
    updateField({ binding: binding || undefined, ...(binding ? { defaultValue: undefined } : {}) })
    const value = boundValue(binding, selectedConnection, selectedProject, selectedIdentity, selectedReception)
    if (isReception && binding && !sourceId && !value && receptionManualValues.current.has(selected.id)) return
    if (isReception && binding) receptionManualValues.current.delete(selected.id)
    if (value || (isReception && binding)) setValues((all) => ({ ...all, [selected.id]: value }))
  }

  function closeEditor() {
    if (hasUnsavedReceptionChanges && !window.confirm('Completarea are modificări nesalvate. Vrei să închizi fără să le salvezi?')) return
    onClose()
  }

  return <div className="fixed inset-0 z-[80] flex flex-col bg-[#eef4f8]">
    <header className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-4 py-3 shadow-sm">
      <button type="button" className="round-action mr-1" aria-label="Închide editorul PDF" disabled={isReception && ['save', 'model', 'replace'].includes(busy)} onClick={closeEditor}><X size={18}/></button>
      <input className="min-w-[260px] flex-1 border-0 bg-transparent text-lg font-bold text-[#082b4d] outline-none" value={title} onChange={(e) => { if (isReception) receptionTitleEdited.current = true; setTitle(e.target.value) }}/>
      <select className="input-field min-w-0 max-w-full sm:min-w-[290px] !w-auto !py-2" aria-label="Sursa datelor pentru completare" value={sourceId} disabled={isDeer || (isReception && busy === 'save')} title={isDeer ? 'Pentru alt dosar, închide editorul și alege-l din lista DEER.' : undefined} onChange={(e) => chooseSource(e.target.value)}>
        <option value="">{isDeer ? 'Alege dosarul DEER' : tr('Fără legătură - completare manuală')}</option>
        {isReception && sourceId && !selectedReception && !selectedConnection && !selectedProject && !selectedIdentity && <option value={sourceId}>Sursă salvată (indisponibilă)</option>}
        {!!receptions?.length && <optgroup label="Recepții">{receptions.map((item) => <option key={item.id} value={`reception:${item.id}`}>{item.year}/{item.orderNumber} · {item.beneficiary || 'Fără beneficiar'}{item.approvalNumber ? ` · Aviz ${item.approvalNumber}` : ''}</option>)}</optgroup>}
        <optgroup label={tr('Branșamente')}>{connections.map((item) => <option key={item.id} value={`connection:${item.id}`}>{item.nib} - {item.fields.Beneficiar || tr('Fără beneficiar')}</option>)}</optgroup>
        {!isDeer && <optgroup label="Cărți de identitate">{identityCards.map((item) => <option key={item.id} value={`identity:${item.id}`}>{item.fullName} - {[item.series, item.number].filter(Boolean).join(' ') || 'fără serie'}</option>)}</optgroup>}
        <optgroup label={tr('Proiecte')}>{projects.map((item) => <option key={item.id} value={`project:${item.id}`}>{item.name} - {item.beneficiary || tr('Fără beneficiar')}</option>)}</optgroup>
      </select>
      {canManage && !caseDocumentKind && !connectionDocumentType && <label className="btn-secondary inline-flex cursor-pointer items-center gap-2 !py-2">{busy === 'replace' ? <Loader2 className="animate-spin" size={16}/> : <RefreshCw size={16}/>} {tr('Înlocuiește')} PDF<input type="file" accept="application/pdf,.pdf" className="hidden" disabled={!!busy} onChange={(event) => { replacePdf(event.target.files?.[0]); event.currentTarget.value = '' }}/></label>}
      {canManage && <button className={`btn-secondary inline-flex items-center gap-2 !py-2 ${layoutMode ? '!border-[#197fb5] !bg-[#edf7fc]' : ''}`} onClick={() => setLayoutMode((value) => !value)}><Settings2 size={16}/> {tr('Poziționare')}</button>}
      {canManage && <button className="btn-secondary inline-flex items-center gap-2 !py-2" onClick={addField}><Plus size={16}/> {tr('Câmp')}</button>}
      {canManage && <button className="btn-secondary inline-flex items-center gap-2 !py-2" onClick={addTodayField}><Plus size={16}/> Data de azi</button>}
      {canManage && (isDeer || isReception) && <button className="btn-secondary inline-flex items-center gap-2 !py-2" disabled={!!busy} onClick={saveModel} title="Păstrează configurarea pentru toate completările viitoare">{busy === 'model' ? <Loader2 size={16} className="animate-spin"/> : <Save size={16}/>} Salvează șablonul</button>}
      {isDeer && sourceId.startsWith('project:') && onOpenProjectRegistry && <button type="button" className="btn-secondary !py-2" onClick={onOpenProjectRegistry}>Registru DEER</button>}
      {isDeer && <><select className="input-field !w-auto !py-2" aria-label="Alege semnătura sau ștampila" value={stampKey} onChange={(event) => setStampKey(event.target.value)}>{DEER_STAMPS.map((stamp) => <option key={stamp.key} value={stamp.key}>{stamp.label}</option>)}</select><select className="input-field !w-auto !py-2" aria-label="Pagina pe care adaugi semnătura" value={activePage} onChange={(event) => showPage(Number(event.target.value))}>{Array.from({ length: pageCount }, (_, index) => <option key={index + 1} value={index + 1}>Semnătură: pagina {index + 1}</option>)}</select><button className="btn-secondary inline-flex items-center gap-2 !py-2" disabled={!!busy || !pdf} onClick={addStamp}><Stamp size={16}/> Adaugă semnătură / ștampilă</button></>}
      <button className="btn-secondary inline-flex items-center gap-2 !py-2" disabled={!!busy || (isDeer && !hasDeerSource)} onClick={() => saveSubmission()}>{busy === 'save' ? <Loader2 className="animate-spin" size={16}/> : <Save size={16}/>} {isDeer || isReception ? 'Salvează completarea' : tr('Salvează')}</button>
      <button className="btn-secondary inline-flex items-center gap-2 !py-2" disabled={!!busy || !pdf || (isDeer && !hasDeerSource)} onClick={() => downloadOrPrint(false)}><Download size={16}/> PDF</button>
      <select className="input-field !w-auto !py-2" aria-label={tr('Pagina pentru print')} value={printPage} onChange={(event) => setPrintPage(Number(event.target.value))}>
        {Array.from({ length: pageCount }, (_, index) => <option key={index + 1} value={index + 1}>{tr('Pagina')} {index + 1}</option>)}
        {pageCount > 1 && <option value={0}>{tr('Toate paginile')}</option>}
      </select>
      <button className="btn-primary inline-flex items-center gap-2 !py-2" disabled={!!busy || !pdf || (isDeer && !hasDeerSource)} onClick={() => downloadOrPrint(true)}>{busy === 'print' ? <Loader2 className="animate-spin" size={16}/> : <Printer size={16}/>} {tr('Printează')}</button>
    </header>
    {isDeer && <div className="flex flex-wrap items-center justify-between gap-3 bg-blue-50 px-5 py-2 text-xs font-medium text-[#0d5d8b]"><span>Poziționează semnătura unde trebuie și salvează șablonul. Bifa de mai jos se salvează automat pentru acest document și dosar.</span><label className="flex items-center gap-2 rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm font-bold"><input type="checkbox" checked={beneficiarySigned(values)} disabled={!!busy} onChange={(event) => saveSubmission({ ...values, [BENEFICIARY_SIGNED_KEY]: event.target.checked ? 'yes' : 'no' }, true)}/> {busy === 'signature' ? 'Salvez alegerea…' : 'Beneficiarul a semnat acest document'}</label></div>}
    {saveNotice && <div role="status" className="bg-emerald-50 px-5 py-2 text-sm font-semibold text-emerald-800">{saveNotice}</div>}
    {error && <div className="bg-red-50 px-5 py-2 text-sm font-semibold text-red-700">{error}</div>}
    <div className="flex min-h-0 flex-1">
      <main className="min-w-0 flex-1 overflow-auto p-6">
        {!pdf && !error && <div className="flex h-full items-center justify-center text-[#197fb5]"><Loader2 className="animate-spin" size={28}/></div>}
        <div className="mx-auto max-w-[820px] space-y-6">
          {pdf && Array.from({ length: pageCount }, (_, index) => {
            const pageNumber = index + 1
            return <div key={pageNumber} data-pdf-page data-pdf-page-number={pageNumber} onMouseDown={() => { setActivePage(pageNumber); setPrintPage(pageNumber) }} className="relative overflow-hidden bg-white shadow-xl">
              <PdfCanvas pdf={pdf} pageNumber={pageNumber}/>
              <div className="absolute inset-0">
                {fields.filter((field) => field.page === pageNumber).map((field) => <div key={field.id} onClick={() => setSelectedId(field.id)} className={`absolute group ${selectedId === field.id ? 'z-20' : 'z-10'}`} style={{ left: `${field.x * 100}%`, top: `${field.y * 100}%`, width: `${field.width * 100}%`, height: `${field.height * 100}%` }}>
                  {field.multiline ? <textarea aria-label={field.label} value={values[field.id] || ''} onChange={(e) => setFieldValue(field, e.target.value)} className={`h-full w-full resize-none overflow-hidden bg-white/65 px-0.5 leading-tight text-slate-950 outline-none ${layoutMode ? 'border border-dashed border-[#197fb5]' : 'border border-transparent focus:border-[#197fb5]'}`} style={{ fontSize: `${field.fontSize * 1.334}px`, fontWeight: field.bold ? 700 : 400, color: field.color || '#111827' }}/> :
                  <input aria-label={field.label} value={values[field.id] || ''} onChange={(e) => setFieldValue(field, e.target.value)} className={`h-full w-full bg-white/65 px-0.5 text-slate-950 outline-none ${layoutMode ? 'border border-dashed border-[#197fb5]' : 'border border-transparent focus:border-[#197fb5]'}`} style={{ fontSize: `${field.fontSize * 1.334}px`, fontWeight: field.bold ? 700 : 400, color: field.color || '#111827' }}/>}
                  {layoutMode && <><button title="Mută" onPointerDown={(e) => startDrag(e, field, 'move')} className="absolute -left-3 -top-3 flex h-6 w-6 cursor-move items-center justify-center rounded-full bg-[#0d5d8b] text-white shadow"><Grip size={12}/></button><button title="Redimensionează" onPointerDown={(e) => startDrag(e, field, 'resize')} className="absolute -bottom-2 -right-2 h-4 w-4 cursor-nwse-resize rounded-sm bg-[#197fb5] shadow"/></>}
                </div>)}
                {isDeer && placements.filter((item) => item.page === pageNumber).map((item) => <div key={item.id} onPointerDown={(event) => startStampDrag(event, item)} onClick={() => setSelectedStampId(item.id)} className={`absolute z-30 cursor-move touch-none ${selectedStampId === item.id ? 'ring-2 ring-[#197fb5]' : 'hover:ring-1 hover:ring-[#197fb5]'}`} style={{ left: `${item.x * 100}%`, top: `${item.y * 100}%`, width: `${item.width * 100}%`, height: `${item.height * 100}%`, transform: `rotate(${item.rotation}deg)` }}>
                  {item.stampKey === 'beneficiary-signature' && (!beneficiarySigned(values) || !stampImages[item.stampKey])
                    ? <div className="flex h-full w-full items-center justify-center border-2 border-dashed border-blue-500 bg-blue-50/50 p-1 text-center text-[10px] font-bold text-blue-700">{beneficiarySigned(values) ? 'Semnătura nu este înregistrată' : 'Poziție semnătură · inactivă'}</div>
                    : <img src={stampImages[item.stampKey] || `/api/formulare/stamps/${item.stampKey}`} alt={DEER_STAMPS.find((stamp) => stamp.key === item.stampKey)?.label || 'Semnătură'} className="h-full w-full select-none object-contain" draggable={false}/>}
                  {canManage && selectedStampId === item.id && <button type="button" title="Redimensionează ștampila" aria-label="Redimensionează ștampila" onPointerDown={(event) => startStampDrag(event, item, 'resize')} className="absolute -bottom-3 -right-3 z-40 flex h-7 w-7 cursor-nwse-resize touch-none items-center justify-center rounded-md border-2 border-white bg-[#197fb5] text-white shadow-lg"><Grip size={14}/></button>}
                </div>)}
              </div>
              <span className="absolute bottom-2 right-2 rounded bg-slate-900/65 px-2 py-1 text-[10px] text-white">Pagina {pageNumber}</span>
            </div>
          })}
        </div>
        {isDeer && selectedStamp && <div className="fixed bottom-4 left-1/2 z-[85] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2 shadow-2xl"><span className="mr-2 text-xs font-bold text-[#082b4d]">{DEER_STAMPS.find((stamp) => stamp.key === selectedStamp.stampKey)?.label}</span><select className="input-field !w-auto !py-1 text-xs" aria-label="Mută semnătura pe pagina" value={selectedStamp.page} onChange={(event) => { const page = Number(event.target.value); setPlacements((all) => all.map((item) => item.id === selectedStamp.id ? { ...item, page } : item)); showPage(page) }}>{Array.from({ length: pageCount }, (_, index) => <option key={index + 1} value={index + 1}>Pagina {index + 1}</option>)}</select><button type="button" className="btn-secondary !px-2 !py-1 text-xs" onClick={() => resizeStamp(.9)}>− Micșorează</button><button type="button" className="btn-secondary !px-2 !py-1 text-xs" onClick={() => resizeStamp(1.1)}>+ Mărește</button><button type="button" className="btn-secondary !px-2 !py-1 text-xs" onClick={() => setPlacements((all) => all.map((item) => item.id === selectedStamp.id ? { ...item, rotation: Math.max(-360, Math.min(360, item.rotation + 5)) } : item))}>↻ Rotește</button><button type="button" className="btn-secondary !px-2 !py-1 text-xs !text-red-600" onClick={() => { setPlacements((all) => all.filter((item) => item.id !== selectedStamp.id)); setSelectedStampId('') }}><Trash2 size={14}/> Șterge</button></div>}
      </main>
      {layoutMode && canManage && <aside className="w-[320px] shrink-0 overflow-auto border-l border-slate-200 bg-white p-4">
        <div className="mb-4 flex items-center gap-2"><Link2 size={17} className="text-[#197fb5]"/><b className="text-sm text-[#082b4d]">{tr('Configurare câmp')}</b></div>
        {!selected ? <p className="text-sm leading-6 text-slate-500">{tr('Selectează un câmp de pe PDF sau adaugă unul nou.')}</p> : <div className="space-y-4">
          <label className="block text-xs font-bold text-slate-500">{tr('Denumire')}<input className="input-field mt-1 w-full" value={selected.label} onChange={(e) => updateField({ label: e.target.value })}/></label>
          <label className="block text-xs font-bold text-slate-500">{tr('Preia automat din')}<select className="input-field mt-1 w-full" value={selected.binding || ''} onChange={(e) => changeFieldBinding(e.target.value)}>{bindings.map(([value, label]) => <option key={value} value={value}>{tr(label)}</option>)}</select></label>
          {!selected.binding && <div className="rounded-xl border border-blue-100 bg-blue-50 p-3"><label className="flex items-center gap-2 text-sm font-bold text-[#0d5d8b]"><input type="checkbox" checked={selected.defaultValue !== undefined} onChange={(e) => updateField({ defaultValue: e.target.checked ? values[selected.id] || '' : undefined })}/> Păstrează textul în șablon</label><p className="mt-1 text-xs leading-5 text-slate-500">Textul introdus în câmp va apărea automat la următoarele completări după „Salvează ca model”.</p></div>}
          <div className="grid grid-cols-2 gap-3"><label className="text-xs font-bold text-slate-500">{tr('Pagina')}<input type="number" min={1} max={pageCount || 50} className="input-field mt-1 w-full" value={selected.page} onChange={(e) => updateField({ page: Number(e.target.value) || 1 })}/></label><label className="text-xs font-bold text-slate-500">{tr('Font')}<input type="number" min={6} max={40} className="input-field mt-1 w-full" value={selected.fontSize} onChange={(e) => updateField({ fontSize: Number(e.target.value) || 12 })}/></label></div>
          <label className="flex items-center gap-2 text-sm font-bold text-slate-700"><input type="checkbox" checked={!!selected.bold} onChange={(e) => updateField({ bold: e.target.checked })}/> Text îngroșat (Bold)</label>
          <label className="block text-xs font-bold text-slate-500">Culoare text<div className="mt-1 flex items-center gap-2"><span className="h-6 w-6 shrink-0 rounded-full border border-slate-200" style={{ backgroundColor: selected.color || '#111827' }}/><select className="input-field w-full" value={selected.color || '#111827'} onChange={(e) => updateField({ color: e.target.value })}>{FIELD_COLORS.map((color) => <option key={color.value} value={color.value}>{color.label}</option>)}</select></div></label>
          <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={!!selected.multiline} onChange={(e) => updateField({ multiline: e.target.checked })}/> {tr('Text pe mai multe rânduri')}</label>
          <button className="inline-flex items-center gap-2 text-sm font-bold text-red-600" onClick={() => { setFields((all) => all.filter((item) => item.id !== selected.id)); setSelectedId('') }}><Trash2 size={15}/> {tr('Șterge câmpul')}</button>
        </div>}
        <div className="mt-6 border-t border-slate-200 pt-5"><button className="btn-primary flex w-full items-center justify-center gap-2" disabled={busy === 'model'} onClick={saveModel}>{busy === 'model' ? <Loader2 className="animate-spin" size={16}/> : <Save size={16}/>} {tr('Salvează')} ca model</button><p className="mt-2 text-xs leading-5 text-slate-400">{tr('Pozițiile și legăturile vor fi reutilizate la următoarele completări.')}</p></div>
      </aside>}
    </div>
  </div>
}
