import { KeyboardFrame } from './KeyboardFrame'
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated'
import icon from './icon.png'
import React, { useState, useRef, useContext, useEffect } from 'react'
import { View, ScrollView, TextInput, Keyboard, StatusBar, Image } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { BlurTargetView } from 'expo-blur'
import * as Haptics from 'expo-haptics'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { examples, Health, initialState, reduceEvent, tokens } from '@novacart/shared'
import { askMobile, health } from './gateway'
import { Button, T, Icon, Theme, row, Glass, Ambient, useMaterial } from './Material'
import { Workflow } from './Workflow'
import { Result } from './Result'
import { Settings } from './Settings'

export default function App() {
  const material = useMaterial()
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <Theme.Provider value={material}>
          <KeyboardFrame>
            <Home />
          </KeyboardFrame>
        </Theme.Provider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
function Home() {
  const { c, target, dark, line, reduce } = useContext(Theme)
  const insets = useSafeAreaInsets()
  const [address, setAddress] = useState('')
  const [mode, setMode] = useState<Health['mode']>()
  const [settings, show] = useState(false)
  const [state, update] = useState(initialState)
  const [question, ask] = useState('')
  const [draft, edit] = useState('')
  const [problem, report] = useState('')
  const [runId, nextRun] = useState(0)
  const [running, busy] = useState(false)
  const [bar, measure] = useState(72)
  const [top, setTop] = useState(54)
  const [expanded, expand] = useState(false)
  const controller = useRef<AbortController | null>(null)
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const revision = useRef(0)
  function connect(url: string, known?: Health['mode']) {
    const id = ++revision.current
    setAddress(url)
    setMode(known)
    if (!known)
      health(url)
        .then((h) => {
          if (id === revision.current) setMode(h.mode)
        })
        .catch(() => {
          if (id === revision.current) report('Gateway unreachable. Check the address and Wi-Fi.')
        })
  }
  useEffect(() => {
    AsyncStorage.getItem('gateway')
      .then((url) => {
        if (url && !revision.current) connect(url)
      })
      .catch(() => report('Could not read the saved address.'))
    return () => {
      controller.current?.abort()
    }
  }, [])
  function open() {
    Keyboard.dismiss()
    show(true)
  }
  function stop() {
    controller.current?.abort()
    controller.current = null
    busy(false)
    report('Cancelled')
    edit(question)
  }
  async function send(value: string) {
    const q = value.trim()
    if (!address) {
      edit(q)
      open()
      return
    }
    if (!q || controller.current || q.length > 500) return
    Keyboard.dismiss()
    scroll.current?.scrollTo({ y: 0, animated: false })
    const abort = new AbortController()
    controller.current = abort
    nextRun((n) => n + 1)
    ask(q)
    edit('')
    update(initialState)
    report('')
    busy(true)
    expand(false)
    try {
      const id = ++revision.current
      const h = await health(address)
      if (abort.signal.aborted) return
      if (id === revision.current) setMode(h.mode)
      for await (const event of askMobile(q, address, abort.signal)) {
        if (abort.signal.aborted) return
        update((prev) => reduceEvent(prev, event))
        if (!reduce && event.type === 'final' && event.verified)
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      }
    } catch {
      if (!abort.signal.aborted) {
        report('Gateway unreachable. Check the address and Wi-Fi.')
        edit(q)
      }
    } finally {
      if (controller.current === abort) {
        controller.current = null
        busy(false)
      }
    }
  }
  const bottom = Math.max(insets.bottom, 10)
  const issue = problem || state.error?.message
  const short = question.length > 110 && !expanded
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
      <View style={{ flex: 1 }} importantForAccessibility={settings ? 'no-hide-descendants' : 'auto'}>
        <BlurTargetView ref={target} style={{ flex: 1 }}>
          <Ambient />
          <ScrollView
            ref={scroll}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingTop: insets.top + top + 32,
              paddingBottom: bottom + bar + 32,
              paddingHorizontal: 21,
              gap: 24,
              width: '100%',
              maxWidth: 680,
              alignSelf: 'center',
            }}
          >
            {!question ? (
              <View style={{ gap: 20, paddingTop: 30 }}>
                <Image source={icon} style={{ height: 56, width: 56, borderRadius: 17 }} />
                <View style={{ gap: 8 }}>
                  <T style={{ fontSize: tokens.type.title, fontWeight: '700', letterSpacing: -1 }}>
                    Ask NovaCart
                  </T>
                  <T style={{ color: c.muted, lineHeight: 25 }}>
                    Find answers in store policies and order data.
                  </T>
                </View>
                {!question && !!problem && (
                  <T live style={{ color: c.error }}>
                    {problem}
                  </T>
                )}
                {!address && (
                  <Button
                    label="Set up gateway"
                    style={{
                      ...row,
                      backgroundColor: c.accent,
                      alignSelf: 'flex-start',
                      paddingHorizontal: 18,
                    }}
                    onPress={open}
                  >
                    <Icon name="link" color={c.surface} size={17} />
                    <T style={{ color: c.surface, fontWeight: '600', flexShrink: 1 }}>Set up gateway</T>
                  </Button>
                )}
                <View style={{ marginTop: 10 }}>
                  <T style={{ fontSize: 14, color: c.muted, fontWeight: '600', marginBottom: 6 }}>
                    Try asking
                  </T>
                  {Object.values(examples).map((q, i) => (
                    <Button
                      key={q}
                      label={q}
                      onPress={() => send(q)}
                      style={{
                        ...row,
                        borderRadius: 0,
                        borderBottomWidth: 1,
                        borderColor: line,
                        paddingVertical: 17,
                      }}
                    >
                      <Icon name={(['file-text', 'bar-chart-2', 'trending-up'] as const)[i]} />
                      <T style={{ flex: 1, lineHeight: 23 }}>{q}</T>
                      <Icon name="arrow-up-right" size={17} color={c.muted} />
                    </Button>
                  ))}
                </View>
              </View>
            ) : (
              <React.Fragment key={runId}>
                <Animated.View entering={reduce ? FadeIn.duration(90) : FadeInDown.duration(270)}>
                  <T selectable style={{ fontWeight: '600', fontSize: 21, letterSpacing: -0.35 }}>
                    {short ? question.slice(0, 110) + '…' : question}
                  </T>
                  {question.length > 110 && (
                    <Button
                      label="Toggle full question"
                      onPress={() => expand(!expanded)}
                      style={{ alignSelf: 'flex-start' }}
                    >
                      <T style={{ color: c.accent }}>{expanded ? 'Show less' : 'Show more'}</T>
                    </Button>
                  )}
                </Animated.View>
                {(running || state.steps.length > 0) && state.intent !== 'OUT_OF_SCOPE' && (
                  <Workflow state={state} running={running} />
                )}
                <Result state={state} running={running} />
              </React.Fragment>
            )}
            {!!question && !!issue && (
              <View>
                <T live style={{ color: problem === 'Cancelled' ? c.muted : c.error }}>
                  {issue}
                </T>
                {question && (
                  <Button
                    label="Try again"
                    onPress={() => send(question)}
                    style={{ alignSelf: 'flex-start' }}
                  >
                    <T style={{ color: c.accent }}>Try again</T>
                  </Button>
                )}
              </View>
            )}
          </ScrollView>
        </BlurTargetView>
        <View
          onLayout={(e) => setTop(e.nativeEvent.layout.height)}
          style={{ position: 'absolute', top: insets.top + 6, left: 16, right: 16 }}
        >
          <Glass
            top={insets.top + 6}
            x={16}
            style={{
              ...row,
              justifyContent: 'space-between',
              paddingLeft: 19,
              paddingRight: 4,
              minHeight: 54,
            }}
          >
            <T style={{ fontWeight: '700', fontSize: 18, flexShrink: 1 }}>NovaCart</T>
            {mode === 'demo' && (
              <T style={{ fontWeight: '600', fontSize: 13, color: c.accent, flexShrink: 1 }}>
                Demo data
              </T>
            )}
            <Button label="Gateway settings" disabled={running} onPress={open}>
              <Icon name="sliders" color={c.text} />
            </Button>
          </Glass>
        </View>
        <View
          onLayout={(e) => measure(e.nativeEvent.layout.height)}
          style={{ position: 'absolute', bottom, left: 13, right: 13 }}
        >
          <Glass bottom={bottom} x={13} style={{ ...row, padding: 7, paddingLeft: 19 }}>
            <TextInput
              accessibilityLabel="Question"
              editable={!running}
              value={draft}
              onChangeText={edit}
              maxLength={500}
              multiline
              submitBehavior="submit"
              onSubmitEditing={() => send(draft)}
              returnKeyType="send"
              placeholder={running ? 'Working…' : 'Ask a question'}
              placeholderTextColor={c.muted}
              style={{
                flex: 1,
                maxHeight: 126,
                minHeight: 46,
                textAlignVertical: 'center',
                paddingVertical: 0,
                fontSize: 17,
                color: c.text,
              }}
            />
            <Button
              label={running ? 'Stop' : 'Send'}
              onPress={
                running
                  ? stop
                  : () => {
                      void send(draft)
                    }
              }
              disabled={!running && !draft.trim()}
              style={{ backgroundColor: c.accent }}
            >
              <Icon name={running ? 'square' : 'arrow-up'} color={c.surface} size={23} />
            </Button>
          </Glass>
        </View>
      </View>
      {settings && (
        <Settings
          address={address}
          close={() => show(false)}
          save={(url, known) => {
            if (url !== address) {
              ask('')
              update(initialState)
            }
            report('')
            connect(url, known)
          }}
        />
      )}
    </View>
  )
}
