import React from "react"
import { Button } from "antd"

export type SearchKeyboardLayout = "t9" | "qwerty26"

interface KeyboardPanelProps {
  layout: SearchKeyboardLayout
  isPortraitMode: boolean
  onKeyPress: (keyValue: string) => void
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
}) => {
  return (
    <div
      style={{
        position: "absolute",
        top: "calc(100% + 8px)",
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
      }}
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
                    style={{ height: "32px", fontSize: "12px", padding: 0 }}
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
                    style={{ height: "28px", fontSize: "11px", padding: 0 }}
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
