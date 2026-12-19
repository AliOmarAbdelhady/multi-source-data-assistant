import { keyboardLift } from './KeyboardFrame'
import { fireEvent, render, screen } from '@testing-library/react-native'
import { GatewayEvent, Stage, examples, Verdict } from '@novacart/shared'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { askMobile, health } from './gateway'
import App from './App'

jest.mock('./gateway', () => ({ health: jest.fn(), askMobile: jest.fn() }))
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}))
jest.mock('@shopify/react-native-skia', () => ({ Skia: { RuntimeEffect: { Make: () => null } } }))
jest.mock('@expo/vector-icons/Feather', () => 'Icon')
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(),
  NotificationFeedbackType: { Success: 1 },
}))
jest.mock('expo-blur', () => ({ BlurTargetView: 'View', BlurView: 'View' }))
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: 'View',
  useSafeAreaInsets: () => ({ top: 24, bottom: 10 }),
}))
jest.mock('react-native-gesture-handler', () => ({
  GestureHandlerRootView: 'View',
  GestureDetector: 'View',
  Gesture: {
    Pan: () => ({
      onBegin() {
        return this
      },
      onUpdate() {
        return this
      },
      onFinalize() {
        return this
      },
    }),
  },
}))
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'))
jest.mock('react-native-reanimated', () => ({
  View: 'View',
  FadeInDown: { duration: jest.fn() },
  FadeInUp: { duration: jest.fn() },
  FadeIn: { duration: jest.fn() },
  LinearTransition: { duration: jest.fn() },
  useAnimatedKeyboard: () => ({ height: { value: 0 } }),
  useDerivedValue: (fn: () => number) => ({ value: fn() }),
  useSharedValue: (value: number) => ({ value }),
  useAnimatedStyle: () => ({}),
  withSpring: (v: number) => v,
  withTiming: (v: number) => v,
}))

const press = (name: string) => fireEvent.press(screen.getByLabelText(name))
const has = (value: string | RegExp) => expect(screen.getByText(value)).toBeTruthy()
beforeEach(() => {
  jest.mocked(health).mockResolvedValue({ status: 'ok', mode: 'demo' })
  jest.mocked(AsyncStorage.getItem).mockResolvedValue('http://gateway')
})
test('setup and connection test', async () => {
  jest.mocked(AsyncStorage.getItem).mockResolvedValue(null)
  await render(<App />)
  has('Ask NovaCart')
  Object.values(examples).forEach(has)
  await press('Set up gateway')
  await fireEvent.changeText(screen.getByLabelText('Gateway address'), 'http://gateway')
  await press('Test connection')
  has('Connected · Demo data')
})

async function run(events: GatewayEvent[], question = 'rag', pending = false) {
  jest.mocked(askMobile).mockImplementation(async function* () {
    yield* events
    if (pending) await new Promise(() => {})
  })
  await render(<App />)
  has('Demo data')
  await fireEvent.changeText(screen.getByLabelText('Question'), question)
  await press('Send')
}
const stage = (stage: Stage, attempt = 1): GatewayEvent => ({ type: 'stage', stage, attempt })
test.each([
  ['classify', 'Classifying the question'],
  ['query_sql', 'Querying orders'],
  ['retrieve', 'Searching documents'],
  ['generate', 'Writing the answer'],
  ['judge', 'Checking the answer'],
] as const)('shows %s while streaming', async (s, label) => {
  await run([stage(s)], 'rag', true)
  has(label)
  await press('Stop')
  has('Cancelled')
})
test('wait and long question', async () => {
  const q = 'a'.repeat(500)
  await run([stage('classify'), { type: 'waiting', seconds: 3 }], q, true)
  has(/waiting 3 s/)
  await press('Toggle full question')
  has(q)
})
test.each(['busy', 'daily_limit', 'not_ready', 'provider'] as const)('shows %s error', async (code) => {
  await run([{ type: 'error', code, message: 'Message for ' + code }])
  has('Message for ' + code)
})
test('unreachable', async () => {
  jest.mocked(health).mockRejectedValue(Error())
  await render(<App />)
  has(/Gateway unreachable/)
})
test('out of scope', async () => {
  await run([
    { type: 'final', intent: 'OUT_OF_SCOPE', verified: null, attempts: 0, answer: 'Outside the store' },
  ])
  has('Out of scope')
  expect(screen.queryByText('Judge details')).toBeNull()
})
const rejected: Verdict = {
  decision: 'Rejected',
  score: 4,
  evidence_review: 'Incomplete',
  feedback: 'Missing count',
  retry_target: 'answer',
  evidence_sufficient: true,
  relevance: 9,
  correctness: 9,
  completeness: 4,
  evidence_support: 9,
  suggestions: ['Include count'],
}
const approved: Verdict = {
  ...rejected,
  score: 10,
  decision: 'Approved',
  feedback: '',
  retry_target: 'none',
}
const sql = {
  sql: 'SELECT * FROM orders',
  rows: Array.from({ length: 50 }, (_, i) => [i, ...Array(14).fill('product')]),
  columns: Array.from({ length: 15 }, (_, i) => 'Column ' + i),
  error: null,
  row_count: 1500,
}
test('corrected answer reuses wide SQL results', async () => {
  await run([
    stage('query_sql'),
    { type: 'evidence', attempt: 1, evidence: sql },
    { type: 'answer', attempt: 1, answer: 'Many' },
    stage('judge'),
    { type: 'verdict', attempt: 1, verdict: rejected },
    stage('generate', 2),
    { type: 'answer', attempt: 2, answer: '1500' },
    stage('judge', 2),
    { type: 'verdict', attempt: 2, verdict: approved },
    { type: 'final', intent: 'SQL', answer: '1500', verified: true, attempts: 2 },
  ])
  has('Verified')
  await press('Workflow details')
  has('Missing count')
  await press('Workflow details')
  await press('SQL and results')
  has('Column 14')
  has('49')
  has('Showing the first 50 of 1,500 rows')
  await press('Judge details')
  has('Attempt 2 · Approved · 10/10')
})
test('three attempts, best answer and source', async () => {
  const events: GatewayEvent[] = []
  for (let n = 1; n <= 3; n++)
    events.push(
      stage('retrieve', n),
      {
        type: 'evidence',
        attempt: n,
        evidence: [{ document: 'Policy ' + n, page: 1, score: 0.9, text: 'Original box' }],
      },
      { type: 'answer', attempt: n, answer: 'Answer ' + n },
      {
        type: 'verdict',
        attempt: n,
        verdict: { ...rejected, score: n === 2 ? 6 : 4, retry_target: 'retrieval' },
      },
    )
  await run([
    ...events,
    { type: 'final', intent: 'RAG', answer: 'Answer 2', attempts: 3, verified: false },
  ])
  has('Not fully verified')
  has('Answer 2')
  await press('Passages')
  has('Policy 2, page 1')
  await press('Judge details')
  has('Attempt 3 · Rejected · 4/10')
})
test('long Markdown and literal HTML', async () => {
  await run([
    {
      type: 'final',
      intent: 'RAG',
      attempts: 1,
      verified: true,
      answer:
        '## Returns\n- **Unopened**\n|Item|Days|\n|---|---|\n|Shoes|30|\n<script>\n' +
        'Details '.repeat(500),
    },
  ])
  has('Returns')
  has('Shoes')
  has('<script>')
})
test('SQL failure and query retry', async () => {
  await run([
    stage('query_sql'),
    { type: 'evidence', attempt: 1, evidence: { ...sql, error: 'Invalid column' } },
    { type: 'verdict', attempt: 1, verdict: { ...rejected, retry_target: 'sql' } },
    stage('query_sql', 2),
    { type: 'evidence', attempt: 2, evidence: sql },
    { type: 'final', intent: 'SQL', attempts: 2, answer: 'Corrected', verified: true },
  ])
  await press('Judge details')
  await press('Evidence for attempt 1')
  has('Invalid column')
})

