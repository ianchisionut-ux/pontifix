import { redirect } from 'next/navigation'
import type { Metadata } from 'next'
import { SidebarUserBlock } from '@/components/sidebar-user-block'
import { ResponsiveShell } from '@/components/responsive-shell'
import { canAccessAccounting } from '@/lib/accounting/permissions'
import { getPageSession } from '@/lib/page-session'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { robots: { index: false, follow: false } }

const NAV_ITEMS = [
  { href: '/dashboard', label: 'Prezentare', icon: 'overview' },
  { href: '/dashboard/oferte', label: 'Oferte', icon: 'inbox' },
  { href: '/dashboard/contabilitate', label: 'Contabilitate', icon: 'contabilitate' },
  { href: '/dashboard/proiecte', label: 'Proiecte', icon: 'proiecte' },
  { href: '/dashboard/licitatii', label: 'Licitații', icon: 'calendar' },
  { href: '/dashboard/bransamente', label: 'Branșamente', icon: 'bransamente' },
  { href: '/dashboard/formulare', label: 'Formulare', icon: 'formulare' },
  { href: '/dashboard/mesaje', label: 'Mesaje', icon: 'mesaje' },
  { href: '/dashboard/chat-intern', label: 'Chat intern', icon: 'chat-intern' },
  { href: '/dashboard/rapoarte', label: 'Rapoarte', icon: 'statistici' },
  { href: '/dashboard/pontaje', label: 'Pontaje', icon: 'calendar' },
  { href: '/dashboard/angajati', label: 'Angajați', icon: 'clienti' },
  { href: '/dashboard/salarizare', label: 'Salarizare', icon: 'salarizare' },
  { href: '/dashboard/concedii', label: 'Concedii', icon: 'programari' },
  { href: '/dashboard/configurare', label: 'Configurare', icon: 'setari' },
]

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await getPageSession()
  if (!session) redirect('/login')
  const businessId = (session as any)?.businessId
  const role = (session as any)?.role as string | undefined
  if (!businessId) redirect('/superadmin')
  const roleItems = canAccessAccounting(session) ? NAV_ITEMS : NAV_ITEMS.filter((item) => item.href !== '/dashboard/contabilitate')
  const navItems = role === 'STAFF' ? roleItems.filter((item) => !['/dashboard/pontaje', '/dashboard/angajati', '/dashboard/salarizare', '/dashboard/concedii', '/dashboard/configurare'].includes(item.href)) : roleItems
  return <ResponsiveShell logoHref="/dashboard" logoLabel="Elmont" navItems={navItems} sidebarStorageKey={session.user?.id ?? session.user?.email ?? 'default'} accentColor={'#197fb5'} accountContent={<SidebarUserBlock label={session.user?.email ?? 'Cont'} />} enableLiveBadges>
    {children}
  </ResponsiveShell>
}
