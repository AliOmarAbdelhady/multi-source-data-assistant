// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"
import { screen } from '@testing-library/react'
import { expect, test } from 'vitest'

test('mounts the NovaCart shell', async () => {
  document.body.innerHTML = '<div id="root"></div>'
  await import('./main')
  expect(await screen.findByRole('main')).toHaveTextContent('NovaCart')
})
