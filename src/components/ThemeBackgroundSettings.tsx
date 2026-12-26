import React, { useEffect, useMemo, useRef, useState } from "react"
import {
  Alert,
  Button,
  Col,
  Row,
  Segmented,
  Select,
  Slider,
  Space,
  Typography,
  message,
} from "antd"
import {
  DeleteOutlined,
  PictureOutlined,
  UploadOutlined,
  CheckCircleFilled,
  ExclamationCircleFilled,
} from "@ant-design/icons"
import { useTranslation } from "react-i18next"
import {
  BACKGROUND_SIZE_OPTIONS,
  BACKGROUND_POSITION_OPTIONS,
  MAX_BACKGROUND_DATA_URL_LENGTH,
  MAX_BACKGROUND_FILE_SIZE,
  buildBackgroundPatch,
  buildClearBackgroundPatch,
  fileToBackgroundDataUrl,
  parseBackground,
  type BackgroundPosition,
  type BackgroundSize,
  type ThemeBackground,
} from "../theme/background"
import {
  sampleBackgroundRegions,
  checkTextContrast,
  buildTextContrastPatch,
  filterChangedVars,
  getEffectiveTextColor,
  getEffectiveVar,
  type BackgroundSample,
  type ContrastCheckResult,
} from "../theme/contrast"

export interface BackgroundPatch {
  [key: string]: string | undefined
}

interface props {
  /** 当前主题的 `config.custom`。 */
  custom?: Record<string, string>
  /** 当前主题的 `config.customCss`，用于判断文字色是否由 CSS 指定。 */
  customCss?: string
  mode: "light" | "dark"
  /** 把补丁合并进 `config.custom`；值为 undefined 表示删除该变量。 */
  onPatch: (patch: BackgroundPatch) => void
  compact?: boolean
}

/** 检查 customCss 文本里有没有声明文字色变量。 */
const cssDefinesTextColors = (css?: string): boolean => {
  if (!css) return false
  return /--ss-text-main\s*:|--ss-text-secondary\s*:|--ss-sidebar-text\s*:/.test(css)
}

/**
 * 自定义背景（壁纸）设置面板。
 *
 * 背景以 `--ss-bg-*` CSS 变量的形式存放在主题的 `config.custom` 中，
 * 因此可视化编辑与「CSS 注入主题」是同一套数据，不会出现两套真源。
 *
 * 模糊（blur）不实时应用到文档——大图 blur 很卡。改用本地预览窗，
 * 用户调完点「应用」才写进主题。dim 和 opacity 只是 CSS 变量，实时没问题。
 */
