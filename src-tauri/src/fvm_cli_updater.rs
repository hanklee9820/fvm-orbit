use crate::fvm::env::{
    find_executable_in_path, refresh_fvm_binary, resolve_fvm_binary, resolved_path_env,
};
use crate::fvm::runner::{strip_ansi_codes, CancelRegistry};
use crate::updater::{
    fetch_github_release_with_endpoints, is_newer_version, normalize_version_str, parse_semver,
};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::ipc::Channel;
use tauri::AppHandle;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command as AsyncCommand;

#[allow(dead_code)]
pub const FVM_CLI_REPO_URL: &str = "https://github.com/btwld/fvm";
pub const FVM_CLI_RELEASES_PAGE_URL: &str = "https://github.com/btwld/fvm/releases";
const FVM_CLI_RELEASES_LATEST_API_URL: &str =
    "https://api.github.com/repos/btwld/fvm/releases/latest";
const FVM_CLI_RELEASES_LIST_API_URL: &str =
    "https://api.github.com/repos/btwld/fvm/releases?per_page=10";
const FVM_CLI_RELEASES_LATEST_WEB_URL: &str = "https://github.com/btwld/fvm/releases/latest";
#[cfg_attr(windows, allow(dead_code))]
const FVM_CLI_INSTALL_SCRIPT_URL: &str = "https://fvm.app/install.sh";

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FvmCliUpdateCheckResult {
    pub current_version: Option<String>,
    pub latest_version: String,
    pub tag_name: String,
    pub has_update: bool,
    pub release_name: String,
    pub release_notes: Option<String>,
    pub published_at: Option<String>,
    pub release_url: String,
    pub prerelease: bool,
    pub fvm_bin: String,
    /// "homebrew" | "pub_global" | "scoop" | "choco" | "standalone" | "unknown"
    pub install_method: String,
    pub install_method_detail: Option<String>,
    pub can_upgrade: bool,
    pub upgrade_command: Option<String>,
    /// "github-api" | "github-redirect" | "no-release"
    pub checked_via: String,
    pub proxy_used: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FvmCliUpgradeEvent {
    pub request_id: String,
    /// "started" | "stdout" | "stderr" | "finished" | "cancelled" | "error"
    pub kind: String,
    pub line: Option<String>,
    pub exit_code: Option<i32>,
    pub duration_ms: Option<u64>,
    pub command: Option<String>,
    pub previous_version: Option<String>,
    pub current_version: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FvmCliUpgradeResult {
    pub exit_code: i32,
    pub cancelled: bool,
    pub command: String,
    pub install_method: String,
    pub previous_version: Option<String>,
    pub current_version: Option<String>,
    pub upgraded: bool,
    pub duration_ms: u64,
}

#[derive(Debug, Clone)]
struct FvmInstallPlan {
    method: String,
    detail: Option<String>,
    executable: Option<String>,
    args: Vec<String>,
    display_command: Option<String>,
    can_upgrade: bool,
}

pub fn parse_fvm_version_output(raw: &str) -> Option<String> {
    let cleaned = strip_ansi_codes(raw);
    for line in cleaned.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let lower = trimmed.to_ascii_lowercase();
        if trimmed.contains("->")
            || trimmed.contains('→')
            || lower.contains("update")
            || lower.contains("available")
            || trimmed.contains('┌')
            || trimmed.contains('┐')
            || trimmed.contains('└')
            || trimmed.contains('┘')
            || trimmed.contains('│')
            || trimmed.contains('╭')
            || trimmed.contains('╰')
            || trimmed.contains('─')
        {
            continue;
        }
        let without_prefix = if lower.starts_with("fvm ") {
            trimmed[4..].trim()
        } else {
            trimmed
        };
        let candidate = without_prefix
            .split_whitespace()
            .next()
            .unwrap_or("")
            .trim();
        if parse_semver(candidate).is_some() {
            return Some(normalize_version_str(candidate));
        }
    }
    None
}

pub fn validate_homebrew_tap(tap: &str) -> bool {
    let trimmed = tap.trim();
    let mut parts = trimmed.split('/');
    let (Some(owner), Some(repo), None) = (parts.next(), parts.next(), parts.next()) else {
        return false;
    };
    let valid_segment = |seg: &str| -> bool {
        !seg.is_empty()
            && !seg.starts_with('-')
            && !seg.starts_with('.')
            && !seg.contains("..")
            && seg
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
    };
    valid_segment(owner) && valid_segment(repo)
}

pub fn parse_homebrew_receipt_tap(json_raw: &str) -> Option<String> {
    let val: serde_json::Value = serde_json::from_str(json_raw).ok()?;
    let tap = val.get("source")?.get("tap")?.as_str()?.trim();
    if !tap.is_empty() && validate_homebrew_tap(tap) {
        Some(tap.to_string())
    } else {
        None
    }
}

fn find_homebrew_receipt_tap(canonical_bin: &str) -> Option<String> {
    for ancestor in Path::new(canonical_bin).ancestors() {
        let Some(parent) = ancestor.parent() else {
            continue;
        };
        let Some(grandparent) = parent.parent() else {
            continue;
        };
        let (Some(parent_name), Some(grand_name)) = (
            parent.file_name().and_then(|n| n.to_str()),
            grandparent.file_name().and_then(|n| n.to_str()),
        ) else {
            continue;
        };
        if parent_name.eq_ignore_ascii_case("fvm")
            && grand_name.eq_ignore_ascii_case("Cellar")
        {
            let receipt = ancestor.join("INSTALL_RECEIPT.json");
            if let Ok(raw) = std::fs::read_to_string(receipt) {
                return parse_homebrew_receipt_tap(&raw);
            }
            return None;
        }
    }
    None
}

/// Returns `(install_method, install_method_detail, homebrew_formula_target)`.
pub fn classify_fvm_install_method(
    raw_bin: &str,
    canonical_bin: &str,
    receipt_tap: Option<&str>,
    is_windows: bool,
) -> (String, Option<String>, Option<String>) {
    let raw_norm = raw_bin.replace('\\', "/").to_ascii_lowercase();
    let canon_norm = canonical_bin.replace('\\', "/").to_ascii_lowercase();

    // 1. Homebrew (check canonical path too, avoiding misclassifying standalone v1 in /usr/local/bin)
    if canon_norm.contains("/cellar/fvm/")
        || canon_norm.contains("/homebrew/")
        || raw_norm.contains("/homebrew/")
        || canon_norm.contains("/linuxbrew/")
        || raw_norm.contains("/linuxbrew/")
    {
        let tap_opt = receipt_tap.map(str::trim).filter(|t| validate_homebrew_tap(t));
        let (detail, formula_target) = match tap_opt {
            None => {
                let d = if canon_norm.contains("/cellar/fvm/") {
                    Some("homebrew/core".to_string())
                } else {
                    None
                };
                (d, "fvm".to_string())
            }
            Some("homebrew/core") => (Some("homebrew/core".to_string()), "fvm".to_string()),
            Some(custom) => (Some(custom.to_string()), format!("{custom}/fvm")),
        };
        return ("homebrew".to_string(), detail, Some(formula_target));
    }

    // 2. Dart Pub Global
    if raw_norm.contains("/.pub-cache/")
        || canon_norm.contains("/.pub-cache/")
        || raw_norm.contains("/pub/cache/")
        || canon_norm.contains("/pub/cache/")
    {
        return ("pub_global".to_string(), None, None);
    }

    // 3. Scoop
    if raw_norm.contains("/scoop/") || canon_norm.contains("/scoop/") {
        return ("scoop".to_string(), None, None);
    }

    // 4. Chocolatey
    if raw_norm.contains("/chocolatey/") || canon_norm.contains("/chocolatey/") {
        return ("choco".to_string(), None, None);
    }

    // 5. Official Standalone installer (v1 ~/.fvm_flutter, v2 ~/fvm/bin/fvm)
    if !is_windows
        && (raw_norm.contains("/.fvm_flutter/")
            || canon_norm.contains("/.fvm_flutter/")
            || raw_norm.ends_with("/fvm/bin/fvm")
            || canon_norm.ends_with("/fvm/bin/fvm"))
    {
        return ("standalone".to_string(), None, None);
    }

    ("unknown".to_string(), None, None)
}

#[cfg_attr(windows, allow(dead_code))]
fn resolve_homebrew_binary(raw_bin: &str, canonical_bin: &str) -> Option<String> {
    if (raw_bin.starts_with("/opt/homebrew/") || canonical_bin.starts_with("/opt/homebrew/"))
        && Path::new("/opt/homebrew/bin/brew").is_file()
    {
        return Some("/opt/homebrew/bin/brew".to_string());
    }
    if (raw_bin.starts_with("/usr/local/") || canonical_bin.starts_with("/usr/local/"))
        && Path::new("/usr/local/bin/brew").is_file()
    {
        return Some("/usr/local/bin/brew".to_string());
    }
    if let Some(found) = find_executable_in_path("brew", resolved_path_env()) {
        return Some(found.to_string_lossy().to_string());
    }
    for cand in ["/opt/homebrew/bin/brew", "/usr/local/bin/brew"] {
        if Path::new(cand).is_file() {
            return Some(cand.to_string());
        }
    }
    None
}

fn detect_fvm_install_plan(raw_bin: &str) -> FvmInstallPlan {
    let canonical_bin = std::fs::canonicalize(raw_bin)
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|_| raw_bin.to_string());
    let receipt_tap = find_homebrew_receipt_tap(&canonical_bin);
    let (method, detail, formula_target) =
        classify_fvm_install_method(raw_bin, &canonical_bin, receipt_tap.as_deref(), cfg!(windows));

    match method.as_str() {
        "homebrew" => {
            let target = formula_target.unwrap_or_else(|| "fvm".to_string());
            let exec = resolve_homebrew_binary(raw_bin, &canonical_bin);
            let display = format!("brew upgrade --formula {target}");
            let can_upgrade = exec.is_some();
            FvmInstallPlan {
                method,
                detail,
                executable: exec,
                args: vec!["upgrade".to_string(), "--formula".to_string(), target],
                display_command: Some(display),
                can_upgrade,
            }
        }
        "pub_global" => {
            let exec = find_executable_in_path("dart", resolved_path_env())
                .map(|p| p.to_string_lossy().to_string());
            let can_upgrade = exec.is_some();
            FvmInstallPlan {
                method,
                detail,
                executable: exec,
                args: vec![
                    "pub".to_string(),
                    "global".to_string(),
                    "activate".to_string(),
                    "fvm".to_string(),
                ],
                display_command: Some("dart pub global activate fvm".to_string()),
                can_upgrade,
            }
        }
        "scoop" => {
            let exec = find_executable_in_path("scoop", resolved_path_env())
                .map(|p| p.to_string_lossy().to_string());
            let can_upgrade = exec.is_some();
            FvmInstallPlan {
                method,
                detail,
                executable: exec,
                args: vec!["update".to_string(), "fvm".to_string()],
                display_command: Some("scoop update fvm".to_string()),
                can_upgrade,
            }
        }
        "choco" => {
            let exec = find_executable_in_path("choco", resolved_path_env())
                .map(|p| p.to_string_lossy().to_string());
            let can_upgrade = exec.is_some();
            FvmInstallPlan {
                method,
                detail,
                executable: exec,
                args: vec!["upgrade".to_string(), "fvm".to_string(), "-y".to_string()],
                display_command: Some("choco upgrade fvm -y".to_string()),
                can_upgrade,
            }
        }
        "standalone" => {
            #[cfg(not(windows))]
            {
                let bash = if Path::new("/bin/bash").is_file() {
                    Some("/bin/bash".to_string())
                } else {
                    find_executable_in_path("bash", resolved_path_env())
                        .map(|p| p.to_string_lossy().to_string())
                };
                let curl_bin = crate::proxy::curl_binary();
                let has_curl = Path::new(curl_bin).is_file()
                    || find_executable_in_path("curl", resolved_path_env()).is_some();
                let shell_cmd = format!("curl -fsSL {FVM_CLI_INSTALL_SCRIPT_URL} | bash");
                let can_upgrade = bash.is_some() && has_curl;
                FvmInstallPlan {
                    method,
                    detail,
                    executable: bash,
                    args: vec!["-c".to_string(), shell_cmd.clone()],
                    display_command: Some(shell_cmd),
                    can_upgrade,
                }
            }
            #[cfg(windows)]
            {
                FvmInstallPlan {
                    method,
                    detail,
                    executable: None,
                    args: Vec::new(),
                    display_command: None,
                    can_upgrade: false,
                }
            }
        }
        _ => FvmInstallPlan {
            method: "unknown".to_string(),
            detail: None,
            executable: None,
            args: Vec::new(),
            display_command: None,
            can_upgrade: false,
        },
    }
}

