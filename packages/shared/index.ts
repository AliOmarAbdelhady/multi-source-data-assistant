export * from './types'
export * from './client'
export * from './state'

export const tokens = {
  light: { background: '#F4F6FA', surface: '#FFFFFF', text: '#151921', muted: '#535E71', accent: '#1454C5', error: '#AD2633' },
  dark: { background: '#101318', surface: '#1C212A', text: '#F6F8FE', muted: '#B6C1D4', accent: '#90BDFF', error: '#FF9DA6' },
  type: { caption: 13, body: 17, heading: 22, title: 34 },
  spacing: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 },
  radii: { sm: 8, md: 16, lg: 24, pill: 999 },
  spring: { stiffness: 380, damping: 39, mass: 1 },
} as const

export const examples = {
  RAG: 'How many days after delivery can I return an unused item in its original packaging?',
  SQL: 'How many orders did NovaCart receive in 2025?',
  OUT_OF_SCOPE: 'What is NovaCart’s stock price?',
} as const

export const demoQuestions = ['rag', 'sql', 'out', 'retry', 'search retry', 'sql retry', 'sql error', 'table', 'long', 'unverified', 'wait', 'error', 'error provider', 'error not ready', 'error busy'] as const

const documentTitles = new Map([
  ['01_product_information.pdf', 'Product information'],
  ['02_shipping_and_delivery.pdf', 'Shipping and delivery'],
  ['03_returns_refunds_support.pdf', 'Returns, refunds and support'],
])

export function documentTitle(document: string): string {
  return documentTitles.get(document) ?? document
}

// The PDFs contain short, unpunctuated headings and table rows. Long lines
// usually wrap at the page margin, even in the middle of a numbered step.
export function passageParagraphs(text: string): string[] {
  const paragraphs: string[] = []
  let previous = ''
  const item = /^(?:[-*•▪–]|\d+[.)])\s+/
  const heading = (s: string) => /^[A-Z]/.test(s) && s.length <= 70 && !/[.,;:?!]$/.test(s)
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    const boundary = !previous || item.test(line) || (heading(previous) && !/^[a-z]/.test(line)) ||
      (heading(line) && !previous.endsWith(',')) || (/[.!?:]$/.test(previous) && /^[A-Z]/.test(line))
    if (line && boundary) paragraphs.push(line)
    else if (line) paragraphs[paragraphs.length - 1] += ' ' + line
    previous = line
  }
  return paragraphs
}
