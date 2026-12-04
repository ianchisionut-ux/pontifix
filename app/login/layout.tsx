import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import type { Metadata } from 'next'
import { auth } from '@/lib/auth'

export async function generateMetadata(): Promise<Metadata> {
  const host = (await headers()).get('host')?.split(':')[0]
  return host === 'sms.elmont.ro' ? {
    title: 'Autentificare · SMS Elmont', applicationName: 'Gateway SMS Elmont',
    robots: { index: false, follow: false },
    manifest: '/sms/manifest.webmanifest',
    icons: { icon: '/sms-icon-192.png', apple: '/sms-icon-192.png' },
  } : { robots: { index: false, follow: false } }
}

export default async function LoginLayout({ children }: { children: React.ReactNode }) {
  const host = (await headers()).get('host')?.split(':')[0]
  const session = await auth()
  if (session) {
    redirect(host === 'sms.elmont.ro' ? '/sms' : '/dashboard')
  }
  return children
}
