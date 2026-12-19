import { ReactNode } from 'react'
import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, { useAnimatedKeyboard, useAnimatedStyle, useSharedValue } from 'react-native-reanimated'

// Translucent navigation makes Reanimated report the full IME inset.
// Leave the existing safe-area padding inside both the composer and sheet.
export function keyboardLift(ime: number, safe: number, closedHeight: number, currentHeight: number) {
  'worklet'
  const alreadyResized = Math.max(0, closedHeight - currentHeight)
  return Math.max(0, ime - safe - alreadyResized)
}
export function KeyboardFrame({ children }: { children: ReactNode }) {
  const { bottom } = useSafeAreaInsets()
  const { height } = useAnimatedKeyboard({
    isStatusBarTranslucentAndroid: true,
    isNavigationBarTranslucentAndroid: true,
  })
  const closed = useSharedValue(0)
  const current = useSharedValue(0)
  const frame = useAnimatedStyle(() => ({
    bottom: keyboardLift(height.value, bottom, closed.value, current.value),
  }))
  return (
    <View
      style={{ flex: 1 }}
      onLayout={(e) => {
        const h = e.nativeEvent.layout.height
        current.value = h
        if (h > closed.value) closed.value = h
      }}
    >
      <Animated.View style={[{ position: 'absolute', left: 0, right: 0, top: 0 }, frame]}>
        {children}
      </Animated.View>
    </View>
  )
}
