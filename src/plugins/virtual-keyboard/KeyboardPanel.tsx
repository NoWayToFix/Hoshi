import React, { useLayoutEffect, useRef, useState } from "react"
import { Button } from "antd"

export type SearchKeyboardLayout = "t9" | "qwerty26"

interface KeyboardPanelProps {
  layout: SearchKeyboardLayout
  isPortraitMode: boolean
  onKeyPress: (keyValue: string) => void
  /** 页面滚动接管手势时收起面板（触屏一体机上滚动手势落在面板区域的场景）。 */
  onRequestHide?: () => void
}

const t9KeyRows: { digit: string; letters: string }[][] = [
  [
    { digit: "2", letters: "ABC" },
    { digit: "3", letters: "DEF" },
    { digit: "4", letters: "GHI" },
  ],
  [
    { digit: "5", letters: "JKL" },
    { digit: "6", letters: "MNO" },
    { digit: "7", letters: "PQRS" },
  ],
  [
    { digit: "8", letters: "TUV" },
    { digit: "9", letters: "WXYZ" },
    { digit: "⌫", letters: "" },
  ],
]

const qwertyKeyRows = [
  ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
  ["a", "s", "d", "f", "g", "h", "j", "k", "l"],
  ["z", "x", "c", "v", "b", "n", "m", "⌫"],
]

/**
 * 插槽 `home:search-keyboard` 的实现：触屏拼音软键盘面板。
 * core（Home）负责输入框与显隐状态，插件负责按键布局与输入回传。
 */
export const KeyboardPanel: React.FC<KeyboardPanelProps> = ({
  layout,
  isPortraitMode,
  onKeyPress,
  onRequestHide,
}) => {
  const panelRef = useRef<HTMLDivElement>(null)
  const [flipUp, setFlipUp] = useState(false)

  // 输入框位于视口下半时面板翻到上方，避免被视口底缘裁掉
  useLayoutEffect(() => {
    const anchor = panelRef.current?.parentElement
    if (!anchor) return
    const rect = anchor.getBoundingClientRect()
    const panelHeight = panelRef.current?.offsetHeight ?? 160
    const spaceBelow = window.innerHeight - rect.bottom
    setFlipUp(spaceBelow < panelHeight + 16)
  }, [layout, isPortraitMode])

  return (
    <div
      ref={panelRef}
      style={{
        position: "absolute",
        top: flipUp ? undefined : "calc(100% + 8px)",
        bottom: flipUp ? "calc(100% + 8px)" : undefined,
        left: isPortraitMode ? "0" : "50%",
        transform: isPortraitMode ? "none" : "translateX(-50%)",
        width: isPortraitMode
          ? `min(calc(100vw - 32px), ${layout === "qwerty26" ? "288px" : "220px"})`
          : layout === "qwerty26"
            ? "288px"
            : "220px",
        padding: "8px",
        borderRadius: "10px",
        border: "1px solid var(--ss-border-color)",
        backgroundColor: "var(--ss-card-bg)",
        boxShadow: "0 8px 24px rgba(0, 0, 0, 0.12)",
        zIndex: 20,
        // 面板吃底部安全区（一体机的桌面浏览器该值为 0）
        paddingBottom: "max(8px, var(--ss-safe-area-bottom, 0px))",
      }}
      // 触屏一体机上页面滚动的手势若落在面板区域，收起面板让位给滚动
      onTouchMove={onRequestHide}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
        {layout === "qwerty26"
          ? qwertyKeyRows.map((row, rowIndex) => (
              <div
                key={`qwerty-row-${rowIndex}`}
                style={{
                  display: "grid",
                  gridTemplateColumns: `repeat(${row.length}, 1fr)`,
                  gap: "7px",
                }}
              >
                {row.map((keyItem) => (
                  <Button
                    key={keyItem}
                    size="small"
                    onClick={() => onKeyPress(keyItem)}
                    style={{ height: "36px", fontSize: "12px", padding: 0 }}
                  >
                    {keyItem === "⌫" ? "⌫" : keyItem.toUpperCase()}
                  </Button>
                ))}
              </div>
            ))
          : t9KeyRows.map((row, rowIndex) => (
              <div
                key={`pinyin-row-${rowIndex}`}
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(3, 1fr)",
                  gap: "6px",
                }}
              >
                {row.map((keyItem) => (
                  <Button
                    key={keyItem.digit}
                    size="small"
                    onClick={() => onKeyPress(keyItem.digit)}
                    style={{ height: "36px", fontSize: "11px", padding: 0 }}
                  >
                    {keyItem.digit === "⌫" ? "⌫" : `${keyItem.digit} ${keyItem.letters}`}
                  </Button>
                ))}
              </div>
            ))}
      </div>
    </div>
  )
}
