use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde::Serialize;
use std::time::Instant;

use super::response::IpcResponse;

/// 单次 HTTP 拉取的结果。
///
/// 通过原生通道拉取 GitHub / 加速源资源，规避 WebView `fetch` 的 CORS 限制，
/// 并让桌面端获得流式下载与更稳定的 TLS 栈。body 统一用 base64 回传，
/// 前端再按 text / json / dataUrl 解码，避免大二进制走 JSON 字符串。
#[derive(Serialize)]
pub struct NetFetchResponse {
    pub status: u16,
    pub body_base64: String,
    pub elapsed_ms: u128,
    pub content_type: Option<String>,
}

fn is_allowed_scheme(url: &str) -> bool {
    url.starts_with("https://") || url.starts_with("http://")
}

#[tauri::command]
pub async fn net_fetch(
    url: String,
    timeout_ms: Option<u64>,
    max_bytes: Option<u64>,
) -> Result<IpcResponse<NetFetchResponse>, String> {
    if !is_allowed_scheme(&url) {
        return Ok(IpcResponse::error("仅支持 http/https 地址"));
    }

    let timeout = std::time::Duration::from_millis(timeout_ms.unwrap_or(15_000).min(60_000));
    let max_bytes = max_bytes.unwrap_or(8 * 1024 * 1024).min(64 * 1024 * 1024) as usize;

    let client = reqwest::Client::builder()
        .timeout(timeout)
        .user_agent(concat!("hoshi/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| e.to_string())?;

    let started = Instant::now();
    let response = client.get(&url).send().await.map_err(|e| e.to_string())?;
    let status = response.status().as_u16();
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    if !response.status().is_success() {
        let elapsed = started.elapsed().as_millis();
        return Ok(IpcResponse::success(NetFetchResponse {
            status,
            body_base64: String::new(),
            elapsed_ms: elapsed,
            content_type,
        }));
    }

    let bytes = response.bytes().await.map_err(|e| e.to_string())?;
    if bytes.len() > max_bytes {
        return Ok(IpcResponse::error("响应体超过大小上限"));
    }

    let elapsed = started.elapsed().as_millis();
    let body_base64 = B64.encode(&bytes);

    Ok(IpcResponse::success(NetFetchResponse {
        status,
        body_base64,
        elapsed_ms: elapsed,
        content_type,
    }))
}