test.each([
  [0, 24, 800, 800, 0],
  [320, 24, 800, 800, 296],
  [320, 24, 800, 504, 0],
  [320, 24, 800, 650, 146],
  [180, 0, 720, 720, 180],
  [10, 24, 800, 800, 0],
])('IME %i, safe %i, closed %i, current %i', (ime, safe, closed, current, lift) => {
  expect(keyboardLift(ime, safe, closed, current)).toBe(lift)
})

test('judging shows an unchecked draft and the evidence count', async () => {
  await run(
    [
      stage('classify'),
      { type: 'intent', intent: 'RAG' },
      stage('retrieve'),
      {
        type: 'evidence',
        attempt: 1,
        evidence: [{ document: '03_returns_refunds_support.pdf', page: 1, text: 'Returns', score: 1 }],
      },
      stage('generate'),
      { type: 'answer', attempt: 1, answer: 'Original packaging is required.' },
      stage('judge'),
    ],
    'rag',
    true,
  )
  has('Draft · Not checked yet')
  has('Original packaging is required.')
  has('1 passage found')
  has('RAG · Store documents')
  expect(screen.queryByText('Verified')).toBeNull()
  await press('Stop')
  has(/Stopped · 1 attempt/)
  expect(screen.queryByText('Draft · Not checked yet')).toBeNull()
})
test('return trip displays the previous verdict, target and rejected draft', async () => {
  await run(
    [
      stage('query_sql'),
      { type: 'intent', intent: 'SQL' },
      { type: 'evidence', attempt: 1, evidence: sql },
      { type: 'answer', attempt: 1, answer: 'Many' },
      stage('judge'),
      { type: 'verdict', attempt: 1, verdict: rejected },
      stage('generate', 2),
    ],
    'retry',
    true,
  )
  has('Attempt 1 · Rejected · 4/10')
  has('Judge requested a new answer')
  has('Rejected draft')
  has('Missing count')
  has(sql.sql)
})
test('summary opens again and shows the real title and source filename', async () => {
  await run([
    stage('classify'),
    { type: 'intent', intent: 'RAG' },
    stage('retrieve'),
    {
      type: 'evidence',
      attempt: 1,
      evidence: [
        {
          document: '03_returns_refunds_support.pdf',
          page: 1,
          text: '- Sent back at your\nexpense.\n- Keep receipts.',
          score: 1,
        },
      ],
    },
    stage('generate'),
    { type: 'answer', attempt: 1, answer: 'Keep receipts.' },
    stage('judge'),
    { type: 'verdict', attempt: 1, verdict: approved },
    { type: 'final', attempts: 1, intent: 'RAG', answer: 'Keep receipts.', verified: true },
  ])
  has('Approved · 1 attempt')
  expect(screen.queryByText('Checking the answer')).toBeNull()
  await press('Workflow details')
  has('Judge · Approved · 10/10')
  await press('Passages')
  has('Returns, refunds and support, page 1')
  has('03_returns_refunds_support.pdf')
  has('- Sent back at your expense.')
  await press('Judge details')
  expect(screen.getByLabelText('Correctness 9 out of 10')).toBeTruthy()
})
