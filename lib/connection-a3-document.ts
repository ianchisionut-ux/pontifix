import fs from 'node:fs/promises'
import path from 'node:path'
import fontkit from '@pdf-lib/fontkit'
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import PizZip from 'pizzip'
import { addA3VoltageFields } from '@/lib/connection-a3-pdf'
import type { ConnectionFields } from '@/lib/connection-fields'

const A3_WIDTH = 1190.5511811
const A3_HEIGHT = 841.8897638
const INK = rgb(0, 112 / 255, 192 / 255)
const INSET = 3

// Positions in points measured on the original sheet, independent of Word's line flow.
const SHEET_IMAGES = [
  { name: 'image1.png', x: .05, y: 3.989, width: 1191.95, height: 842.45 },
  { name: 'image2.png', x: 0, y: 1.039, width: 1190.05, height: 840.9 },
]

function cleanText(value: string) {
  return value.trim().replace(/\s+/gu, ' ')
}

function drawOnLine(page: PDFPage, font: PDFFont, value: string, start: number, end: number, line: number, center = false) {
  const text = cleanText(value)
  if (!text) return
  const widthAt14 = font.widthOfTextAtSize(text, 14)
  const size = Math.min(14, (end - start) * 14 / widthAt14)
  const x = center ? (start + end - font.widthOfTextAtSize(text, size)) / 2 : start
  page.drawText(text, { x, y: A3_HEIGHT - line + INSET, size, font, color: INK })
}

function drawAddress(page: PDFPage, font: PDFFont, fields: ConnectionFields) {
  const address = cleanText(fields.AmplasamentA3 || fields.Amplasament)
  const number = cleanText(fields.Nrloc)
  const text = number
    ? [address.replace(/(?:^|[,\s]+)nr\.?\s*[^,\s]+$/iu, ''), `nr. ${number}`].filter(Boolean).join(', ')
    : address
  if (!text) return

  const start = 685
  const available = 890 - start
  const widthAt14 = (line: string) => font.widthOfTextAtSize(line, 14)
  if (widthAt14(text) <= available) {
    drawOnLine(page, font, text, start, 890, 569.9)
    return
  }

  // Keep the two lines readable by choosing a word boundary near the measured center.
  const breaks = [...text.matchAll(/ /g)].map((space) => space.index!)
  const candidates = breaks.length ? breaks : Array.from({ length: text.length - 1 }, (_, index) => index + 1)
  let low = 0
  let high = candidates.length - 1
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    const index = candidates[middle]
    if (widthAt14(text.slice(0, index)) < widthAt14(text.slice(index))) low = middle + 1
    else high = middle
  }
  let lines = [text, '']
  let widest = widthAt14(text)
  for (const index of candidates.slice(Math.max(0, low - 1), low + 2)) {
    const pair = [text.slice(0, index).trim(), text.slice(index).trim()]
    const width = Math.max(...pair.map(widthAt14))
    if (width < widest) { lines = pair; widest = width }
  }
  const size = Math.min(14, available * 14 / widest)
  page.drawText(lines[0], { x: start, y: A3_HEIGHT - 569.9 + INSET, size, font, color: INK })
  if (lines[1]) page.drawText(lines[1], { x: start, y: A3_HEIGHT - 586.5 + INSET, size, font, color: INK })
}

export async function generateConnectionA3Pdf(fields: ConnectionFields) {
  const [template, fontBytes] = await Promise.all([
    fs.readFile(path.join(process.cwd(), 'assets', 'bransamente', 'a3-template.docx')),
    fs.readFile(path.join(process.cwd(), 'node_modules', 'pdfjs-dist', 'standard_fonts', 'LiberationSans-Regular.ttf')),
  ])
  const archive = new PizZip(template)
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  const font = await pdf.embedFont(fontBytes, { subset: true })
  pdf.setTitle('Dosar A3')

  for (const { name, ...position } of SHEET_IMAGES) {
    const image = archive.file(`word/media/${name}`)
    if (!image) throw new Error('Lipsește imaginea formularului A3.')
    const page = pdf.addPage([A3_WIDTH, A3_HEIGHT])
    page.drawImage(await pdf.embedPng(image.asUint8Array()), position)
  }

  const front = pdf.getPage(0)
  const slash = fields.ATR.indexOf('/')
  const atrNumber = slash < 0 ? fields.ATR : fields.ATR.slice(0, slash)
  const atrDate = slash < 0 ? '' : fields.ATR.slice(slash + 1)
  const power = fields.KW2.replace(/\s*kW\s*$/iu, '')

  drawOnLine(front, font, fields.NrContract, 731, 759, 77.2, true)
  drawOnLine(front, font, fields.DATA, 771, 859, 77.2)
  drawOnLine(front, font, fields.Beneficiar, 945, 1148, 143.1, true)
  drawOnLine(front, font, atrNumber, 717, 890, 405.7)
  drawOnLine(front, font, atrDate, 705, 805, 421.9)
  drawOnLine(front, font, power, 729, 795, 438.5, true)
  drawOnLine(front, font, power, 1054, 1137, 536.8, true)
  drawAddress(front, font, fields)

  addA3VoltageFields(pdf)
  return pdf.save()
}
