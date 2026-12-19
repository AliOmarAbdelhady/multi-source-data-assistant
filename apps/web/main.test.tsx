// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { Answer, Table } from './Answer'
import { Result, type Run } from "./Workflow"

test('renders simple Markdown while leaving HTML and script text inert', () => {
  const { container } = render(<Answer text={`## Returns
**Deadline**
- <img src=x onerror=alert()>
- <script>alert()</script>
| Item | Days |
| --- | ---: |
| Phone | **14** |`} />)
  const scope = within(container)
  expect(scope.getByRole('heading')).toHaveTextContent('Returns')
  expect(scope.getAllByRole('listitem')).toHaveLength(2)
  expect(scope.getByRole('cell', { name: '14' }).querySelector('strong')).toBeTruthy()
  expect(container.querySelector('img,script')).toBeNull()
})

test('keeps all result rows and preserves zero values', () => {
  const rows = Array.from({ length: 50 }, (_, i) => [i, null])
  const { container } = render(<Table columns={['Number', 'Value']} rows={rows} />)
  expect(within(container).getAllByRole('row')).toHaveLength(51)
  expect(within(container).getByRole('cell', { name: '0' })).toBeVisible()
})

test('sends, cancels and keeps the next gateway response independent', async () => {
  document.body.innerHTML = '<div id="root"></div>'
  Element.prototype.scrollIntoView = vi.fn()
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json({ status: 'ok', mode: 'demo' }))
    .mockResolvedValueOnce(new Response(new ReadableStream()))
    .mockResolvedValueOnce(new Response('data: {"type":"error","code":"busy","message":"Try later."}\n\n'))
  vi.stubGlobal('fetch', request)
  await import('./main')
  expect(await screen.findByRole('main')).toHaveTextContent('NovaCart')
  expect(await screen.findByText('Demo data')).toBeVisible()
  const input = screen.getByRole('textbox')
  fireEvent.change(input, { target: { value: 'Question one' } })
  fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
  expect(request).toHaveBeenCalledTimes(1)
  fireEvent.keyDown(input, { key: 'Enter' })
  await screen.findByRole('button', { name: 'Stop' })
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(request.mock.calls[1][1].signal.aborted).toBe(true)
  fireEvent.change(input, { target: { value: 'Question two' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(await screen.findByRole('status')).toHaveTextContent('Try later.')
  expect(screen.getByText('Stopped')).toBeVisible()
  expect(screen.getAllByRole('article')).toHaveLength(2)
  vi.unstubAllGlobals()
})

test('groups counts and decimal amounts while preserving identifiers and dates', () => {
  const { container } = render(<Table
    columns={['order_id', 'customerId', 'order_year', 'order_date', 'count', 'price']}
    rows={[[12345, 67890, 2025, '2025-10-11', 1500, '12000.50']]} />)
  expect(within(container).getAllByRole('cell').map(cell => cell.textContent))
    .toEqual(['12345', '67890', '2025', '2025-10-11', '1,500', '12,000.50'])
})

test('keeps draft text in place and reopens the completed workflow', () => {
  const answer = 'NovaCart received 1,500 orders.'
  const run: Run = {
    question: 'How many orders?',
    state: { intent: 'SQL', steps: [{ stage: 'judge', attempt: 1 }], attempts: [{ attempt: 1, answer }] },
  }
  const { container, rerender } = render(<Result run={run} open={vi.fn()} />)
  const scope = within(container)
  const draft = scope.getByText(answer)
  expect(scope.getByText('Draft · Not yet checked')).toBeVisible()
  run.state.final = { type: 'final', intent: 'SQL', verified: true, attempts: 1, answer }
  rerender(<Result run={run} open={vi.fn()} />)
  expect(scope.getByText('Verified')).toBeVisible()
  expect(scope.getByText(answer)).toBe(draft)
  const button = scope.getByRole('button', { name: 'Workflow' })
  expect(button).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(button)
  expect(button).toHaveAttribute('aria-expanded', 'true')
})
