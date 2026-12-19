import { createRoot } from 'react-dom/client'
import { tokens } from '@novacart/shared'

createRoot(document.getElementById('root')!).render(
  <main style={{ color: tokens.light.text, fontFamily: 'system-ui' }}>NovaCart</main>,
)
