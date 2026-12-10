import assert from 'node:assert/strict'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { extractDeerPdfSelectableText } from '../lib/deer-pdf-text.ts'

async function syntheticPdf(pageCount: number, textPage = 0) {
  const document = await PDFDocument.create()
  const font = await document.embedFont(StandardFonts.Helvetica)
  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
    const page = document.addPage([595, 842])
    if (pageNumber === textPage) page.drawText('ATR nr. 9000000000001 Beneficiar: EXEMPLU TEST', { x: 50, y: 750, size: 12, font })
  }
  return Buffer.from(await document.save())
}

const threePages = await syntheticPdf(3, 2)
assert.match(await extractDeerPdfSelectableText(threePages), /ATR nr\. 9000000000001/)
assert.equal(await extractDeerPdfSelectableText(threePages, { maxPages: 2 }), '', 'No partial text from an overlong PDF')
assert.equal(await extractDeerPdfSelectableText(threePages, { maxCharacters: 20 }), '', 'No partial text when the output cap is reached')
assert.match(await extractDeerPdfSelectableText(await syntheticPdf(19, 19)), /ATR nr\. 9000000000001/, 'Text on page 19 is included')
assert.equal(await extractDeerPdfSelectableText(await syntheticPdf(21, 1)), '', 'A PDF above the page cap is not partially scanned')
assert.equal(await extractDeerPdfSelectableText(await syntheticPdf(1)), '', 'Image-only or blank pages have no selectable text')
assert.equal(await extractDeerPdfSelectableText(Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(110, 0x78)])), '', 'Malformed PDF fails closed')

console.log('DEER PDF selectable-text limits and extraction passed.')
