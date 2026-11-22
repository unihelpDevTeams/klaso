import React, { createContext, useContext, useEffect, useState } from 'react'
import { useColorScheme } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'

const THEME_KEY = '@klaso_theme_preference'

export const lightColors = {
  isDark: false,
  background: '#F8FAFF',
  surface: '#FFFFFF',
  card: '#FFFFFF',
  headerBg: '#FFFFFF',
  border: '#E2E8F0',
  borderSubtle: '#F1F5F9',
  text: '#172554',
  textSecondary: '#475569',
  textMuted: '#64748B',
  primary: '#1D4ED8',
  primaryDark: '#172554',
  primaryLight: '#EFF6FF',
  primaryMint: '#EFF6FF',
  accent: '#2563EB',
  warning: '#F59E0B',
  warningLight: '#FEF3C7',
  danger: '#DC2626',
  dangerLight: '#FEE2E2',
  inputBg: '#F5F7FF',
  inputBorder: '#D7E0F5',
  tabBarBg: '#FFFFFF',
  tabBarBorder: '#E2E8F0',
  statCardBg: '#F5F7FF',
}

export const darkColors = {
  isDark: true,
  background: '#0B1020',
  surface: '#111827',
  card: '#172033',
  headerBg: '#0F172A',
  border: '#253353',
  borderSubtle: '#17213A',
  text: '#F8FAFC',
  textSecondary: '#BAC7DC',
  textMuted: '#94A3B8',
  primary: '#3B82F6',
  primaryDark: '#1D4ED8',
  primaryLight: '#172554',
  primaryMint: '#14204A',
  accent: '#60A5FA',
  warning: '#FBBF24',
  warningLight: '#2E2208',
  danger: '#EF4444',
  dangerLight: '#301313',
  inputBg: '#17213A',
  inputBorder: '#293A61',
  tabBarBg: '#0F172A',
  tabBarBorder: '#1E2A4A',
  statCardBg: '#17213A',
}

const ThemeContext = createContext({
  colors: lightColors,
  isDark: false,
  themePreference: 'system',
  setThemePreference: () => {},
  toggleTheme: () => {},
})

export function ThemeProvider({ children }) {
  const systemScheme = useColorScheme()
  const [themePreference, setThemePreferenceState] = useState('system') // 'light' | 'dark' | 'system'

  useEffect(() => {
    async function loadTheme() {
      try {
        const saved = await AsyncStorage.getItem(THEME_KEY)
        if (saved) {
          setThemePreferenceState(saved)
        }
      } catch {
        // Fallback to system
      }
    }
    loadTheme()
  }, [])

  const setThemePreference = async (pref) => {
    setThemePreferenceState(pref)
    try {
      await AsyncStorage.setItem(THEME_KEY, pref)
    } catch {
      // Ignore
    }
  }

  const isDark =
    themePreference === 'system'
      ? systemScheme === 'dark'
      : themePreference === 'dark'

  const colors = isDark ? darkColors : lightColors

  const toggleTheme = () => {
    const next = isDark ? 'light' : 'dark'
    setThemePreference(next)
  }

  return (
    <ThemeContext.Provider
      value={{
        colors,
        isDark,
        themePreference,
        setThemePreference,
        toggleTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme() {
  const context = useContext(ThemeContext)
  if (!context) {
    return {
      colors: lightColors,
      isDark: false,
      themePreference: 'system',
      setThemePreference: () => {},
      toggleTheme: () => {},
    }
  }
  return context
}
