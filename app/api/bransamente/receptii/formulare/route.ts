import { NextResponse } from 'next/server'
import { getConnectionAccess } from '@/lib/connection-access'
import { listReceptionForms } from '@/lib/ensure-form-storage'
import { listIdentityCards } from '@/lib/identity-card-storage'
import { prisma } from '@/lib/prisma'

export async function GET() {
  const access = await getConnectionAccess()
  if (!access) return NextResponse.json({ error: 'Neautorizat.' }, { status: 401 })

  const { businessId, role } = access
  const canEdit = role !== 'STAFF'
  const [forms, projectRows, identityCards] = await Promise.all([
    listReceptionForms(businessId, canEdit),
    canEdit ? prisma.project.findMany({
      where: { businessId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, name: true, beneficiary: true, beneficiaryPhone: true, address: true, certificateNumber: true, certificateDate: true },
    }) : [],
    canEdit ? listIdentityCards(businessId) : [],
  ])
  const projects = projectRows.map((row) => ({
    id: row.id,
    name: row.name,
    beneficiary: row.beneficiary || '',
    beneficiaryPhone: row.beneficiaryPhone || '',
    address: row.address || '',
    certificateNumber: row.certificateNumber || '',
    certificateDate: row.certificateDate?.toLocaleDateString('ro-RO') || '',
  }))

  return NextResponse.json({ ...forms, projects, identityCards, canEdit }, {
    headers: { 'Cache-Control': 'private, no-store' },
  })
}
