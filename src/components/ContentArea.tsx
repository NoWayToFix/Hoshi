import React, { Suspense, lazy, useEffect } from "react"
import { Layout, Space, Button, Tag, Spin } from "antd"
import { MenuFoldOutlined, MenuUnfoldOutlined } from "@ant-design/icons"
import { Routes, Route, Navigate } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { WindowControls } from "./WindowControls"
import { useActiveRoutes } from "../core/plugin"
import { useResponsiveContext } from "../contexts/ResponsiveContext"

const loadHome = () => import("./Home")
const loadStudentManager = () => import("./StudentManager")
const loadSettings = () => import("./Settings")
const loadReasonManager = () => import("./ReasonManager")
const loadScoreManager = () => import("./ScoreManager")
const loadPluginManager = () => import("../core/components/Plugins/PluginManagerView")

const Home = lazy(() => loadHome().then((m) => ({ default: m.Home })))
const StudentManager = lazy(() => loadStudentManager().then((m) => ({ default: m.StudentManager })))
const Settings = lazy(() => loadSettings().then((m) => ({ default: m.Settings })))
const ReasonManager = lazy(() => loadReasonManager().then((m) => ({ default: m.ReasonManager })))
const ScoreManager = lazy(() => loadScoreManager().then((m) => ({ default: m.ScoreManager })))
const PluginManagerView = lazy(() =>
  loadPluginManager().then((m) => ({ default: m.PluginManagerView }))
)

const warmupRouteChunks = () =>
  Promise.allSettled([
    loadHome(),
    loadStudentManager(),
    loadSettings(),
    loadReasonManager(),
    loadScoreManager(),
    loadPluginManager(),
  ])

const { Content } = Layout

interface ContentAreaProps {
  permission: "admin" | "points" | "view"
  hasAnyPassword: boolean
  onAuthClick: () => void
  onLogout: () => void
  showWindowControls: boolean
  sidebarCollapsed: boolean
  onToggleSidebar: () => void
}

export function ContentArea({
  permission,
  hasAnyPassword,
  onAuthClick,
  onLogout,
  showWindowControls,
  sidebarCollapsed,
  onToggleSidebar,
}: ContentAreaProps): React.JSX.Element {
  const { t } = useTranslation()
  const activeRoutes = useActiveRoutes()
  const { isMobile } = useResponsiveContext()

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const runWarmup = () => {
      if (cancelled) return
      warmupRouteChunks().catch(() => void 0)
    }

    if ("requestIdleCallback" in window) {
      ;(window as any).requestIdleCallback(runWarmup, { timeout: 1500 })
    } else {
      timer = setTimeout(runWarmup, 300)
    }

    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [])

  const permissionTag = (
    <Tag
      color={permission === "admin" ? "success" : permission === "points" ? "warning" : "default"}
    >
      {permission === "admin"
        ? t("permissions.admin")
        : permission === "points"
          ? t("permissions.points")
          : t("permissions.view")}
    </Tag>
  )
  return (
    <Layout
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        background: "var(--ss-app-bg, var(--ss-bg-color))",
      }}
    >
      <div
        style={
          {
            height: "40px",
            display: "flex",
            alignItems: "center",
            background: "var(--ss-header-bg)",
            borderBottom: "1px solid var(--ss-border-color)",
            flexShrink: 0,
            WebkitAppRegion: "drag",
            position: "relative",
            // 移动壳顶栏吃 iOS 刘海/状态栏 inset（桌面为 0）
            paddingTop: "var(--ss-safe-area-top, 0px)",
            boxSizing: "content-box",
          } as React.CSSProperties
        }
      >
        <div
          style={
            {
              paddingLeft: "8px",
              display: "flex",
              alignItems: "center",
              height: "100%",
              WebkitAppRegion: "no-drag",
              flexShrink: 0,
              position: "relative",
              zIndex: 1,
            } as React.CSSProperties
          }
        >
          <Button
            type="text"
            size="small"
            onClick={onToggleSidebar}
            icon={
              isMobile ? (
                <MenuUnfoldOutlined />
              ) : sidebarCollapsed ? (
                <MenuUnfoldOutlined />
              ) : (
                <MenuFoldOutlined />
              )
            }
            title={isMobile ? t("sidebar.more") : sidebarCollapsed ? "展开导航栏" : "收起导航栏"}
            style={{ width: "32px", height: "32px" }}
          />
        </div>
        <div
          data-tauri-drag-region
          style={
            {
              flex: 1,
              height: "100%",
              WebkitAppRegion: "drag",
            } as React.CSSProperties
          }
        />
        <div
          style={
            {
              display: "flex",
              alignItems: "center",
              paddingRight: "8px",
              WebkitAppRegion: "no-drag",
            } as React.CSSProperties
          }
        >
          <Space size="small">
            {permissionTag}
            {hasAnyPassword && (
              <>
                <Button size="small" onClick={onAuthClick}>
                  {t("auth.enterPassword")}
                </Button>
                <Button size="small" danger onClick={onLogout}>
                  {t("auth.lock")}
                </Button>
              </>
            )}
          </Space>
        </div>
        {showWindowControls && <WindowControls />}
      </div>

      <Content
        style={{
          flex: 1,
          overflowY: "auto",
          overflowX: "hidden",
          // 窄屏底部 TabBar 是 fixed 悬浮，给滚动容器留出它的高度
          paddingBottom: isMobile
            ? "calc(var(--ss-mobile-tabbar-height, 56px) + var(--ss-safe-area-bottom, 0px))"
            : 0,
        }}
      >
        <Suspense
          fallback={
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                height: "100%",
                flexDirection: "column",
                gap: 16,
              }}
            >
              <Spin size="large" />
            </div>
          }
        >
          <Routes>
            <Route
              path="/"
              element={<Home canEdit={permission === "admin" || permission === "points"} />}
            />
            <Route path="/students" element={<StudentManager canEdit={permission === "admin"} />} />
            <Route
              path="/score"
              element={<ScoreManager canEdit={permission === "admin" || permission === "points"} />}
            />
            <Route path="/reasons" element={<ReasonManager canEdit={permission === "admin"} />} />
            <Route path="/plugins" element={<PluginManagerView />} />
            <Route path="/settings" element={<Settings permission={permission} />} />

            {/* 动态挂载已启用插件的路由（按权限过滤，render 惰性求值） */}
            {activeRoutes
              .filter((r) => !r.permission || r.permission.includes(permission))
              .map((r) => (
                <Route
                  key={r.path}
                  path={r.path}
                  element={r.render ? r.render({ permission }) : r.element}
                />
              ))}

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </Content>
    </Layout>
  )
}
