'use client'

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Check, Loader2, Mail, MessageCircle, Plus, Printer, Save, Trash2, X } from 'lucide-react'
import { formatLei, normalizeOfferSheet, offerTotals, type AtrOcrData, type OfferSheetData } from '@/lib/offer-sheet'

type SheetOffer = {
  id: string; name: string; phone: string; email: string; location: string | null; serviceType: string; message: string | null; createdAt: string
  atrOcrData: AtrOcrData | null; offerData: OfferSheetData | null
}

function offerPrintTitle(customerName: string) {
  const cleanName = customerName.normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim()
  const name = Array.from(cleanName).slice(0, 100).join('').replace(/^[.\s]+|[.\s]+$/g, '')
  return name ? 'Ofertă Elmont - ' + name : 'Ofertă Elmont'
}

export function OfferSheetEditor({ offer, onClose, onSaved }: { offer: SheetOffer; onClose: () => void; onSaved: (data: OfferSheetData, sent?: boolean) => void }) {
  const paperRef = useRef<HTMLElement>(null)
  const printCleanup = useRef<(() => void) | null>(null)
  const [data, setData] = useState<OfferSheetData>(() => normalizeOfferSheet(offer.offerData, offer, offer.atrOcrData))
  const [busy, setBusy] = useState<'save' | 'email' | 'whatsapp' | null>(null)
  const [notice, setNotice] = useState('')
  const totals = useMemo(() => offerTotals(data), [data])
  useEffect(() => () => { printCleanup.current?.() }, [])
  function update<K extends keyof OfferSheetData>(key: K, value: OfferSheetData[K]) { setData((current) => ({ ...current, [key]: value })) }
  function updateTax(index: number, patch: Partial<OfferSheetData['additionalTaxes'][number]>) {
    setData((current) => ({ ...current, additionalTaxes: current.additionalTaxes.map((tax, position) => position === index ? { ...tax, ...patch } : tax) }))
  }

  async function call(action: 'sheet' | 'send-email' | 'send-whatsapp') {
    const mode = action === 'sheet' ? 'save' : action === 'send-email' ? 'email' : 'whatsapp'
    setBusy(mode); setNotice('')
    try {
      let offerImage: string | undefined
      if (action === 'send-email') {
        if (!paperRef.current) throw new Error('Fișa ofertei nu este pregătită pentru trimitere.')
        await document.fonts.ready
        const { toPng } = await import('html-to-image')
        offerImage = await toPng(paperRef.current, { cacheBust: true, pixelRatio: 2, backgroundColor: '#ffffff' })
        if (!offerImage.startsWith('data:image/png;base64,')) throw new Error('Imaginea ofertei nu a putut fi generată.')
      }
      const response = await fetch(`/api/offers/${offer.id}/${action}`, { method: action === 'sheet' ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...data, ...(offerImage ? { offerImage } : {}) }) })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.error || 'Operațiunea nu a reușit.')
      if (result.offerData) setData(result.offerData)
      if (action === 'send-whatsapp' && !result.sent && result.fallbackUrl) {
        window.open(result.fallbackUrl, '_blank', 'noopener,noreferrer')
        setNotice('Am deschis WhatsApp cu oferta completată. Verifică și apasă Trimite.')
      } else setNotice(action === 'sheet' ? 'Fișa a fost salvată.' : action === 'send-email' ? 'Oferta a fost trimisă prin e-mail.' : 'Oferta a fost trimisă prin WhatsApp.')
      onSaved(result.offerData || data, action !== 'sheet' && !!result.sent)
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Operațiunea nu a reușit.') }
    finally { setBusy(null) }
  }

  function printOffer() {
    if (!paperRef.current) return
    printCleanup.current?.()
    const printTitle = offerPrintTitle(data.customerName.trim() || offer.name)
    const previousTitle = document.title
    const frame = document.createElement('iframe')
    frame.id = 'offer-print-frame'
    frame.title = printTitle
    frame.style.cssText = 'position:fixed;left:-9999px;top:0;width:210mm;height:297mm;border:0;opacity:0;pointer-events:none'
    const stylesheets = Array.from(document.querySelectorAll<HTMLLinkElement | HTMLStyleElement>('link[rel="stylesheet"],style')).map((node) => node.outerHTML).join('')
    frame.srcdoc = `<!doctype html><html lang="ro"><head><base href="${location.origin}/">${stylesheets}<style>@page { size: A4 portrait; margin: 9mm 10mm; }</style></head><body class="offer-print-document">${paperRef.current.outerHTML}</body></html>`
    let timer: number | undefined
    const cleanup = () => {
      window.removeEventListener('afterprint', cleanup)
      frame.contentWindow?.removeEventListener('afterprint', cleanup)
      frame.remove()
      window.clearTimeout(timer)
      if (printCleanup.current !== cleanup) return
      printCleanup.current = null
      if (document.title === printTitle) document.title = previousTitle
    }
    printCleanup.current = cleanup
    document.title = printTitle
    timer = window.setTimeout(cleanup, 60000)
    frame.onload = async () => {
      frame.onload = null
      const content = frame.contentDocument
      const printWindow = frame.contentWindow
      if (!content || !printWindow) { cleanup(); return }
      content.title = printTitle
      await content.fonts.ready
      await Promise.all(Array.from(content.images).map((image) => image.decode().catch(() => undefined)))
      if (printCleanup.current !== cleanup) return
      window.addEventListener('afterprint', cleanup, { once: true })
      printWindow.addEventListener('afterprint', cleanup, { once: true })
      printWindow.focus()
      printWindow.print()
    }
    document.body.appendChild(frame)
  }

  return <div className="offer-editor-overlay" role="dialog" aria-modal="true">
    <div className="offer-editor-shell">
      <header className="offer-editor-toolbar no-print"><div className="offer-editor-title"><p className="text-xs font-black uppercase tracking-[.16em] text-[#197fb5]">Fișa ofertei</p><h2 className="break-words text-xl font-bold text-[#082b4d]">{data.customerName || offer.name}</h2></div><div className="offer-editor-actions"><button className="btn-secondary" onClick={() => call('sheet')} disabled={!!busy}>{busy === 'save' ? <Loader2 size={16} className="animate-spin"/> : <Save size={16}/>} Salvează</button><button className="btn-secondary" onClick={printOffer}><Printer size={16}/> Print / PDF</button><button className="btn-secondary text-emerald-700" onClick={() => call('send-whatsapp')} disabled={!!busy}>{busy === 'whatsapp' ? <Loader2 size={16} className="animate-spin"/> : <MessageCircle size={16}/>} WhatsApp</button><button className="btn-primary" onClick={() => call('send-email')} disabled={!!busy}>{busy === 'email' ? <Loader2 size={16} className="animate-spin"/> : <Mail size={16}/>} E-mail</button><button className="round-action offer-editor-close" onClick={onClose} aria-label="Închide"><X size={18}/></button></div></header>
      {notice && <div className="no-print mx-5 mt-3 flex items-center gap-2 rounded-xl bg-[#edf7fc] px-4 py-3 text-sm font-semibold text-[#0f679b]"><Check size={16}/>{notice}</div>}
      <div className="offer-editor-grid">
        <section className="offer-fields no-print">
          {offer.atrOcrData && <div className="rounded-2xl border border-[#b8dded] bg-[#edf7fc] p-4 text-xs leading-5 text-[#0f679b]"><strong>Date precompletate din ATR</strong><br/>OCR local · încredere {Math.round(offer.atrOcrData.confidence * 100)}%. Verifică toate câmpurile.</div>}
          <div className="grid gap-3 sm:grid-cols-2"><Field label="Număr ofertă" value={data.offerNumber} onChange={(v) => update('offerNumber', v)}/><Field label="Data" type="date" value={data.offerDate} onChange={(v) => update('offerDate', v)}/><Field label="Beneficiar" value={data.customerName} onChange={(v) => update('customerName', v)}/><Field label="Telefon" value={data.customerPhone} onChange={(v) => update('customerPhone', v)}/><Field label="E-mail" value={data.customerEmail} onChange={(v) => update('customerEmail', v)}/><Field label="Locul lucrării" value={data.workLocation} onChange={(v) => update('workLocation', v)}/></div>
          <Field label="Obiectul / tipul ofertei" value={data.serviceType} onChange={(v) => update('serviceType', v)}/>
          <label className="offer-field">Tip branșament<select value={data.connectionType} onChange={(e) => update('connectionType', e.target.value as OfferSheetData['connectionType'])}><option value="NESPECIFICAT">Nespecificat</option><option value="MONOFAZAT">Monofazat</option><option value="TRIFAZAT">Trifazat</option></select></label>
          <div className="offer-values-header"><h3 className="offer-fields-title">Valori fără TVA</h3><button type="button" className="btn-secondary offer-add-tax-button" onClick={() => update('additionalTaxes', [...data.additionalTaxes, { description: '', amount: 0, vatRate: 0 }])}><Plus size={15}/> Adaugă altă taxă</button></div><div className="grid gap-3 sm:grid-cols-2"><NumberField label="Execuție branșament" value={data.executionNet} onChange={(v) => update('executionNet', v)}/><Field label="Ramburs estimat" value={data.reimbursement} onChange={(v) => update('reimbursement', v)} placeholder="ex. 2.430 lei"/><NumberField label="Proiect / documentație" value={data.projectNet} onChange={(v) => update('projectNet', v)}/><NumberField label="TVA (%)" value={data.vatRate} onChange={(v) => update('vatRate', v)}/></div>
          {data.additionalTaxes.map((tax, index) => <div key={index} className="mt-3 flex items-end gap-2"><div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[minmax(0,1fr)_100px_75px]"><Field label={`Taxă suplimentară ${index + 1}`} value={tax.description} onChange={(v) => updateTax(index, { description: v })} placeholder="Denumirea taxei"/><NumberField label="Valoare" value={tax.amount} onChange={(v) => updateTax(index, { amount: v })}/><NumberField label="TVA (%)" value={tax.vatRate} onChange={(v) => updateTax(index, { vatRate: v })} showZero/></div><button type="button" className="round-action text-rose-500" aria-label={`Șterge taxa ${index + 1}`} onClick={() => update('additionalTaxes', data.additionalTaxes.filter((_, position) => position !== index))}><Trash2 size={16}/></button></div>)}
          <label className="mt-3 flex items-center gap-2 text-sm font-bold text-slate-700"><input type="checkbox" checked={data.panelIncluded} onChange={(e) => update('panelIncluded', e.target.checked)} className="accent-[#197fb5]"/> Include tablou electric opțional</label>{data.panelIncluded && <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_150px]"><Field label="Descriere tablou" value={data.panelDescription} onChange={(v) => update('panelDescription', v)}/><NumberField label="Valoare" value={data.panelNet} onChange={(v) => update('panelNet', v)}/></div>}
          <h3 className="offer-fields-title">Condiții și detalii</h3><Field label="Valabilitatea ofertei" value={data.validity} onChange={(v) => update('validity', v)}/><Field label="Termen de execuție" value={data.executionTerm} onChange={(v) => update('executionTerm', v)}/><Field label="Condiții de plată" value={data.paymentTerms} onChange={(v) => update('paymentTerms', v)}/><Area label="Detalii primite de la beneficiar" value={data.customerDetails} onChange={(v) => update('customerDetails', v)}/><Area label="Observații incluse în ofertă" value={data.offerNotes} onChange={(v) => update('offerNotes', v)}/>
        </section>
        <div className="offer-paper-preview" aria-label="Previzualizare ofertă, derulează lateral pentru a vedea pagina completă"><OfferPaper data={data} totals={totals} paperRef={paperRef}/></div>
      </div>
    </div>
  </div>
}

function OfferPaper({ data, totals, paperRef }: { data: OfferSheetData; totals: ReturnType<typeof offerTotals>; paperRef: RefObject<HTMLElement | null> }) {
  const type = data.connectionType === 'NESPECIFICAT' ? '' : ` ${data.connectionType.toLowerCase()}`
  return <article ref={paperRef} className="offer-print-sheet">
    <header className="offer-paper-header"><img src="/elmont-logo.png" alt="Elmont"/><div><strong>ELMONT S.A.</strong><span>Proiectare și execuție instalații electrice</span><small>CUI 9710508 · J1997000155315</small></div><div className="text-right"><b>OFERTĂ</b><span>Nr. {data.offerNumber}</span><small>{new Date(data.offerDate).toLocaleDateString('ro-RO')}</small></div></header>
    <div className="offer-paper-band"><h1>{data.serviceType}{type}</h1><p>Fișă tehnico-economică pentru beneficiar</p></div>
    <section className="offer-paper-client"><div><small>BENEFICIAR</small><strong>{data.customerName || '—'}</strong><span>{data.customerPhone || '—'} · {data.customerEmail || '—'}</span></div><div><small>LOCUL LUCRĂRII</small><strong>{data.workLocation || '—'}</strong></div></section>
    <section><h2>Obiectul ofertei</h2><p>Elmont S.A. propune realizarea serviciilor de proiectare și/sau execuție pentru obiectivul descris mai jos, pe baza datelor furnizate de beneficiar.</p>{data.customerDetails && <div className="offer-paper-note">{data.customerDetails}</div>}</section>
    <section><h2>Structura ofertei</h2><table className="offer-paper-table"><thead><tr><th>Nr.</th><th>Serviciu / lucrare</th><th>Valoare fără TVA</th><th>TVA</th><th>Total</th></tr></thead><tbody>{[
      ...(data.executionNet > 0 ? [{ label: 'Execuție branșament electric', value: data.executionNet }] : []),
      ...(data.projectNet > 0 ? [{ label: 'Proiect pentru obținerea autorizației de execuție a branșamentului', value: data.projectNet }] : []),
      ...(data.panelIncluded && data.panelNet > 0 ? [{ label: `Opțional: ${data.panelDescription}`, value: data.panelNet }] : []),
      ...data.additionalTaxes.filter((tax) => tax.amount > 0).map((tax) => ({ label: tax.description.trim() || 'Taxă suplimentară', value: tax.amount, vat: tax.vatRate })),
    ].map((row, index) => <PriceRow key={index} nr={String(index + 1)} label={row.label} value={row.value} vat={'vat' in row ? row.vat : data.vatRate}/>)} {!totals.net && <tr><td>—</td><td>Valorile se completează de ofertant</td><td>—</td><td>{data.vatRate}%</td><td>—</td></tr>}</tbody><tfoot><tr><td colSpan={2}>TOTAL OFERTĂ</td><td>{formatLei(totals.net)}</td><td>{formatLei(totals.vat)}</td><td>{formatLei(totals.gross)}</td></tr></tfoot></table>{data.reimbursement && <p className="offer-paper-reimbursement"><strong>Ramburs estimat:</strong> {data.reimbursement}</p>}</section>
    <section className="offer-paper-conditions"><h2>Condiții comerciale</h2><div><p><small>VALABILITATE</small>{data.validity}</p><p><small>TERMEN DE EXECUȚIE</small>{data.executionTerm}</p><p><small>CONDIȚII DE PLATĂ</small>{data.paymentTerms}</p></div></section>
    {data.offerNotes && <section><h2>Observații</h2><div className="offer-paper-note">{data.offerNotes}</div></section>}
    <footer className="offer-paper-footer"><div><strong>ELMONT S.A.</strong><span>Str. 22 Decembrie 1989, nr. 113, Zalău, Sălaj</span><span>Lucrări de construcții pentru electricitate și telecomunicații</span></div><div><span>Întocmit,</span><strong>________________________</strong></div><div><span>Acceptat beneficiar,</span><strong>________________________</strong></div></footer>
  </article>
}

function PriceRow({ nr, label, value, vat }: { nr: string; label: string; value: number; vat: number }) { const tax = value * vat / 100; return <tr><td>{nr}</td><td>{label}</td><td>{formatLei(value)}</td><td>{formatLei(tax)}</td><td>{formatLei(value + tax)}</td></tr> }
function Field({ label, value, onChange, type = 'text', placeholder = '' }: { label: string; value: string; onChange: (value: string) => void; type?: string; placeholder?: string }) { return <label className="offer-field">{label}<input type={type} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)}/></label> }
function NumberField({ label, value, onChange, showZero = false }: { label: string; value: number; onChange: (value: number) => void; showZero?: boolean }) { return <label className="offer-field">{label}<input type="number" min="0" step="0.01" value={showZero ? value : value || ''} onChange={(e) => onChange(Number(e.target.value) || 0)}/></label> }
function Area({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) { return <label className="offer-field">{label}<textarea value={value} onChange={(e) => onChange(e.target.value)}/></label> }

