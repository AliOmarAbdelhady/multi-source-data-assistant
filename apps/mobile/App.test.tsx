import { render, screen } from '@testing-library/react-native'
import App from './App'

test('renders the NovaCart shell', async () => {
  await render(<App />)
  expect(screen.getByText('NovaCart')).toBeTruthy()
})
