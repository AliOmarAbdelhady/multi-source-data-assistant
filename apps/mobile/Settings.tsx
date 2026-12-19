import { useState, useContext, useEffect, useRef } from 'react'
import {
  View,
  BackHandler,
  TextInput,
  StyleSheet,
  ScrollView,
  Keyboard,
  useWindowDimensions,
} from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  cancelAnimation,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { tokens, Health } from '@novacart/shared'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { health } from './gateway'
import { Button, Glass, Icon, row, T, Theme } from './Material'

export function Settings({
  address,
  close,
  save,
}: {
  address: string
  close: () => void
  save: (url: string, mode?: Health['mode']) => void
}) {
  const { c, reduce, line } = useContext(Theme)
  const [input, set] = useState(address)
  const [note, status] = useState('')
  const [mode, tested] = useState<Health['mode']>()
  const url = input.trim().replace(/\/+$/, '')
  const valid = /^https?:\/\/([a-z0-9.-]+|\[[a-f0-9:]+\])(:[0-9]{1,5})?$/i.test(url)
  const seq = useRef(0)
  const { height } = useWindowDimensions()
  const inset = useSafeAreaInsets()
  const y = useSharedValue(reduce ? 0 : height)
  const start = useSharedValue(0)
  const size = useSharedValue(height)
  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }))
  const shade = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - y.value / size.value) }))
  function settle(dismiss: boolean, velocity = 0) {
    'worklet'
    const end = dismiss ? size.value : 0
    if (reduce) {
      y.value = end
      if (dismiss) scheduleOnRN(close)
      return
    }
    y.value = withSpring(end, { ...tokens.spring, velocity, overshootClamping: true }, (done) => {
      if (done && dismiss) scheduleOnRN(close)
    })
  }
  function hide() {
    Keyboard.dismiss()
    settle(true)
  }
  useEffect(() => {
    y.value = withSpring(0, tokens.spring)
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      hide()
      return true
    })
    return () => back.remove()
  }, [])
  const drag = Gesture.Pan()
    .onBegin(() => {
      cancelAnimation(y)
      start.value = y.value
    })
    .onUpdate((e) => {
      y.value = Math.max(0, start.value + e.translationY)
    })
    .onFinalize((e, ok) =>
      settle(ok && y.value + e.velocityY * 0.18 > size.value * 0.35, ok ? e.velocityY : 0),
    )
  async function check() {
    const id = ++seq.current
    status('Testing…')
    try {
      const result = await health(url)
      if (seq.current === id) {
        tested(result.mode)
        status(result.mode === 'demo' ? 'Connected · Demo data' : 'Connected')
      }
    } catch {
      if (seq.current === id) {
        tested(undefined)
        status('Gateway unreachable. Check the address and Wi-Fi.')
      }
    }
  }
  async function store() {
    try {
      await AsyncStorage.setItem('gateway', url)
      save(url, mode)
      hide()
    } catch {
      status('Could not save this address.')
    }
  }
  return (
    <View
      accessibilityViewIsModal
      style={[StyleSheet.absoluteFill, { justifyContent: 'flex-end', paddingTop: inset.top + 4 }]}
    >
      <Animated.View style={[StyleSheet.absoluteFill, shade]}>
        <Button
          label="Close settings"
          onPress={hide}
          style={{ flex: 1, backgroundColor: '#06152c66', borderRadius: 0 }}
        >
          <View />
        </Button>
      </Animated.View>
      <Animated.View
        onLayout={(e) => {
          size.value = e.nativeEvent.layout.height
        }}
        style={[{ maxHeight: '100%' }, slide]}
      >
        <Glass
          style={{
            borderBottomLeftRadius: 0,
            borderBottomRightRadius: 0,
            paddingHorizontal: 22,
            paddingBottom: inset.bottom + 14,
          }}
        >
          <GestureDetector gesture={drag}>
            <View collapsable={false} style={{ paddingTop: 10 }}>
              <View
                style={{
                  width: 38,
                  height: 5,
                  borderRadius: 3,
                  backgroundColor: line,
                  alignSelf: 'center',
                }}
              />
              <View style={{ ...row, justifyContent: 'space-between' }}>
                <T style={{ fontSize: 22, fontWeight: '700', flexShrink: 1 }}>Gateway</T>
                <Button label="Dismiss" onPress={hide}>
                  <Icon name="x" color={c.muted} />
                </Button>
              </View>
            </View>
          </GestureDetector>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14 }}>
            <T style={{ color: c.muted, fontSize: 15 }}>
              Find the IP in your computer’s Wi-Fi settings. Use http://IP:port on the same network.
            </T>
            <TextInput
              accessibilityLabel="Gateway address"
              placeholder="http://host:8000"
              placeholderTextColor={c.muted}
              keyboardType="url"
              autoCorrect={false}
              autoCapitalize="none"
              value={input}
              onChangeText={(s) => {
                seq.current++
                set(s)
                status('')
                tested(undefined)
              }}
              style={{
                fontSize: 17,
                borderRadius: 14,
                padding: 14,
                color: c.text,
                backgroundColor: c.background,
              }}
            />
            {note && <T live>{note}</T>}
            <View style={{ ...row, flexWrap: 'wrap', justifyContent: 'space-between' }}>
              <Button label="Test connection" disabled={!valid} onPress={check}>
                <T style={{ color: c.accent, fontWeight: '600' }}>Test connection</T>
              </Button>
              <Button
                label="Save"
                disabled={!valid}
                onPress={store}
                style={{ backgroundColor: c.accent, paddingHorizontal: 24 }}
              >
                <T style={{ color: c.surface, fontWeight: '700' }}>Save</T>
              </Button>
            </View>
          </ScrollView>
        </Glass>
      </Animated.View>
    </View>
  )
}
