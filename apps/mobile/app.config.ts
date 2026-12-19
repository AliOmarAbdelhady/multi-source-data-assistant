/// <reference types="node" />
import type { ConfigContext, ExpoConfig } from 'expo/config'
import { withDangerousMod, withAndroidStyles } from 'expo/config-plugins'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Use the same centered mark for the launch window and Android's system splash.
export default ({ config }: ConfigContext): ExpoConfig =>
  withDangerousMod(
    withAndroidStyles(config as ExpoConfig, (mod) => {
      for (const theme of mod.modResults.resources.style ?? [])
        if (theme.$.name === 'Theme.App.SplashScreen')
          for (const item of theme.item ?? [])
            if (item.$.name === 'android:windowBackground') item._ = '@drawable/start_window'
      return mod
    }),
    [
      'android',
      async (mod) => {
        const file = join(
          mod.modRequest.platformProjectRoot,
          'app/src/main/res/drawable/start_window.xml',
        )
        writeFileSync(
          file,
          `<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
  <item android:drawable="@color/splashscreen_background"/>
  <item android:width="96dp" android:height="96dp" android:gravity="center" android:drawable="@mipmap/ic_launcher"/>
</layer-list>`,
        )
        return mod
      },
    ],
  )
