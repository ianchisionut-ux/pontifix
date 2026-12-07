import type { ConnectionReceptionDto } from '@/lib/connection-reception-storage'

export const RECEPTION_FORM_BINDINGS = [
  ['reception.orderNumber', 'Recepție: Număr de ordine'],
  ['reception.year', 'Recepție: An'],
  ['reception.workType', 'Recepție: Tip lucrare'],
  ['reception.beneficiary', 'Recepție: Beneficiar'],
  ['reception.location', 'Recepție: Amplasament'],
  ['reception.lot', 'Recepție: Lot'],
  ['reception.approvalNumber', 'Recepție: Număr aviz'],
  ['reception.approvalDate', 'Recepție: Data aviz'],
] as const

export function receptionBoundValue(binding: string, reception: ConnectionReceptionDto): string | undefined {
  switch (binding) {
    case 'reception.orderNumber': return String(reception.orderNumber)
    case 'reception.year': return String(reception.year)
    case 'reception.workType':
    case 'connection.TipBransament': return reception.workType
    case 'reception.beneficiary':
    case 'connection.Beneficiar':
    case 'project.beneficiary': return reception.beneficiary
    case 'reception.location':
    case 'connection.Amplasament':
    case 'project.address': return reception.location
    case 'reception.lot': return reception.lot
    case 'reception.approvalNumber': return reception.approvalNumber
    case 'reception.approvalDate': return reception.expirationDate
    case 'connection.object': return [reception.workType, reception.location].filter(Boolean).join(' - ')
    default: return undefined
  }
}
