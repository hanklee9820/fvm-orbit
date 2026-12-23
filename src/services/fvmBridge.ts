import { Channel, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { revealItemInDir, openUrl } from "@tauri-apps/plugin-opener";
import type {
  AppVersionInfo,
  CliStreamEvent,
  DoctorOutput,
  FvmCliUpdateCheckResult,
  FvmCliUpgradeEvent,
  FvmCliUpgradeResult,
  LanguagePreference,
  LanguageState,
  ProxySettings,
  ProxyTestResult,
  ReleasesResponse,
  SpawnStreamEvent,
  SpawnTaskRequest,
  SystemProxyInfo,
  UpdateCheckResult,
  UpdateDownloadEvent,
  WorkspaceSnapshot,
} from "../types/fvm";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function fetchWorkspaceSnapshot(
  extraProjects: string[] = []
): Promise<WorkspaceSnapshot> {
  return invoke<WorkspaceSnapshot>("get_workspace_snapshot", {
    extraProjects,
  });
}

export async function fetchReleases(
  limit?: number,
  channel?: string
): Promise<ReleasesResponse> {
  return invoke<ReleasesResponse>("get_releases", {
    limit: limit ?? 60,
    channel: channel && channel !== "all" ? channel : null,
  });
}

export async function streamFvmCommand(
  requestId: string,
  args: string[],
  cwd: string | undefined,
  onEvent: (evt: CliStreamEvent) => void
): Promise<number> {
  const channel = new Channel<CliStreamEvent>();
  channel.onmessage = onEvent;
  return invoke<number>("run_fvm_stream", {
    requestId,
    args,
    cwd: cwd ?? null,
    onEvent: channel,
  });
}

export async function cancelFvmRequest(requestId: string): Promise<boolean> {
  return invoke<boolean>("cancel_fvm_request", { requestId });
}

export async function executeSpawnMatrix(
  requestId: string,
  cwd: string | undefined,
  tasks: SpawnTaskRequest[],
  onEvent: (evt: SpawnStreamEvent) => void
): Promise<void> {
  const channel = new Channel<SpawnStreamEvent>();
  channel.onmessage = onEvent;
  return invoke<void>("execute_spawn_matrix", {
    requestId,
    cwd: cwd ?? null,
    tasks,
    onEvent: channel,
  });
}

export async function fetchDoctorReport(cwd?: string): Promise<DoctorOutput> {
  return invoke<DoctorOutput>("get_doctor_report", { cwd: cwd ?? null });
}

export async function applyZshrcPathFix(): Promise<string> {
  return invoke<string>("fix_zshrc_path");
}

export async function applyNativeAppIcon(effectiveStyle: "dark" | "light"): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<string>("set_app_icon", { style: effectiveStyle });
}

export async function fetchProxySettings(): Promise<ProxySettings> {
  return invoke<ProxySettings>("get_proxy_settings");
}

export async function saveProxySettings(settings: ProxySettings): Promise<ProxySettings> {
  return invoke<ProxySettings>("set_proxy_settings", { settings });
}

export async function detectSystemProxy(): Promise<SystemProxyInfo> {
  return invoke<SystemProxyInfo>("detect_system_proxy");
}

export async function testProxyConnectivity(
  settings: ProxySettings,
  targetUrl?: string
): Promise<ProxyTestResult> {
  return invoke<ProxyTestResult>("test_proxy_connectivity", {
    settings,
    targetUrl: targetUrl ?? null,
  });
}

export async function fetchAppLanguage(): Promise<LanguageState> {
  return invoke<LanguageState>("get_app_language");
}

export async function saveAppLanguage(language: LanguagePreference): Promise<LanguageState> {
  return invoke<LanguageState>("set_app_language", { language });
}

export async function fetchAppVersion(): Promise<AppVersionInfo> {
  return invoke<AppVersionInfo>("get_app_version");
}

export async function checkForAppUpdates(): Promise<UpdateCheckResult> {
  return invoke<UpdateCheckResult>("check_for_updates");
}

export async function downloadUpdateAsset(
  requestId: string,
  assetName: string,
  downloadUrl: string,
  totalBytes: number,
  onEvent: (evt: UpdateDownloadEvent) => void
): Promise<string | null> {
  const channel = new Channel<UpdateDownloadEvent>();
  channel.onmessage = onEvent;
  return invoke<string | null>("download_update_asset", {
    requestId,
    assetName,
    downloadUrl,
    totalBytes,
    onEvent: channel,
  });
}

export async function cancelUpdateDownload(requestId: string): Promise<boolean> {
  return invoke<boolean>("cancel_update_download", { requestId });
}

export async function openDownloadedUpdate(path: string): Promise<void> {
  return invoke<void>("open_downloaded_update", { path });
}

export async function checkForFvmCliUpdate(): Promise<FvmCliUpdateCheckResult> {
  return invoke<FvmCliUpdateCheckResult>("check_fvm_cli_update");
}

export async function upgradeFvmCli(
  requestId: string,
  onEvent: (evt: FvmCliUpgradeEvent) => void
): Promise<FvmCliUpgradeResult> {
  const channel = new Channel<FvmCliUpgradeEvent>();
  channel.onmessage = onEvent;
  return invoke<FvmCliUpgradeResult>("upgrade_fvm_cli", {
    requestId,
    onEvent: channel,
  });
}

export async function cancelFvmCliUpgrade(requestId: string): Promise<boolean> {
  return invoke<boolean>("cancel_fvm_cli_upgrade", { requestId });
}

export async function pickDirectoryDialog(title: string): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const selected = await openDialog({
    directory: true,
    multiple: false,
    title,
  });
  if (typeof selected === "string") return selected;
  return null;
}

export async function revealPathInFinder(path: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await revealItemInDir(path);
}

export async function openExternalUrl(url: string): Promise<void> {
  if (!isTauriRuntime()) {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  await openUrl(url);
}

export async function subscribeNativeEvents(handlers: {
  onFsChanged: () => void;
  onNavigate: (tab: string) => void;
  onRefresh: () => void;
  onTraySetGlobal: (version: string) => void;
  onOpenAbout: () => void;
  onOpenSettings: () => void;
  onCheckUpdates: () => void;
}): Promise<UnlistenFn[]> {
  if (!isTauriRuntime()) return [];
  return Promise.all([
    listen("fvm://fs-changed", () => handlers.onFsChanged()),
    listen<string>("fvm://navigate", (e) => handlers.onNavigate(e.payload)),
    listen("fvm://refresh", () => handlers.onRefresh()),
    listen<string>("fvm://tray-set-global", (e) => handlers.onTraySetGlobal(e.payload)),
    listen("fvm://open-about", () => handlers.onOpenAbout()),
    listen("fvm://open-settings", () => handlers.onOpenSettings()),
    listen("fvm://check-updates", () => handlers.onCheckUpdates()),
  ]);
}