export const ThemeBackgroundSettings: React.FC<props> = ({
  custom,
  customCss,
  mode,
  onPatch,
  compact,
}) => {
  const { t } = useTranslation()
  const [messageApi, holder] = message.useMessage()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [uploading, setUploading] = useState(false)

  const background = useMemo(() => parseBackground(custom, mode), [custom, mode])
  const hasImage = Boolean(background.image)

  // ── 模糊 / 暗化本地预览 ────────────────────────────────────
  // blur 与 dim 都只动本地 state，用户点「应用」才写进主题
  const [previewBlur, setPreviewBlur] = useState(background.blur)
  const [previewDim, setPreviewDim] = useState(background.dim)
  const blurDirty = previewBlur !== background.blur
  const dimDirty = previewDim !== background.dim
  const previewDirty = blurDirty || dimDirty

  // 图片换了或主题外部变了，同步本地预览
  useEffect(() => {
    setPreviewBlur(background.blur)
    setPreviewDim(background.dim)
  }, [background.blur, background.dim, background.image])

  const commitPreview = () => {
    patchBackground({ blur: previewBlur, dim: previewDim })
  }

  // ── 文字对比度检测 ──────────────────────────────────────
  const [contrastResult, setContrastResult] = useState<ContrastCheckResult | null>(null)
  const [contrastChecking, setContrastChecking] = useState(false)
  // 图片只解码一次，采样结果按图片地址缓存（切图时重新采样）
  const samplesCacheRef = useRef<{ image: string; samples: BackgroundSample[] } | null>(null)
  // 自动改色前记下原值，移除壁纸时还原
  const autoTextPrevRef = useRef<Record<string, string>>({})
  // 已经自动写入过的文字色，避免文档变量尚未刷新时重复写入
  const autoTextAppliedRef = useRef<Record<string, string>>({})
  // CSS 里显式写了文字色 → 不自动覆盖，只提示
  const cssHasTextColors = useMemo(() => cssDefinesTextColors(customCss), [customCss])

  useEffect(() => {
    if (!hasImage || !background.image) {
      setContrastResult(null)
      return
    }
    let cancelled = false

    const evaluate = (samples: BackgroundSample[]) => {
      const textColor = getEffectiveTextColor()
      const result = checkTextContrast(textColor, samples, background.opacity, background.dim)
      if (cancelled) return
      setContrastResult(result)

      // 背景过暗 → 文字换亮色；背景过亮 → 文字换黑色。
      // CSS 里写死了文字色就不动，交给用户点「自动调整文字色」。
      if (!cssHasTextColors && result.suggestion !== "none") {
        const patch = buildTextContrastPatch(result)
        const changed = patch ? filterChangedVars(patch) : {}
        // 文档上的变量还没刷新时不要重复写同一份值
        const already = Object.entries(changed).every(
          ([key, value]) =>
            autoTextAppliedRef.current[key] === value || getEffectiveVar(key) === value
        )
        if (!already && Object.keys(changed).length > 0) {
          const map = custom || {}
          Object.keys(changed).forEach((key) => {
            if (autoTextPrevRef.current[key] === undefined && map[key] !== undefined) {
              autoTextPrevRef.current[key] = map[key]
            }
          })
          autoTextAppliedRef.current = { ...autoTextAppliedRef.current, ...changed }
          onPatch(changed)
        }
      }
    }

    const cached = samplesCacheRef.current
    if (cached && cached.image === background.image) {
      evaluate(cached.samples)
      return
    }

    setContrastChecking(true)
    sampleBackgroundRegions(background.image)
      .then((samples) => {
        if (cancelled) return
        if (!samples) {
          setContrastResult(null)
          return
        }
        samplesCacheRef.current = { image: background.image, samples }
        evaluate(samples)
      })
      .catch(() => {
        if (!cancelled) setContrastResult(null)
      })
      .finally(() => {
        if (!cancelled) setContrastChecking(false)
      })
    return () => {
      cancelled = true
    }
  }, [
    hasImage,
    background.image,
    background.opacity,
    background.dim,
    cssHasTextColors,
    custom,
    onPatch,
  ])

  const handleAutoFixContrast = () => {
    if (!contrastResult) return
    const patch = buildTextContrastPatch(contrastResult)
    if (patch) {
      const map = custom || {}
      Object.keys(patch).forEach((key) => {
        if (autoTextPrevRef.current[key] === undefined && map[key] !== undefined) {
          autoTextPrevRef.current[key] = map[key]
        }
      })
      onPatch(patch)
      messageApi.success(t("theme.contrast.fixed"))
    }
  }

  const patchBackground = (next: Partial<ThemeBackground>) => {
    onPatch(buildBackgroundPatch({ ...background, ...next }))
  }

  const handleFile = async (file?: File) => {
    if (!file) return
    if (!file.type.startsWith("image/")) {
      messageApi.error(t("theme.background.invalidFile"))
      return
    }
    if (file.size > MAX_BACKGROUND_FILE_SIZE) {
      messageApi.error(t("theme.background.fileTooLarge"))
      return
    }
    setUploading(true)
    try {
      const dataUrl = await fileToBackgroundDataUrl(file)
      if (dataUrl.length > MAX_BACKGROUND_DATA_URL_LENGTH) {
        messageApi.warning(t("theme.background.tooLargeAfterCompress"))
      }
      // 换图了，重新采样
      samplesCacheRef.current = null
      onPatch(buildBackgroundPatch({ ...background, image: dataUrl }))
      messageApi.success(t("theme.background.applied"))
    } catch {
      messageApi.error(t("theme.background.readFailed"))
    } finally {
      setUploading(false)
    }
  }

  const handleClear = () => {
    samplesCacheRef.current = null
    onPatch(buildClearBackgroundPatch())
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: compact ? 10 : 14 }}>
      {holder}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        style={{ display: "none" }}
        onChange={(e) => {
          const file = e.target.files?.[0]
          handleFile(file)
          if (fileInputRef.current) fileInputRef.current.value = ""
        }}
      />

      {/* 预览 + 操作 */}
      <div style={{ display: "flex", gap: 12, alignItems: "stretch", flexWrap: "wrap" }}>
        <div
          style={{
            width: 168,
            height: 96,
            borderRadius: 10,
            border: "1px solid var(--ss-border-color)",
            background: hasImage
              ? `center / cover no-repeat url("${background.image}")`
              : "var(--ss-bg-color)",
            position: "relative",
            overflow: "hidden",
            flexShrink: 0,
            backgroundColor: "var(--ss-bg-color)",
          }}
        >
          {hasImage && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                backdropFilter: `blur(${Math.min(previewBlur, 24)}px)`,
                WebkitBackdropFilter: `blur(${Math.min(previewBlur, 24)}px)`,
                background: `rgba(0, 0, 0, ${previewDim})`,
              }}
            />
          )}
          {!hasImage && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "var(--ss-text-secondary)",
                fontSize: 12,
                flexDirection: "column",
                gap: 4,
              }}
            >
              <PictureOutlined style={{ fontSize: 20 }} />
              {t("theme.background.empty")}
            </div>
          )}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: "min(100%, 180px)", flex: 1 }}>
          <Space wrap>
            <Button
              type={hasImage ? "default" : "primary"}
              icon={<UploadOutlined />}
              loading={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              {hasImage ? t("theme.background.replace") : t("theme.background.choose")}
            </Button>
            {hasImage && (
              <Button danger icon={<DeleteOutlined />} onClick={handleClear}>
                {t("theme.background.remove")}
              </Button>
            )}
          </Space>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t("theme.background.hint")}
          </Typography.Text>
        </div>
      </div>

      {hasImage && (
        <>
          {/* 文字对比度检测 */}
          {contrastChecking && (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t("theme.contrast.checking")}
            </Typography.Text>
          )}
          {/* 用户手动指定过文字色 → 提示 + 一键修改；否则已自动切换，只做告知 */}
          {!contrastChecking &&
            contrastResult &&
            cssHasTextColors &&
            contrastResult.suggestion !== "none" && (
              <Alert
                type="warning"
                showIcon
                icon={<ExclamationCircleFilled />}
                message={t("theme.contrast.poor", { ratio: contrastResult.ratio.toFixed(1) })}
                description={
                  <Space direction="vertical" size={4} style={{ width: "100%" }}>
                    <Typography.Text style={{ fontSize: 12 }}>
                      {t("theme.contrast.suggest", {
                        direction:
                          contrastResult.suggestion === "light"
                            ? t("theme.contrast.lighter")
                            : t("theme.contrast.darker"),
                      })}
                    </Typography.Text>
                    <Button size="small" type="primary" onClick={handleAutoFixContrast}>
                      {t("theme.contrast.fixBtn")}
                    </Button>
                  </Space>
                }
                style={{ borderRadius: 8 }}
              />
            )}
          {!contrastChecking &&
            contrastResult &&
            !cssHasTextColors &&
            contrastResult.suggestion !== "none" && (
              <Alert
                type="info"
                showIcon
                icon={<CheckCircleFilled />}
                message={
                  contrastResult.suggestion === "light"
                    ? t("theme.contrast.autoLight")
                    : t("theme.contrast.autoDark")
                }
                style={{ borderRadius: 8, padding: "6px 12px" }}
              />
            )}
          {!contrastChecking &&
            contrastResult &&
            contrastResult.suggestion === "none" &&
            contrastResult.readable && (
              <Alert
                type="success"
                showIcon
                icon={<CheckCircleFilled />}
                message={t("theme.contrast.ok", { ratio: contrastResult.ratio.toFixed(1) })}
                style={{ borderRadius: 8, padding: "6px 12px" }}
              />
            )}

          {/* 模糊 / 暗化预览窗 + 滑杆 */}
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <Typography.Text style={{ fontSize: 13 }}>
                {t("theme.background.blur")} · {Math.round(previewBlur)}px
              </Typography.Text>
              <Button size="small" type="primary" disabled={!previewDirty} onClick={commitPreview}>
                {t("theme.background.applyPreview")}
              </Button>
            </div>

            {/* 本地预览窗：用 inline filter 实时看模糊 / 暗化效果，不碰文档 */}
            <div
              style={{
                marginTop: 8,
                width: "100%",
                height: 140,
                borderRadius: 8,
                border: "1px solid var(--ss-border-color)",
                position: "relative",
                overflow: "hidden",
                backgroundColor: "var(--ss-bg-color)",
              }}
            >
              <div
                style={{
                  position: "absolute",
                  inset: -Math.min(previewBlur, 40) * 2,
                  backgroundImage: `url("${background.image}")`,
                  backgroundSize: "cover",
                  backgroundPosition: "center",
                  filter: `blur(${previewBlur}px)`,
                  opacity: background.opacity,
                }}
              />
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  background: `rgba(0, 0, 0, ${previewDim})`,
                }}
              />
              {/* 右下角状态标签：品牌色遮罩 + 已应用 / 未应用 */}
              <div
                style={{
                  position: "absolute",
                  bottom: 0,
                  right: 0,
                  padding: "2px 8px",
                  fontSize: 11,
                  lineHeight: "18px",
                  color: "#fff",
                  background: previewDirty
                    ? "rgba(var(--ss-primary-rgb, 22, 119, 255), 0.85)"
                    : "rgba(var(--ss-primary-rgb, 22, 119, 255), 0.55)",
                  borderTopLeftRadius: 6,
                }}
              >
                {previewDirty
                  ? t("theme.background.previewUnsaved")
                  : t("theme.background.previewApplied")}
              </div>
            </div>

            <Slider
              min={0}
              max={80}
              step={1}
              value={previewBlur}
              onChange={(v) => setPreviewBlur(v)}
              tooltip={{ formatter: (v) => `${v}px` }}
            />
          </div>

          <div>
            <Typography.Text style={{ fontSize: 13 }}>
              {t("theme.background.dim")} · {Math.round(previewDim * 100)}%
            </Typography.Text>
            <Slider
              min={0}
              max={0.9}
              step={0.01}
              value={previewDim}
              onChange={(v) => setPreviewDim(v)}
              tooltip={{ formatter: (v) => `${Math.round((v || 0) * 100)}%` }}
            />
          </div>

          <div>
            <Typography.Text style={{ fontSize: 13 }}>
              {t("theme.background.opacity")} · {Math.round(background.opacity * 100)}%
            </Typography.Text>
            <Slider
              min={0.05}
              max={1}
              step={0.01}
              value={background.opacity}
              onChange={(v) => patchBackground({ opacity: v })}
              tooltip={{ formatter: (v) => `${Math.round((v || 0) * 100)}%` }}
            />
          </div>

          <Row gutter={[12, 12]}>
            <Col span={14}>
              <Typography.Text style={{ fontSize: 13 }}>
                {t("theme.background.size")}
              </Typography.Text>
              <div style={{ marginTop: 6 }}>
                <Segmented
                  block
                  value={background.size}
                  onChange={(v) => patchBackground({ size: v as BackgroundSize })}
                  options={BACKGROUND_SIZE_OPTIONS.map((opt) => ({
                    label: t(`theme.background.sizes.${opt}`),
                    value: opt,
                  }))}
                />
              </div>
            </Col>
            <Col span={10}>
              <Typography.Text style={{ fontSize: 13 }}>
                {t("theme.background.position")}
              </Typography.Text>
              <div style={{ marginTop: 6 }}>
                <Select
                  style={{ width: "100%" }}
                  value={background.position}
                  onChange={(v) => patchBackground({ position: v as BackgroundPosition })}
                  options={BACKGROUND_POSITION_OPTIONS.map((opt) => ({
                    label: t(`theme.background.positions.${opt}`),
                    value: opt,
                  }))}
                />
              </div>
            </Col>
          </Row>
        </>
      )}
    </div>
  )
}
