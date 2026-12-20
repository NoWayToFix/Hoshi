import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react"
import { themeConfig } from "../preload/types"
import { applyThemeToDocument, applyCustomCss } from "../theme/applyTheme"
import { resolveIndependentTheme } from "../theme/detect"

interface themeContextType {
  currentTheme: themeConfig | null
  setTheme: (id: string) => Promise<void>
  themes: themeConfig[]
  applyTheme: (theme: themeConfig) => void
  refreshThemes: () => Promise<themeConfig[]>
}

const ThemeContext = createContext<themeContextType | undefined>(undefined)

export { applyCustomCss }

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentTheme, setCurrentTheme] = useState<themeConfig | null>(null)
  const [themes, setThemes] = useState<themeConfig[]>([])
  const currentThemeRef = useRef<themeConfig | null>(null)
  const themesRef = useRef<themeConfig[]>([])

  const loadThemes = useCallback(async (): Promise<themeConfig[]> => {
    if (!(window as any).api) return themesRef.current
    const res = await (window as any).api.getThemes()
    if (res.success && res.data) {
      themesRef.current = res.data
      setThemes(res.data)
      return res.data as themeConfig[]
    }
    return themesRef.current
  }, [])

  /**
   * 缺品牌色 / 背景的主题在应用前自动生成独立配置并单独落库。
   * donor 以当前全局主题优先，同模式默认主题兜底；落库目标是该主题自己的 id。
   */
  const ensureIndependentTheme = useCallback(
    async (
      theme: themeConfig,
      list: themeConfig[],
      donorTheme: themeConfig | null
    ): Promise<themeConfig> => {
      const { theme: resolved, created } = resolveIndependentTheme(theme, list, donorTheme)
      if (!created) return theme
      const res = await (window as any).api.saveTheme(resolved)
      if (!res?.success) return theme
      await loadThemes()
      return resolved
    },
    [loadThemes]
  )

  const loadCurrentTheme = useCallback(async () => {
    if (!(window as any).api) return
    const res = await (window as any).api.getCurrentTheme()
    if (res.success && res.data) {
      const list = themesRef.current.length > 0 ? themesRef.current : await loadThemes()
      const theme = await ensureIndependentTheme(res.data, list, currentThemeRef.current)
      setCurrentTheme(theme)
      currentThemeRef.current = theme
      applyThemeToDocument(theme)
    }
  }, [ensureIndependentTheme, loadThemes])

  useEffect(() => {
    const api = (window as any).api
    if (!api) return
    ;(async () => {
      await loadThemes()
      await loadCurrentTheme()
    })()

    let disposed = false
    let unlisten: (() => void) | null = null

    api
      .onThemeChanged((theme: themeConfig) => {
        setCurrentTheme(theme)
        currentThemeRef.current = theme
        applyThemeToDocument(theme)
        loadThemes()
      })
      .then((fn: () => void) => {
        if (disposed) {
          fn()
          return
        }
        unlisten = fn
      })
      .catch(() => void 0)

    return () => {
      disposed = true
      if (unlisten) unlisten()
    }
  }, [loadCurrentTheme, loadThemes])

  const setTheme = useCallback(
    async (id: string) => {
      const api = (window as any).api
      if (!api) return
      let list = themesRef.current
      if (!list.some((theme) => theme.id === id)) {
        list = await loadThemes()
      }
      const target = list.find((theme) => theme.id === id)
      if (target) {
        await ensureIndependentTheme(target, list, currentThemeRef.current)
      }
      const res = await api.setTheme(id)
      if (res.success) {
        await loadCurrentTheme()
      }
    },
    [ensureIndependentTheme, loadCurrentTheme, loadThemes]
  )

  const applyTheme = useCallback((theme: themeConfig) => {
    applyThemeToDocument(theme)
  }, [])

  return (
    <ThemeContext.Provider
      value={{ currentTheme, setTheme, themes, applyTheme, refreshThemes: loadThemes }}
    >
      {children}
    </ThemeContext.Provider>
  )
}

export const useTheme = () => {
  const context = useContext(ThemeContext)
  if (!context) throw new Error("useTheme must be used within ThemeProvider")
  return context
}
