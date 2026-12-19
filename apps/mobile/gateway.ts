import { fetch } from 'expo/fetch'
import { ask } from '@novacart/shared'

export function askMobile(question: string, baseUrl: string, signal?: AbortSignal) {
  return ask(question, { baseUrl, signal, fetch })
}
