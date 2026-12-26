import { Layout, Menu, Card, Tag, Button, Space, Drawer, message } from "antd"
import {
  UserOutlined,
  SettingOutlined,
  HistoryOutlined,
  UnorderedListOutlined,
  HomeOutlined,
  SyncOutlined,
  CloudOutlined,
  UploadOutlined,
  BlockOutlined,
  MenuOutlined,
} from "@ant-design/icons"
import { useState, useEffect, useMemo } from "react"
import { useTranslation } from "react-i18next"
import appLogo from "../assets/logoHD.svg"
import { useActiveMenuItems } from "../core/plugin"
import { useResponsiveContext } from "../contexts/ResponsiveContext"

const { Sider } = Layout

interface SidebarProps {
  activeMenu: string
  permission: "admin" | "points" | "view"
  onMenuChange: (value: string) => void
  collapsed: boolean
  /** 窄屏「更多」抽屉是否展开（完整菜单）。 */
  mobileMenuOpen: boolean
  onMobileMenuOpenChange: (open: boolean) => void
}

interface DbStatus {
  type: "sqlite" | "postgresql"
  connected: boolean
  error?: string
}

export function Sidebar({
  activeMenu,
  permission,
  onMenuChange,
  collapsed,
  mobileMenuOpen,
  onMobileMenuOpenChange,
}: SidebarProps): React.JSX.Element {
  const { t } = useTranslation()
  const { isMobile } = useResponsiveContext()
  const [dbStatus, setDbStatus] = useState<DbStatus>({ type: "sqlite", connected: true })
  const [syncLoading, setSyncLoading] = useState(false)
  const [messageApi, contextHolder] = message.useMessage()

  useEffect(() => {
    loadDbStatus()
    const handleStatusChange = () => {
      loadDbStatus()
    }
    const api = (window as any).api
    if (!api) return

    let disposed = false
    let unlisten: (() => void) | null = null

    api
      .onSettingChanged((change: { key: string; value: any }) => {
        if (change.key === "pg_connection_status") {
          handleStatusChange()
        }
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
  }, [])

  const loadDbStatus = async () => {
    if (!(window as any).api) return
    try {
      const res = await (window as any).api.dbGetStatus()
      if (res.success && res.data) {
        setDbStatus(res.data)
      }
    } catch (e) {
      console.error("Failed to load database status:", e)
    }
  }

  const handleSync = async () => {
    if (!(window as any).api) return
    setSyncLoading(true)
    try {
      await loadDbStatus()
    } catch (e) {
      console.error("Failed to sync database status:", e)
    } finally {
      setSyncLoading(false)
    }
  }

  const [forceSyncLoading, setForceSyncLoading] = useState(false)

  const handleForceSync = async () => {
    if (!(window as any).api) return

    const statusRes = await (window as any).api.dbGetStatus()
    if (!statusRes.success || !statusRes.data) {
      messageApi.error(t("sidebar.getDbStatusFailed"))
      return
    }

    if (statusRes.data.type !== "postgresql") {
      messageApi.error(t("sidebar.notRemoteMode"))
      return
    }

    if (!statusRes.data.connected) {
      messageApi.error(t("sidebar.dbNotConnected"))
      return
    }

    setForceSyncLoading(true)
    try {
      const res = await (window as any).api.dbSync()
      if (res.success && res.data?.success) {
        messageApi.success(t("sidebar.syncSuccess"))
      } else {
        messageApi.error(res.data?.message || res.message || t("sidebar.syncFailed"))
      }
    } catch (e: any) {
      messageApi.error(e?.message || t("sidebar.syncFailed"))
    } finally {
      setForceSyncLoading(false)
    }
  }

  const pluginMenuItems = useActiveMenuItems()

  const menuItems = useMemo(() => {
    // 核心菜单项：保留最基础的和积分有关的功能
    const coreTopItems = [
      {
        key: "home",
        icon: <HomeOutlined />,
        label: t("sidebar.home"),
      },
      {
        key: "score",
        icon: <HistoryOutlined />,
        label: t("sidebar.score"),
      },
      {
        key: "students",
        icon: <UserOutlined />,
        label: t("sidebar.students"),
        disabled: permission !== "admin",
      },
      {
        key: "reasons",
        icon: <UnorderedListOutlined />,
        label: t("sidebar.reasons"),
        disabled: permission !== "admin",
      },
    ]

    // 动态插件菜单项（可随时启用/拆卸；按权限过滤，labelKey 优先走 i18n）
    const pluginItems = pluginMenuItems
      .filter((item) => !item.permission || item.permission.includes(permission))
      .map((item) => ({
        key: item.key,
        icon: item.icon,
        label: item.labelKey ? t(item.labelKey, item.label) : item.label,
        disabled: item.disabled,
      }))

    // 核心系统管理项
    const coreBottomItems = [
      {
        key: "plugins",
        icon: <BlockOutlined />,
        label: t("sidebar.plugins"),
        disabled: permission !== "admin",
      },
      {
        key: "settings",
        icon: <SettingOutlined />,
        label: t("sidebar.settings"),
        disabled: permission !== "admin",
      },
    ]

    return [...coreTopItems, ...pluginItems, ...coreBottomItems]
  }, [permission, pluginMenuItems, t])

  const renderSidebarBody = (isCollapsedView: boolean, hideMenu = false) => (
    <>
      <div
        data-tauri-drag-region
        style={
          {
            padding: isCollapsedView ? "20px 8px 12px" : "24px 24px 16px",
            textAlign: "center",
            WebkitAppRegion: "drag",
            userSelect: "none",
            flexShrink: 0,
          } as React.CSSProperties
        }
      >
        <img
          src={appLogo}
          style={{
            width: isCollapsedView ? "40px" : "48px",
            height: isCollapsedView ? "40px" : "48px",
            marginBottom: isCollapsedView ? "0" : "12px",
          }}
          alt="logo"
        />
        {!isCollapsedView && (
          <>
            <h2
              style={{
                color: "var(--ss-sidebar-text, var(--ss-text-main))",
                margin: 0,
                fontSize: "20px",
              }}
            >
              Hoshi
            </h2>
            <div
              style={{
                fontSize: "12px",
                color: "var(--ss-sidebar-text, var(--ss-text-main))",
                opacity: 0.8,
                marginTop: "4px",
              }}
            >
              {t("settings.about.appName")}
            </div>
          </>
        )}
      </div>

      {!hideMenu && (
        <div
          style={{
            flex: 1,
            overflowY: "auto",
            overflowX: "hidden",
            display: "flex",
            flexDirection: "column",
            WebkitOverflowScrolling: "touch",
          }}
        >
          <Menu
            mode="inline"
            inlineCollapsed={isCollapsedView}
            selectedKeys={[activeMenu]}
            onClick={({ key }) => {
              onMenuChange(key)
              if (isMobile) {
                // 窄屏下菜单在「更多」抽屉里，点完即收
                onMobileMenuOpenChange(false)
              }
            }}
            style={{
              width: "100%",
              border: "none",
              backgroundColor: "transparent",
            }}
            items={menuItems}
          />
        </div>
      )}

      {!isCollapsedView && !hideMenu && dbStatus.type === "postgresql" && (
        <Card
          size="small"
          style={{
            margin: "8px",
            backgroundColor: "var(--ss-card-bg)",
            border: "1px solid var(--ss-border-color)",
          }}
          styles={{ body: { padding: "12px" } }}
        >
          <Space orientation="vertical" size={4} style={{ width: "100%" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <Space size={4}>
                <CloudOutlined
                  style={{ fontSize: "12px", color: "var(--ss-sidebar-status-accent, #1890ff)" }}
                />
                <span style={{ fontSize: "12px", fontWeight: 500 }}>{t("sidebar.remoteDb")}</span>
              </Space>
              <Tag
                color={dbStatus.connected ? "success" : "error"}
                style={{ margin: 0, fontSize: "10px" }}
              >
                {dbStatus.connected
                  ? t("settings.database.connected")
                  : t("settings.database.disconnected")}
              </Tag>
            </div>
            <Button
              type="text"
              size="small"
              icon={<SyncOutlined spin={syncLoading} />}
              onClick={handleSync}
              loading={syncLoading}
              style={{
                width: "100%",
                height: "24px",
                fontSize: "12px",
                padding: "0 8px",
                color: "var(--ss-text-secondary)",
              }}
            >
              {t("sidebar.refreshStatus")}
            </Button>
            <Button
              type="primary"
              size="small"
              icon={<UploadOutlined />}
              onClick={handleForceSync}
              loading={forceSyncLoading}
              disabled={!dbStatus.connected}
              style={{
                width: "100%",
                height: "24px",
                fontSize: "12px",
                padding: "0 8px",
              }}
            >
              {t("sidebar.syncNow")}
            </Button>
          </Space>
        </Card>
      )}
    </>
  )

  if (isMobile) {
    // 窄屏：Sider 退场，只保留 message 挂载点；完整菜单进「更多」抽屉，
    // 高频入口走底部 TabBar（MobileTabBar）。
    return (
      <>
        {contextHolder}
        <Drawer
          rootClassName="ss-mobile-menu-drawer"
          placement="left"
          width={280}
          open={mobileMenuOpen}
          onClose={() => onMobileMenuOpenChange(false)}
          closable={false}
          destroyOnHidden
          styles={{
            body: {
              padding: 0,
              display: "flex",
              flexDirection: "column",
              background: "var(--ss-sidebar-bg)",
              overflow: "hidden",
            },
            content: { background: "var(--ss-sidebar-bg)" },
          }}
        >
          {renderSidebarBody(false)}
        </Drawer>
        <MobileTabBar
          activeMenu={activeMenu}
          permission={permission}
          onMenuChange={onMenuChange}
          onMoreClick={() => onMobileMenuOpenChange(true)}
        />
      </>
    )
  }

  return (
    <Sider
      className="ss-sidebar"
      width={200}
      collapsed={collapsed}
      collapsedWidth={64}
      style={{
        background: "var(--ss-sidebar-bg)",
        borderRight: "1px solid var(--ss-border-color)",
        display: "flex",
        flexDirection: "column",
        overflow: "visible",
        position: "relative",
      }}
      theme="light"
    >
      {contextHolder}
      {renderSidebarBody(collapsed)}
    </Sider>
  )
}

interface MobileTabBarProps {
  activeMenu: string
  permission: "admin" | "points" | "view"
  onMenuChange: (value: string) => void
  onMoreClick: () => void
}

const TAB_ITEMS = [
  { key: "home", icon: <HomeOutlined />, labelKey: "sidebar.home" },
  { key: "score", icon: <HistoryOutlined />, labelKey: "sidebar.score" },
  { key: "students", icon: <UserOutlined />, labelKey: "sidebar.students" },
] as const

/** 窄屏底部 TabBar：3 个课中高频项 +「更多」开完整菜单抽屉。 */
function MobileTabBar({ activeMenu, permission, onMenuChange, onMoreClick }: MobileTabBarProps) {
  const { t } = useTranslation()
  return (
    <nav className="ss-mobile-tabbar" aria-label={t("sidebar.more")}>
      {TAB_ITEMS.map((item) => {
        const active = activeMenu === item.key
        const disabled = item.key === "students" && permission !== "admin"
        return (
          <button
            key={item.key}
            type="button"
            className={`ss-mobile-tabbar-item${active ? " ss-mobile-tabbar-item-active" : ""}`}
            disabled={disabled}
            onClick={() => onMenuChange(item.key)}
          >
            <span className="ss-mobile-tabbar-icon">{item.icon}</span>
            <span className="ss-mobile-tabbar-label">{t(item.labelKey)}</span>
          </button>
        )
      })}
      <button type="button" className="ss-mobile-tabbar-item" onClick={onMoreClick}>
        <span className="ss-mobile-tabbar-icon">
          <MenuOutlined />
        </span>
        <span className="ss-mobile-tabbar-label">{t("sidebar.more")}</span>
      </button>
    </nav>
  )
}
