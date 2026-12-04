'use client'

import { useEffect } from 'react'

export function PwaRegistration() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    async function register() {
      const registrations = await navigator.serviceWorker.getRegistrations()
      await Promise.all(registrations.filter((registration) => {
        const worker = registration.active || registration.waiting || registration.installing
        return worker && ['/chat-sw.js', '/internal-chat-sw.js'].includes(new URL(worker.scriptURL).pathname)
      }).map((registration) => registration.unregister()))
      if (window.location.hostname !== 'sms.elmont.ro') {
        await navigator.serviceWorker.register('/app-sw.js', { scope: '/' })
      }
    }
    void register().catch(() => undefined)
  }, [])
  return null
}