pub async fn detect_local_fvm_version() -> Option<String> {
    let fvm_bin = resolve_fvm_binary();
    let mut cmd = AsyncCommand::new(&fvm_bin);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd.arg("--version")
        .env("PATH", resolved_path_env())
        .env("NO_COLOR", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let output = tokio::time::timeout(Duration::from_secs(5), cmd.output())
        .await
        .ok()?
        .ok()?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    parse_fvm_version_output(&stdout).or_else(|| parse_fvm_version_output(&stderr))
}

#[cfg(test)]
#[allow(clippy::too_many_arguments)]
async fn check_for_fvm_cli_update_with_endpoints(
    app_version: &str,
    local_version: Option<String>,
    fvm_bin: &str,
    latest_api_url: &str,
    list_api_url: &str,
    web_redirect_url: &str,
    releases_page_url: &str,
) -> Result<FvmCliUpdateCheckResult, String> {
    let fetched = fetch_github_release_with_endpoints(
        app_version,
        latest_api_url,
        list_api_url,
        web_redirect_url,
        releases_page_url,
    )
    .await?;

    let plan = detect_fvm_install_plan(fvm_bin);

    let (latest_version, tag_name, has_update, release_name) =
        if fetched.checked_via == "no-release" || fetched.tag_name.trim().is_empty() {
            let fallback = local_version.clone().unwrap_or_default();
            let tag = fallback.clone();
            let name = if fallback.is_empty() {
                "fvm".to_string()
            } else {
                format!("fvm {fallback}")
            };
            (fallback, tag, false, name)
        } else {
            let latest = normalize_version_str(&fetched.tag_name);
            let update = match &local_version {
                Some(cur) if !latest.is_empty() => is_newer_version(cur, &latest),
                _ => false,
            };
            let name = fetched
                .name
                .filter(|n| !n.trim().is_empty())
                .unwrap_or_else(|| format!("fvm {latest}"));
            (latest, fetched.tag_name, update, name)
        };

    Ok(FvmCliUpdateCheckResult {
        current_version: local_version,
        latest_version,
        tag_name,
        has_update,
        release_name,
        release_notes: fetched.body,
        published_at: fetched.published_at,
        release_url: fetched.html_url,
        prerelease: fetched.prerelease,
        fvm_bin: fvm_bin.to_string(),
        install_method: plan.method,
        install_method_detail: plan.detail,
        can_upgrade: plan.can_upgrade,
        upgrade_command: plan.display_command,
        checked_via: fetched.checked_via,
        proxy_used: fetched.proxy_used,
    })
}

pub async fn check_for_fvm_cli_update(app: &AppHandle) -> Result<FvmCliUpdateCheckResult, String> {
    let app_version = app.package_info().version.to_string();
    let fvm_bin = resolve_fvm_binary();
    let (local_version, fetched) = tokio::join!(
        detect_local_fvm_version(),
        fetch_github_release_with_endpoints(
            &app_version,
            FVM_CLI_RELEASES_LATEST_API_URL,
            FVM_CLI_RELEASES_LIST_API_URL,
            FVM_CLI_RELEASES_LATEST_WEB_URL,
            FVM_CLI_RELEASES_PAGE_URL,
        )
    );
    let fetched = fetched?;
    let plan = detect_fvm_install_plan(&fvm_bin);

    let (latest_version, tag_name, has_update, release_name) =
        if fetched.checked_via == "no-release" || fetched.tag_name.trim().is_empty() {
            let fallback = local_version.clone().unwrap_or_default();
            let tag = fallback.clone();
            let name = if fallback.is_empty() {
                "fvm".to_string()
            } else {
                format!("fvm {fallback}")
            };
            (fallback, tag, false, name)
        } else {
            let latest = normalize_version_str(&fetched.tag_name);
            let update = match &local_version {
                Some(cur) if !latest.is_empty() => is_newer_version(cur, &latest),
                _ => false,
            };
            let name = fetched
                .name
                .filter(|n| !n.trim().is_empty())
                .unwrap_or_else(|| format!("fvm {latest}"));
            (latest, fetched.tag_name, update, name)
        };

    Ok(FvmCliUpdateCheckResult {
        current_version: local_version,
        latest_version,
        tag_name,
        has_update,
        release_name,
        release_notes: fetched.body,
        published_at: fetched.published_at,
        release_url: fetched.html_url,
        prerelease: fetched.prerelease,
        fvm_bin,
        install_method: plan.method,
        install_method_detail: plan.detail,
        can_upgrade: plan.can_upgrade,
        upgrade_command: plan.display_command,
        checked_via: fetched.checked_via,
        proxy_used: fetched.proxy_used,
    })
}

pub async fn upgrade_fvm_cli(
    _app: &AppHandle,
    request_id: String,
    on_event: Channel<FvmCliUpgradeEvent>,
    cancel_registry: Arc<CancelRegistry>,
) -> Result<FvmCliUpgradeResult, String> {
    let started = Instant::now();
    let previous_version = detect_local_fvm_version().await;
    let fvm_bin = resolve_fvm_binary();
    let plan = detect_fvm_install_plan(&fvm_bin);

    if !plan.can_upgrade {
        return Err(crate::i18n::pick(
            "无法自动升级当前 FVM CLI 安装方式，请前往官方文档手动升级",
            "Cannot automatically upgrade this FVM CLI installation; please upgrade manually",
        )
        .to_string());
    }

    let Some(executable) = plan.executable else {
        return Err(crate::i18n::pick(
            "未找到可用的包管理器可执行文件，请检查环境 PATH",
            "Could not find the required package manager executable; check your PATH",
        )
        .to_string());
    };
    let display_command = plan
        .display_command
        .unwrap_or_else(|| format!("{executable} {}", plan.args.join(" ")));

    let mut cmd = AsyncCommand::new(&executable);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd.args(&plan.args)
        .env("PATH", resolved_path_env())
        .env("NO_COLOR", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    crate::proxy::apply_proxy_to_command(&mut cmd);

    if plan.method == "homebrew" {
        cmd.env("HOMEBREW_NO_COLOR", "1")
            .env("HOMEBREW_NO_ENV_HINTS", "1")
            .env_remove("HOMEBREW_NO_AUTO_UPDATE");
    }

    let cancel_token = cancel_registry.register(&request_id);

    let _ = on_event.send(FvmCliUpgradeEvent {
        request_id: request_id.clone(),
        kind: "started".to_string(),
        line: Some(display_command.clone()),
        exit_code: None,
        duration_ms: None,
        command: Some(display_command.clone()),
        previous_version: previous_version.clone(),
        current_version: None,
    });

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            cancel_registry.remove(&request_id);
            let msg = format!(
                "{}: {e}",
                crate::i18n::pick("启动 FVM CLI 升级进程失败", "Failed to start FVM CLI upgrade process")
            );
            let _ = on_event.send(FvmCliUpgradeEvent {
                request_id: request_id.clone(),
                kind: "error".to_string(),
                line: Some(msg.clone()),
                exit_code: Some(-1),
                duration_ms: Some(started.elapsed().as_millis() as u64),
                command: Some(display_command),
                previous_version,
                current_version: None,
            });
            return Err(msg);
        }
    };

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let req_out = request_id.clone();
    let ch_out = on_event.clone();
    let out_task = tokio::spawn(async move {
        if let Some(s) = stdout {
            let mut reader = BufReader::new(s).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                let _ = ch_out.send(FvmCliUpgradeEvent {
                    request_id: req_out.clone(),
                    kind: "stdout".to_string(),
                    line: Some(strip_ansi_codes(&line)),
                    exit_code: None,
                    duration_ms: None,
                    command: None,
                    previous_version: None,
                    current_version: None,
                });
            }
        }
    });

    let req_err = request_id.clone();
    let ch_err = on_event.clone();
    let err_task = tokio::spawn(async move {
        if let Some(s) = stderr {
            let mut reader = BufReader::new(s).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                let _ = ch_err.send(FvmCliUpgradeEvent {
                    request_id: req_err.clone(),
                    kind: "stderr".to_string(),
                    line: Some(strip_ansi_codes(&line)),
                    exit_code: None,
                    duration_ms: None,
                    command: None,
                    previous_version: None,
                    current_version: None,
                });
            }
        }
    });

    let (cancelled, exit_code) = tokio::select! {
        _ = cancel_token.cancelled() => {
            let _ = child.kill().await;
            let _ = child.wait().await;
            (true, -2)
        }
        status = child.wait() => {
            (false, status.ok().and_then(|s| s.code()).unwrap_or(-1))
        }
    };

    if cancelled {
        let _ = tokio::time::timeout(Duration::from_secs(2), out_task).await;
        let _ = tokio::time::timeout(Duration::from_secs(2), err_task).await;
    } else {
        let _ = out_task.await;
        let _ = err_task.await;
    }

    cancel_registry.remove(&request_id);

    let current_version = if !cancelled && exit_code == 0 {
        let _ = refresh_fvm_binary();
        detect_local_fvm_version().await
    } else {
        previous_version.clone()
    };

    let upgraded = if !cancelled && exit_code == 0 {
        match (&previous_version, &current_version) {
            (Some(prev), Some(curr)) => is_newer_version(prev, curr),
            (None, Some(_)) => true,
            _ => false,
        }
    } else {
        false
    };

    let duration_ms = started.elapsed().as_millis() as u64;
    let _ = on_event.send(FvmCliUpgradeEvent {
        request_id,
        kind: if cancelled { "cancelled" } else { "finished" }.to_string(),
        line: None,
        exit_code: Some(exit_code),
        duration_ms: Some(duration_ms),
        command: Some(display_command.clone()),
        previous_version: previous_version.clone(),
        current_version: current_version.clone(),
    });

    Ok(FvmCliUpgradeResult {
        exit_code,
        cancelled,
        command: display_command,
        install_method: plan.method,
        previous_version,
        current_version,
        upgraded,
        duration_ms,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_fvm_version_output_plain_and_with_update_banner() {
        assert_eq!(parse_fvm_version_output("4.3.2\n"), Some("4.3.2".to_string()));
        assert_eq!(parse_fvm_version_output("v4.3.2\r\n"), Some("4.3.2".to_string()));
        assert_eq!(parse_fvm_version_output("fvm 4.3.2\n"), Some("4.3.2".to_string()));
        let banner = "\x1b[33m╭──────────────────────────────────────────╮\x1b[0m\n\
                      \x1b[33m│ Update available! 4.3.2 -> 4.3.3         │\x1b[0m\n\
                      \x1b[33m╰──────────────────────────────────────────╯\x1b[0m\n\
                      4.3.2\n";
        assert_eq!(parse_fvm_version_output(banner), Some("4.3.2".to_string()));
        assert_eq!(
            parse_fvm_version_output("Update available 4.3.2 → 4.3.3\n4.3.2"),
            Some("4.3.2".to_string())
        );
        assert_eq!(parse_fvm_version_output("not a version"), None);
    }

    #[test]
    fn validates_and_parses_homebrew_receipt_taps() {
        assert!(validate_homebrew_tap("homebrew/core"));
        assert!(validate_homebrew_tap("btwld/fvm"));
        assert!(validate_homebrew_tap("my_org/my.tap-1"));
        assert!(!validate_homebrew_tap("--flag/fvm"));
        assert!(!validate_homebrew_tap("../evil"));
        assert!(!validate_homebrew_tap("owner/repo with space"));
        assert!(!validate_homebrew_tap("noslash"));
        assert!(!validate_homebrew_tap("a/b/c"));

        let core_json = r#"{"source":{"tap":"homebrew/core"}}"#;
        assert_eq!(
            parse_homebrew_receipt_tap(core_json),
            Some("homebrew/core".to_string())
        );
        let custom_json = r#"{"source":{"tap":"btwld/fvm"}}"#;
        assert_eq!(
            parse_homebrew_receipt_tap(custom_json),
            Some("btwld/fvm".to_string())
        );
        let bad_json = r#"{"source":{"tap":"--force/evil"}}"#;
        assert_eq!(parse_homebrew_receipt_tap(bad_json), None);
    }

    #[test]
    fn classifies_install_methods_accurately() {
        // Homebrew core on Apple Silicon
        assert_eq!(
            classify_fvm_install_method(
                "/opt/homebrew/bin/fvm",
                "/opt/homebrew/Cellar/fvm/4.3.2_1/bin/fvm",
                Some("homebrew/core"),
                false
            ),
            (
                "homebrew".to_string(),
                Some("homebrew/core".to_string()),
                Some("fvm".to_string())
            )
        );
        // Homebrew custom tap
        assert_eq!(
            classify_fvm_install_method(
                "/opt/homebrew/bin/fvm",
                "/opt/homebrew/Cellar/fvm/4.3.2/bin/fvm",
                Some("btwld/fvm"),
                false
            ),
            (
                "homebrew".to_string(),
                Some("btwld/fvm".to_string()),
                Some("btwld/fvm/fvm".to_string())
            )
        );
        // Intel Homebrew under /usr/local/bin -> Cellar
        assert_eq!(
            classify_fvm_install_method(
                "/usr/local/bin/fvm",
                "/usr/local/Cellar/fvm/4.3.2/bin/fvm",
                None,
                false
            ),
            (
                "homebrew".to_string(),
                Some("homebrew/core".to_string()),
                Some("fvm".to_string())
            )
        );
        // Standalone v1 symlink in /usr/local/bin -> ~/.fvm_flutter (must NOT be Homebrew)
        assert_eq!(
            classify_fvm_install_method(
                "/usr/local/bin/fvm",
                "/Users/alice/.fvm_flutter/bin/fvm",
                None,
                false
            ),
            ("standalone".to_string(), None, None)
        );
        // Standalone v2 under ~/fvm/bin/fvm
        assert_eq!(
            classify_fvm_install_method(
                "/Users/alice/fvm/bin/fvm",
                "/Users/alice/fvm/bin/fvm",
                None,
                false
            ),
            ("standalone".to_string(), None, None)
        );
        // Pub Global Unix & Windows
        assert_eq!(
            classify_fvm_install_method(
                "/Users/alice/.pub-cache/bin/fvm",
                "/Users/alice/.pub-cache/bin/fvm",
                None,
                false
            ),
            ("pub_global".to_string(), None, None)
        );
        assert_eq!(
            classify_fvm_install_method(
                r"C:\Users\alice\AppData\Local\Pub\Cache\bin\fvm.bat",
                r"C:\Users\alice\AppData\Local\Pub\Cache\bin\fvm.bat",
                None,
                true
            ),
            ("pub_global".to_string(), None, None)
        );
        // Scoop & Chocolatey
        assert_eq!(
            classify_fvm_install_method(
                r"C:\Users\alice\scoop\shims\fvm.exe",
                r"C:\Users\alice\scoop\apps\fvm\current\fvm.exe",
                None,
                true
            ),
            ("scoop".to_string(), None, None)
        );
        assert_eq!(
            classify_fvm_install_method(
                r"C:\ProgramData\chocolatey\bin\fvm.exe",
                r"C:\ProgramData\chocolatey\lib\fvm\tools\fvm.exe",
                None,
                true
            ),
            ("choco".to_string(), None, None)
        );
        // Unknown custom path
        assert_eq!(
            classify_fvm_install_method(
                "/custom/tools/fvm",
                "/custom/tools/fvm",
                None,
                false
            ),
            ("unknown".to_string(), None, None)
        );
    }

    fn spawn_mock_http_server(
        responses: Vec<String>,
    ) -> (u16, std::thread::JoinHandle<()>) {
        use std::io::{Read, Write};
        use std::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock server");
        let port = listener.local_addr().unwrap().port();
        let handle = std::thread::spawn(move || {
            for resp in responses {
                if let Ok((mut stream, _)) = listener.accept() {
                    let mut buf = [0u8; 2048];
                    let _ = stream.read(&mut buf);
                    let _ = stream.write_all(resp.as_bytes());
                    let _ = stream.flush();
                }
            }
        });
        (port, handle)
    }

    #[tokio::test]
    async fn e2e_mock_github_api_detects_fvm_cli_update() {
        let body = r###"{"tag_name":"4.3.3","name":"fvm 4.3.3","body":"* fix: safer cleanup","html_url":"https://github.com/btwld/fvm/releases/tag/4.3.3","published_at":"2026-12-22T02:38:05Z","prerelease":false,"draft":false,"assets":[]}"###;
        let resp = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            body.len(),
            body
        );
        let (port, handle) = spawn_mock_http_server(vec![resp]);
        let base = format!("http://127.0.0.1:{port}");

        let res = check_for_fvm_cli_update_with_endpoints(
            "0.1.4",
            Some("4.3.2".to_string()),
            "/custom/tools/fvm",
            &format!("{base}/releases/latest"),
            &format!("{base}/releases"),
            &format!("{base}/web/latest"),
            &format!("{base}/releases"),
        )
        .await
        .expect("mock FVM CLI API update check should succeed");

        let _ = handle.join();
        assert!(res.has_update);
        assert_eq!(res.current_version.as_deref(), Some("4.3.2"));
        assert_eq!(res.latest_version, "4.3.3");
        assert_eq!(res.tag_name, "4.3.3");
        assert_eq!(res.checked_via, "github-api");
        assert_eq!(res.install_method, "unknown");
        assert!(!res.can_upgrade);
    }

    #[tokio::test]
    async fn e2e_mock_rate_limit_redirect_detects_fvm_cli_update() {
        let rate_limited =
            "HTTP/1.1 429 Too Many Requests\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}"
                .to_string();
        let (port, handle) = {
            use std::io::{Read, Write};
            use std::net::TcpListener;
            let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock server");
            let port = listener.local_addr().unwrap().port();
            let redirect_loc = format!("http://127.0.0.1:{port}/releases/tag/4.4.0");
            let redirect_resp = format!(
                "HTTP/1.1 302 Found\r\nLocation: {redirect_loc}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
            );
            let final_ok =
                "HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_string();
            let responses = vec![rate_limited, redirect_resp, final_ok];
            let h = std::thread::spawn(move || {
                for resp in responses {
                    if let Ok((mut stream, _)) = listener.accept() {
                        let mut buf = [0u8; 2048];
                        let _ = stream.read(&mut buf);
                        let _ = stream.write_all(resp.as_bytes());
                        let _ = stream.flush();
                    }
                }
            });
            (port, h)
        };

        let base = format!("http://127.0.0.1:{port}");
        let res = check_for_fvm_cli_update_with_endpoints(
            "0.1.4",
            Some("4.3.2".to_string()),
            "/Users/alice/.pub-cache/bin/fvm",
            &format!("{base}/api/latest"),
            &format!("{base}/api/releases"),
            &format!("{base}/releases/latest"),
            &format!("{base}/releases"),
        )
        .await
        .expect("mock FVM CLI redirect fallback should succeed");

        let _ = handle.join();
        assert!(res.has_update);
        assert_eq!(res.latest_version, "4.4.0");
        assert_eq!(res.checked_via, "github-redirect");
        assert_eq!(res.install_method, "pub_global");
    }
}
