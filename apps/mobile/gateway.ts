import { fetch } from 'expo/fetch'
import { ask } from '@novacart/shared'

export function askMobile(question: string, baseUrl: string, signal?: AbortSignal) {
  return ask(question, { baseUrl, signal, fetch })
}

import type { Health } from '@novacart/shared'

export async function health(baseUrl: string): Promise<Health> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 6000)
  try {
    const response = await fetch(baseUrl + '/api/health', { signal: controller.signal })
    if (response.ok) {
      const data = await response.json()
      if (data.status === 'ok' && ['demo', 'live'].includes(data.mode)) return data
    }
    throw Error('Invalid gateway')
  } finally {
    clearTimeout(timer)
  }
}
