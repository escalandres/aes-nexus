export interface BrowserPushSubscriptionPayload {
  endpoint: string
  keys: {
    p256dh: string
    auth: string
  }
  userAgent: string
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  )
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const buffer = new ArrayBuffer(rawData.length)
  const outputArray = new Uint8Array(buffer)
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i)
  }
  return outputArray
}

function keysEqual(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a) return false
  const viewA = new Uint8Array(a)
  if (viewA.byteLength !== b.byteLength) return false
  for (let i = 0; i < viewA.byteLength; i += 1) {
    if (viewA[i] !== b[i]) return false
  }
  return true
}

async function getReadyRegistration(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register('/sw.js', { scope: '/' })
  return navigator.serviceWorker.ready
}

export async function subscribeBrowserToWebPush(
  vapidPublicKey: string
): Promise<BrowserPushSubscriptionPayload> {
  if (!isWebPushSupported()) {
    throw new Error('Este navegador no soporta Service Worker o Push API.')
  }

  const registration = await getReadyRegistration()
  const applicationServerKey = urlBase64ToUint8Array(vapidPublicKey)
  let subscription = await registration.pushManager.getSubscription()

  if (subscription && !keysEqual(subscription.options?.applicationServerKey, applicationServerKey)) {
    try {
      await subscription.unsubscribe()
    } catch {
      // ignore stale unsubscribe error before re-subscribing
    }
    subscription = null
  }

  if (!subscription) {
    try {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      })
    } catch (err) {
      // Retry once if browser holds a stale subscription with another applicationServerKey
      const stale = await registration.pushManager.getSubscription()
      if (stale) {
        await stale.unsubscribe().catch(() => {})
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey,
        })
      } else {
        throw err
      }
    }
  }

  const serialized = subscription.toJSON()
  const p256dh = serialized.keys?.p256dh
  const auth = serialized.keys?.auth
  if (!serialized.endpoint || !p256dh || !auth) {
    throw new Error('No se pudieron obtener las llaves de cifrado de la suscripción Push.')
  }

  return {
    endpoint: serialized.endpoint,
    keys: {
      p256dh,
      auth,
    },
    userAgent: (navigator.userAgent || '').slice(0, 280),
  }
}

export async function showLocalServiceWorkerNotification(
  title: string,
  options: NotificationOptions
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false
  if (Notification.permission !== 'granted') return false

  if ('serviceWorker' in navigator) {
    try {
      const registration = await getReadyRegistration()
      await registration.showNotification(title, options)
      return true
    } catch {
      // fall through to window.Notification
    }
  }

  try {
    new Notification(title, options)
    return true
  } catch {
    return false
  }
}

export async function getBrowserPushSubscriptionEndpoint(): Promise<string | null> {
  if (!isWebPushSupported()) return null
  try {
    const registration = await navigator.serviceWorker.getRegistration('/')
    if (!registration) return null
    const sub = await registration.pushManager.getSubscription()
    return sub?.endpoint || null
  } catch {
    return null
  }
}

export async function unsubscribeBrowserWebPush(): Promise<string | null> {
  if (!isWebPushSupported()) return null
  try {
    const registration = await navigator.serviceWorker.getRegistration('/')
    if (!registration) return null
    const sub = await registration.pushManager.getSubscription()
    if (!sub) return null
    const endpoint = sub.endpoint
    await sub.unsubscribe()
    return endpoint
  } catch {
    return null
  }
}
