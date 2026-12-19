import { Text, View } from 'react-native'
import { tokens } from '@novacart/shared'

export default function App() {
  return (
    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
      <Text style={{ color: tokens.light.text }}>NovaCart</Text>
    </View>
  )
}
