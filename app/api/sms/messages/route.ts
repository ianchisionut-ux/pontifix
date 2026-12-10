import { NextResponse } from 'next/server'
import { getConnectionAccess } from '@/lib/connection-access'
import { listRecentSms } from '@/lib/sms-gateway'

export async function GET() {
  const access = await getConnectionAccess()
  if (!access) return NextResponse.json({ error: 'Neautorizat.' }, { status: 401 })
  if (!access.canManage) return NextResponse.json({ error: 'Doar Super Adminul poate vedea mesajele SMS.' }, { status: 403 })
  return NextResponse.json(await listRecentSms(access.businessId), { headers: { 'Cache-Control': 'no-store' } })
}
