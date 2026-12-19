import React, { createContext, useContext, useState, useRef, useEffect, ReactNode } from 'react'
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useColorScheme,
  useWindowDimensions,
  TextStyle,
  ViewStyle,
} from 'react-native'
import { sky, lens, fluid } from './optics'
import { BlurView } from 'expo-blur'
import { Canvas, Fill, Shader, Skia } from '@shopify/react-native-skia'
import { tokens } from '@novacart/shared'
import Feather from '@expo/vector-icons/Feather'

export function useMaterial() {
  const dark = useColorScheme() === 'dark'
  const target = useRef<React.ComponentRef<typeof View>>(null)
  const [contrast, setContrast] = useState(true)
  const [reduce, setReduce] = useState(true)
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduce)
    const m = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce)
    if (Platform.OS !== 'android') return () => m.remove()
    AccessibilityInfo.isHighTextContrastEnabled().then(setContrast)
    const h = AccessibilityInfo.addEventListener('highTextContrastChanged', setContrast)
    return () => {
      m.remove()
      h.remove()
    }
  }, [])
  const c = dark ? tokens.dark : tokens.light
  return {
    c,
    dark,
    target,
    reduce,
    solid: contrast || reduce || Number(Platform.Version) < 31,
    line: c.muted + '38',
  }
}
export const Theme = createContext<ReturnType<typeof useMaterial>>(null!)
export function T({
  children,
  style,
  live = false,
  selectable = false,
}: {
  children: ReactNode
  style?: TextStyle
  live?: boolean
  selectable?: boolean
}) {
  const { c } = useContext(Theme)
  return (
    <Text
      selectable={selectable}
      accessibilityLiveRegion={live ? 'polite' : undefined}
      style={[{ fontSize: tokens.type.body, color: c.text }, style]}
    >
      {children}
    </Text>
  )
}
export const row: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: 12 }
export type Glyph = React.ComponentProps<typeof Feather>['name']
export function Icon({ name, color, size = 20 }: { name: Glyph; color?: string; size?: number }) {
  const { c } = useContext(Theme)
  return <Feather accessible={false} name={name} size={size} color={color ?? c.accent} />
}
export function Button({
  label,
  onPress,
  children,
  style,
  disabled = false,
  expanded,
}: {
  label: string
  onPress: () => void
  children: ReactNode
  style?: ViewStyle
  disabled?: boolean
  expanded?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, expanded }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        {
          minHeight: 46,
          minWidth: 46,
          justifyContent: 'center',
          alignItems: 'center',
          borderRadius: 24,
        },
        style,
        { opacity: disabled ? 0.48 : pressed ? 0.65 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] },
      ]}
    >
      {children}
    </Pressable>
  )
}

const glassEffect = Skia.RuntimeEffect.Make(lens)
const skyEffect = Skia.RuntimeEffect.Make(sky)
export const dropEffect = Skia.RuntimeEffect.Make(fluid)

export function Ambient() {
  const { dark, solid, c } = useContext(Theme)
  const { width, height } = useWindowDimensions()
  if (!skyEffect || solid)
    return <View style={[StyleSheet.absoluteFill, { backgroundColor: c.background }]} />
  return (
    <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Fill>
        <Shader source={skyEffect} uniforms={{ screen: [width, height], dark: dark ? 1 : 0 }} />
      </Fill>
    </Canvas>
  )
}
export function Glass({
  children,
  style,
  radius = 32,
  x = 0,
  top,
  bottom = 0,
}: {
  children: ReactNode
  style?: ViewStyle
  radius?: number
  x?: number
  top?: number
  bottom?: number
}) {
  const { solid, dark, target, c } = useContext(Theme)
  const [size, set] = useState([0, 0])
  const clear = !solid
  const { width, height } = useWindowDimensions()
  return (
    <View
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout
        set([width, height])
      }}
      style={[
        {
          borderRadius: radius,
          overflow: 'hidden',
          backgroundColor: clear ? 'transparent' : c.surface,
          boxShadow: '0 7px 24px #041e4833',
        },
        style,
      ]}
    >
      {clear && (
        <>
          <BlurView
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
            tint={dark ? 'dark' : 'light'}
            intensity={70}
            blurMethod="dimezisBlurViewSdk31Plus"
            blurTarget={target}
          />
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { backgroundColor: c.surface + '40' }]}
          />
          {glassEffect && size[0] > 0 && (
            <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
              <Fill>
                <Shader
                  source={glassEffect}
                  uniforms={{
                    screen: [width, height],
                    origin: [x, top ?? height - bottom - size[1]],
                    size,
                    radius: Math.min(radius, size[1] / 2),
                    dark: dark ? 1 : 0,
                  }}
                />
              </Fill>
            </Canvas>
          )}
        </>
      )}
      {children}
    </View>
  )
}
