'use client'

import { uploadPresigned } from '@vercel/blob/client'
import { FileText, History, Loader2, Pencil, Plus, RefreshCw, Trash2, Upload, X } from 'lucide-react'
import dynamic from 'next/dynamic'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ConnectionFormOption, ProjectFormOption } from '@/components/forms/pdf-request-editor'
import type { ConnectionReceptionDto } from '@/lib/connection-reception-storage'
import type { FormSubmissionDto, FormTemplateDto } from '@/lib/ensure-form-storage'
import type { IdentityCardRecord } from '@/lib/identity-card-storage'

const PdfRequestEditor = dynamic(() => import('@/components/forms/pdf-request-editor').then((module) => module.PdfRequestEditor), {
  ssr: false,
})

type ReceptionFormData = {
  templates: FormTemplateDto[]
  submissions: FormSubmissionDto[]
  projects: ProjectFormOption[]
  identityCards: IdentityCardRecord[]
  canEdit: boolean
}

type EditorState = {
  template: FormTemplateDto
  submission?: FormSubmissionDto
  defaultSource?: string
}

export function ReceptionForms({ records, selectedId, onSelect, connections, canManage }: {
  records: ConnectionReceptionDto[]
  selectedId: string
  onSelect: (id: string) => void
  connections: ConnectionFormOption[]
  canManage: boolean
}) {
  const [data, setData] = useState<ReceptionFormData>()
  const [editor, setEditor] = useState<EditorState>()
  const [chooser, setChooser] = useState<FormTemplateDto>()
  const [refreshing, setRefreshing] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)

  const refresh = useCallback(async () => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setRefreshing(true)
    setError('')
    try {
      const response = await fetch('/api/bransamente/receptii/formulare', { signal: controller.signal })
      if (!response.ok) throw new Error('Șabloanele de recepție nu au putut fi încărcate.')
      const result: ReceptionFormData = await response.json()
      if (!controller.signal.aborted) setData(result)
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Șabloanele de recepție nu au putut fi încărcate.')
    } finally {
      if (!controller.signal.aborted) setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
    return () => request.current?.abort()
  }, [refresh])

  async function uploadPdf(template: FormTemplateDto, file: File) {
    setBusy(template.id)
    setError('')
    try {
      if (file.type !== 'application/pdf') throw new Error('Fișierul trebuie să fie PDF.')
      if (file.size > 20 * 1024 * 1024) throw new Error('PDF-ul poate avea maximum 20 MB.')
      const safeId = template.id.replace(/[^a-zA-Z0-9_-]/g, '-')
      const blob = await uploadPresigned(`formulare/${safeId}/${crypto.randomUUID()}-${file.name}`, file, {
        access: 'private',
        handleUploadUrl: '/api/formulare/upload',
      })
      const response = await fetch(`/api/formulare/${encodeURIComponent(template.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentPathname: blob.pathname, documentName: file.name }),
      })
      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        throw new Error(body.error || 'PDF-ul nu a putut fi salvat.')
      }
      await refresh()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'PDF-ul nu a putut fi încărcat.')
    } finally {
      setBusy('')
    }
  }

  async function deleteSubmission(submission: FormSubmissionDto) {
    if (!confirm(`Ștergi completarea „${submission.title}”?`)) return
    setBusy(submission.id)
    setError('')
    try {
      const response = await fetch(`/api/formulare/submissions/${encodeURIComponent(submission.id)}`, { method: 'DELETE' })
      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        throw new Error(body.error || 'Completarea nu a putut fi ștearsă.')
      }
      await refresh()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Completarea nu a putut fi ștearsă.')
    } finally {
      setBusy('')
    }
  }

  const selected = records.find((record) => record.id === selectedId)
  const unavailable = !!busy || refreshing

  function startCompletion(template: FormTemplateDto, submission?: FormSubmissionDto) {
    setChooser(undefined)
    setEditor({ template, submission, defaultSource: selected && !submission ? `reception:${selected.id}` : undefined })
  }

  return (
    <section className="screen-only mb-5 scroll-mt-4" aria-labelledby="reception-forms-heading">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="reception-forms-heading" className="flex items-center gap-2 font-bold text-[#082b4d]">
          <FileText size={18} className="text-[#197fb5]"/> Procese verbale de recepție
        </h2>
        {data?.canEdit && <label className="flex min-w-0 flex-wrap items-center gap-2 text-sm font-bold text-[#082b4d]">
          Poziție din registru
          <select className="input-field max-w-full bg-white sm:max-w-sm" value={selected?.id || ''} onChange={(event) => onSelect(event.target.value)}>
            <option value="">Completare manuală</option>
            {records.map((record) => <option key={record.id} value={record.id}>
              {record.orderNumber}/{record.year} · {record.beneficiary || 'Fără beneficiar'}{record.approvalNumber ? ` · Aviz ${record.approvalNumber}` : ''}
            </option>)}
          </select>
        </label>}
      </div>
      {error && <div role="alert" className="mb-3 flex flex-wrap items-center gap-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
        <span>{error}</span><button type="button" className="btn-secondary !py-1" onClick={refresh}>Reîncarcă șabloanele</button>
      </div>}
      {!data && !error && <p role="status" className="flex items-center gap-2 py-2 text-sm text-slate-500"><Loader2 size={16} className="animate-spin"/> Se încarcă șabloanele…</p>}
      {data && <>
        <div className="grid gap-3 lg:grid-cols-2">
          {data.templates.map((template) => {
            const hasPdf = !!template.documentPathname
            const saved = data.submissions.find((item) => item.formTemplateId === template.id)
            const savedForReception = selected && data.submissions.find((item) =>
              item.formTemplateId === template.id && item.sourceType === 'RECEPTION' && item.sourceId === selected.id)
            return <article key={template.id} className="card flex flex-col gap-3 p-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#edf7fc] text-[#197fb5]"><FileText size={20}/></div>
                <div className="min-w-0">
                  <h3 className="font-extrabold text-[#082b4d]">{template.title}</h3>
                  <p className="text-xs text-slate-500">{hasPdf ? `${template.fieldSchema.length} câmpuri configurate` : 'Încarcă PDF-ul anexei pentru a configura câmpurile.'}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {hasPdf && data.canEdit && <button type="button" className="btn-primary inline-flex items-center gap-2 !py-2 text-sm" disabled={unavailable} onClick={() => {
                  if (!selected && saved) setChooser(template)
                  else startCompletion(template, savedForReception || undefined)
                }}>
                  <Pencil size={15}/> {savedForReception ? 'Continuă completarea' : 'Completează pe PDF'}
                </button>}
                {hasPdf && data.canEdit && savedForReception && <button type="button" className="btn-secondary inline-flex items-center gap-2 !py-2 text-sm" disabled={unavailable} onClick={() => startCompletion(template)}>
                  <Plus size={15}/> Completare nouă
                </button>}
                {hasPdf && <a className="btn-secondary !py-2 text-sm" href={`/api/formulare/${encodeURIComponent(template.id)}/document`} target="_blank" rel="noopener noreferrer">PDF gol</a>}
                {canManage && <PdfUploadButton template={template} busy={busy} onUpload={uploadPdf}/>}
              </div>
            </article>
          })}
        </div>
        {data.canEdit && data.submissions.length > 0 && <details className="card mt-3 px-4 py-3">
          <summary className="cursor-pointer text-sm font-bold text-[#082b4d]"><History size={16} className="mr-2 inline text-[#197fb5]"/>Completări salvate ({data.submissions.length})</summary>
          <div className="mt-2 divide-y divide-slate-100">
            {data.submissions.map((submission) => {
              const template = data.templates.find((item) => item.id === submission.formTemplateId)
              return <div key={submission.id} className="flex flex-wrap items-center gap-2 py-2">
                <div className="min-w-0 flex-1 text-sm">
                  <b className="block break-words text-[#082b4d]">{submission.title}</b>
                  <p className="text-xs text-slate-500">{template?.title} · {new Date(submission.updatedAt).toLocaleString('ro-RO')}</p>
                </div>
                {template?.documentPathname && <button type="button" className="btn-secondary !py-1.5 text-xs" disabled={unavailable} onClick={() => startCompletion(template, submission)}>Redeschide</button>}
                <button type="button" className="round-action !text-rose-600" disabled={unavailable} aria-label={`Șterge completarea ${submission.title}`} onClick={() => deleteSubmission(submission)}><Trash2 size={15}/></button>
              </div>
            })}
          </div>
        </details>}
        {data.canEdit && chooser && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/45 p-4" onMouseDown={() => setChooser(undefined)}>
          <div role="dialog" aria-modal="true" aria-labelledby="reception-completion-heading" className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl" onMouseDown={(event) => event.stopPropagation()} onKeyDown={(event) => {
            if (event.key === 'Escape') setChooser(undefined)
          }}>
            <header className="mb-3 flex items-center justify-between gap-3">
              <h3 id="reception-completion-heading" className="text-lg font-bold text-[#082b4d]">{chooser.title} · Alege completarea</h3>
              <button type="button" autoFocus className="round-action" aria-label="Închide" onClick={() => setChooser(undefined)}><X size={17}/></button>
            </header>
            <div className="divide-y divide-slate-100">
              {data.submissions.filter((item) => item.formTemplateId === chooser.id).map((submission) => <button key={submission.id} type="button" className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-3 text-left hover:bg-slate-50" onClick={() => startCompletion(chooser, submission)}>
                <span className="min-w-0 flex-1">
                  <b className="block break-words text-sm text-[#082b4d]">{submission.title}</b>
                  <span className="text-xs text-slate-500">{new Date(submission.updatedAt).toLocaleString('ro-RO')}</span>
                </span>
                <span className="text-xs font-bold text-[#0d5d8b]">Redeschide</span>
              </button>)}
            </div>
            <div className="mt-4 flex justify-end"><button type="button" className="btn-primary inline-flex items-center gap-2" onClick={() => startCompletion(chooser)}><Plus size={16}/> Completare nouă</button></div>
          </div>
        </div>}
        {data.canEdit && editor && <PdfRequestEditor
          template={editor.template}
          initialSubmission={editor.submission}
          defaultSource={editor.defaultSource}
          receptions={records}
          connections={connections}
          projects={data.projects}
          identityCards={data.identityCards}
          borderouri={[]}
          canManage={canManage}
          onClose={() => { setEditor(undefined); void refresh() }}
        />}
      </>}
    </section>
  )
}

function PdfUploadButton({ template, busy, onUpload }: {
  template: FormTemplateDto
  busy: string
  onUpload: (template: FormTemplateDto, file: File) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const hasPdf = !!template.documentPathname
  const Icon = busy === template.id ? Loader2 : hasPdf ? RefreshCw : Upload

  return <>
    <button type="button" className="btn-secondary inline-flex items-center gap-2 !py-2 text-sm" disabled={!!busy} onClick={() => input.current?.click()}>
      <Icon size={15} className={busy === template.id ? 'animate-spin' : undefined}/>
      {hasPdf ? 'Înlocuiește' : 'Încarcă PDF'}
    </button>
    <input hidden ref={input} type="file" accept="application/pdf,.pdf" onChange={(event) => {
      const file = event.currentTarget.files?.[0]
      event.currentTarget.value = ''
      if (file) onUpload(template, file)
    }}/>
  </>
}
