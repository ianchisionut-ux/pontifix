import assert from 'node:assert/strict'
import { AnnotationFlags, PDFDocument, PDFStream } from 'pdf-lib'
import { addA3VoltageFields } from '../lib/connection-a3-pdf'

const voltageFields = ['a3TensiuneAlimentare', 'a3TensiuneUtilizare'] as const

async function main() {
  const pdf = await PDFDocument.create()
  pdf.addPage([1190.55, 841.89])
  pdf.addPage([1190.55, 841.89])
  addA3VoltageFields(pdf)

  const saved = await PDFDocument.load(await pdf.save())
  const form = saved.getForm()
  assert.equal(saved.getPageCount(), 2)
  assert.equal(saved.getPage(0).node.Annots()?.size(), 2)
  assert.equal(saved.getPage(1).node.Annots()?.size() ?? 0, 0)
  assert.equal(form.getFields().length, 2)

  for (const [index, name] of voltageFields.entries()) {
    const field = form.getTextField(name)
    assert.equal(field.getText(), '0,4')
    assert.equal(field.isReadOnly(), false)
    const [widget] = field.acroField.getWidgets()
    assert.ok(widget.hasFlag(AnnotationFlags.Print))
    assert.ok(widget.getAppearances()?.normal instanceof PDFStream)
    const box = widget.getRectangle()
    const lineTop = index === 0 ? 372.5 : 520.3
    assert.ok(saved.getPage(0).getHeight() - box.y < lineTop,
      'Câmpul trebuie să se oprească deasupra liniei din formular')
  }

  form.getTextField(voltageFields[0]).setText('0,23')
  const edited = await PDFDocument.load(await saved.save())
  assert.equal(edited.getForm().getTextField(voltageFields[0]).getText(), '0,23')
  assert.equal(edited.getForm().getTextField(voltageFields[1]).getText(), '0,4')
  console.log('Câmpurile de tensiune sunt editabile și se tipăresc pe prima pagină A3.')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
