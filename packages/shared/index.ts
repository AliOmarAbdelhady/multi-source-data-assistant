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
