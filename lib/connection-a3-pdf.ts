import { PDFDict, PDFDocument, PDFHexString, PDFName, StandardFonts, rgb } from 'pdf-lib'

const DEFAULT_VOLTAGE = '0,4'
const FIRST_PAGE_WIDTH_PT = 1190.55
const FIRST_PAGE_HEIGHT_PT = 841.89
const FIELD_HEIGHT_PT = 17
const CLEARANCE_ABOVE_LINE_PT = 1.1

// Positions in the scanned landscape A3 form, measured from its top-left corner.
const VOLTAGE_FIELDS = [
  { name: 'a3TensiuneAlimentare', label: 'II.1 Tensiunea nominală de alimentare (kV)', left: 1001.9, lineTop: 372.5, width: 26.1 },
  { name: 'a3TensiuneUtilizare', label: 'II.2 Tensiunea nominală de utilizare (kV)', left: 1095.7, lineTop: 520.3, width: 42.8 },
] as const

export function addA3VoltageFields(pdf: PDFDocument) {
  const firstPage = pdf.getPage(0)
  const { width, height } = firstPage.getSize()
  const scaleX = width / FIRST_PAGE_WIDTH_PT
  const scaleY = height / FIRST_PAGE_HEIGHT_PT
  const form = pdf.getForm()
  const font = pdf.embedStandardFont(StandardFonts.Helvetica)

  // PDF viewers need the font resource when updating a widget after editing.
  const formDictionary = form.acroForm.dict
  const resourcesKey = PDFName.of('DR')
  const resources = formDictionary.lookupMaybe(resourcesKey, PDFDict) ?? pdf.context.obj({})
  const fontsKey = PDFName.of('Font')
  const fonts = resources.lookupMaybe(fontsKey, PDFDict) ?? pdf.context.obj({})
  fonts.set(PDFName.of(font.name), font.ref)
  resources.set(fontsKey, fonts)
  formDictionary.set(resourcesKey, resources)

  for (const spec of VOLTAGE_FIELDS) {
    const field = form.createTextField(spec.name)
    field.setText(DEFAULT_VOLTAGE)
    field.setMaxLength(5)
    field.acroField.dict.set(PDFName.of('TU'), PDFHexString.fromText(spec.label))
    field.acroField.dict.set(PDFName.of('DV'), PDFHexString.fromText(DEFAULT_VOLTAGE))
    field.addToPage(firstPage, {
      x: spec.left * scaleX,
      y: height - (spec.lineTop - CLEARANCE_ABOVE_LINE_PT) * scaleY,
      width: spec.width * scaleX,
      height: FIELD_HEIGHT_PT * scaleY,
      font,
      textColor: rgb(0, 112 / 255, 192 / 255),
      backgroundColor: undefined,
      borderColor: undefined,
      borderWidth: 0,
    })
    field.setFontSize(14 * scaleY)
    field.defaultUpdateAppearances(font)
    // Keep the initial appearance while allowing longer edited values to fit the narrow line.
    field.acroField.setFontSize(0)
  }
}
