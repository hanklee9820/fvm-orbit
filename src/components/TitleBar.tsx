import {
  ArrowUpCircle,
  Languages,
  Monitor,
  Moon,
  PanelTop,
  RefreshCw,
  Search,
  Settings,
  Sun,
} from "lucide-react";
import { BrandLogo } from "./BrandLogo";
import { useI18n } from "../i18n/useI18n";
import {
  getProxyDisplaySummary,
  hasVisibleAppUpdate,
  hasVisibleFvmCliUpdate,
  useFvmStore,
} from "../store/useFvmStore";
import { isTauriRuntime } from "../services/fvmBridge";
import type { ThemeMode } from "../types/fvm";

export function TitleBar() {
  const { locale, setLanguage, t } = useI18n();
  const {
    snapshot,
    theme,
    loading,
    setTheme,
    setCmdkOpen,
    menubarOpen,
    setMenubarOpen,
    settingsOpen,
    openSettings,
    proxySettings,
    systemProxyInfo,
    updateResult,
    skippedUpdateVersion,
    fvmCliUpdateResult,
    skippedFvmCliVersion,
    refreshAll,
  } = useFvmStore();

  const hasUpdate = hasVisibleAppUpdate(updateResult, skippedUpdateVersion);
  const hasCliUpdate = hasVisibleFvmCliUpdate(fvmCliUpdateResult, skippedFvmCliVersion);
  const hasAnyUpdate = hasUpdate || hasCliUpdate;

  const fvmVer = snapshot?.context.fvmVersion ?? "4.3.2";
  const osRaw = (snapshot?.context.osLabel ?? "").toLowerCase();
  const isMac =
    osRaw === "macos" ||
    (!osRaw && typeof navigator !== "undefined" && /mac/i.test(navigator.userAgent));
  const osDisplay =
    osRaw === "windows"
      ? "Windows"
      : osRaw === "linux"
        ? "Linux"
        : isMac
          ? "macOS"
          : (snapshot?.context.osLabel ?? "macOS");
  const archDisplay =
    snapshot?.context.archLabel === "aarch64"
      ? "arm64"
      : (snapshot?.context.archLabel ?? "");
  const archLabel = `${osDisplay} ${archDisplay}`.trim();
  const inTauri = isTauriRuntime();
  const proxySummary = getProxyDisplaySummary(proxySettings, systemProxyInfo, locale);
  const proxyDotClass =
    proxySummary.tone === "active"
      ? "bg-[var(--success)]"
      : proxySummary.tone === "warning"
        ? "bg-[var(--warning)]"
        : "bg-[var(--muted-foreground)]";

  const themeOrder: ThemeMode[] = ["system", "light", "dark"];
  const themeMeta: Record<ThemeMode, { label: string; Icon: typeof Sun }> = {
    system: { label: t("titleBar.themeSystem"), Icon: Monitor },
    light: { label: t("titleBar.themeLight"), Icon: Sun },
    dark: { label: t("titleBar.themeDark"), Icon: Moon },
  };
  const nextTheme = themeOrder[(themeOrder.indexOf(theme) + 1) % themeOrder.length];
  const CurrentThemeIcon = themeMeta[theme].Icon;

  const nextLocale = locale === "zh" ? "en" : "zh";
  const currentLangLabel =
    locale === "zh" ? t("common.langNameZh") : t("common.langNameEn");
  const nextLangLabel =
    nextLocale === "zh" ? t("common.langNameZh") : t("common.langNameEn");

  return (
    <header
      data-tauri-drag-region
      className="h-13 shrink-0 px-4 flex items-center justify-between gap-3 bg-[var(--sidebar)] border-b border-[var(--border)] select-none"
    >
      {/* Left: leave breathing room for native macOS Overlay traffic lights */}
      <div
        data-tauri-drag-region
        className={`flex items-center gap-2 min-w-0 ${inTauri && isMac ? "pl-16" : ""}`}
      >
        <BrandLogo className="w-6 h-6 shrink-0" />

        <div data-tauri-drag-region className="flex items-center gap-2 min-w-0">
          <span className="font-semibold text-sm tracking-tight whitespace-nowrap shrink-0">
            FVM Orbit
          </span>
          <button
            type="button"
            onClick={() => openSettings("updates")}
            title={
              hasCliUpdate && fvmCliUpdateResult
                ? t("titleBar.cliBadgeUpdateTooltip", {
                    current: fvmVer,
                    latest: fvmCliUpdateResult.latestVersion,
                  })
                : t("titleBar.cliBadgeTooltip", { version: fvmVer })
            }
            className="inline-flex items-center gap-1.5 text-xs px-1.5 py-0.5 rounded bg-[var(--secondary)] hover:bg-[var(--card)] border border-transparent hover:border-[var(--primary)]/50 text-[var(--secondary-foreground)] font-mono whitespace-nowrap shrink-0 transition cursor-pointer"
          >
            <span>CLI {fvmVer}</span>
            {hasCliUpdate && (
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--primary)] pulse-dot shrink-0" />
            )}
          </button>
          <span className="hidden lg:inline-flex items-center text-xs px-2 py-0.5 rounded-full bg-[var(--card)] border border-[var(--border)] text-[var(--muted-foreground)] font-mono whitespace-nowrap shrink-0">
            {archLabel}
          </span>
        </div>
      </div>

      {/* Center: Command Palette Trigger */}
      <button
        type="button"
        onClick={() => setCmdkOpen(true)}
        className="hidden md:flex items-center justify-between gap-4 w-72 px-3 py-1.5 rounded-lg bg-[var(--card)] border border-[var(--border)] hover:border-[var(--primary)] transition text-xs text-[var(--muted-foreground)] cursor-pointer"
      >
        <span className="flex items-center gap-2 truncate">
          <Search className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{t("titleBar.searchPlaceholder")}</span>
        </span>
        <kbd className="px-1.5 py-0.5 rounded bg-[var(--secondary)] text-[var(--secondary-foreground)] font-mono text-xs shrink-0">
          {isMac ? "⌘K" : "Ctrl+K"}
        </kbd>
      </button>

      {/* Right: Update Pill + Proxy Pill + Refresh + Language + Theme + Settings + Quick Switch Popover */}
      <div className="flex items-center gap-2 shrink-0">
        {hasUpdate && updateResult ? (
          <button
            type="button"
            onClick={() => openSettings("updates")}
            title={
              hasCliUpdate && fvmCliUpdateResult
                ? t("titleBar.updatesBothAvailableTooltip", {
                    appVersion: updateResult.latestVersion,
                    cliVersion: fvmCliUpdateResult.latestVersion,
                  })
                : t("titleBar.updateAvailableTooltip", { version: updateResult.latestVersion })
            }
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--primary)]/14 border border-[var(--primary)]/50 hover:bg-[var(--primary)]/20 text-xs font-semibold text-[var(--primary)] transition cursor-pointer"
          >
            <ArrowUpCircle className="w-3.5 h-3.5 shrink-0" />
            <span className="font-mono truncate">
              {t("titleBar.updateAvailableBadge", { version: updateResult.latestVersion })}
            </span>
          </button>
        ) : hasCliUpdate && fvmCliUpdateResult ? (
          <button
            type="button"
            onClick={() => openSettings("updates")}
            title={t("titleBar.cliUpdateAvailableTooltip", {
              version: fvmCliUpdateResult.latestVersion,
            })}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--primary)]/14 border border-[var(--primary)]/50 hover:bg-[var(--primary)]/20 text-xs font-semibold text-[var(--primary)] transition cursor-pointer"
          >
            <ArrowUpCircle className="w-3.5 h-3.5 shrink-0" />
            <span className="font-mono truncate">
              {t("titleBar.cliUpdateAvailableBadge", {
                version: fvmCliUpdateResult.latestVersion,
              })}
            </span>
          </button>
        ) : null}

        <button
          type="button"
          onClick={() => openSettings("proxy")}
          title={t("titleBar.proxyTooltip", { status: proxySummary.statusLabel })}
          className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--card)] border border-[var(--border)] hover:border-[var(--primary)] text-xs font-medium text-[var(--foreground)] transition cursor-pointer"
        >
          <span className={`w-2 h-2 rounded-full shrink-0 ${proxyDotClass}`} />
          <span className="max-w-[132px] truncate">{proxySummary.titleLabel}</span>
        </button>

        <button
          type="button"
          onClick={() => void refreshAll()}
          disabled={loading}
          title={t("titleBar.refreshTooltip")}
          className="p-1.5 rounded-lg bg-[var(--card)] border border-[var(--border)] hover:border-[var(--primary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>

        <button
          type="button"
          onClick={() => void setLanguage(nextLocale)}
          title={t("titleBar.languageTooltip", {
            current: currentLangLabel,
            next: nextLangLabel,
          })}
          aria-label={t("titleBar.languageAria")}
          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[var(--card)] border border-[var(--border)] hover:border-[var(--primary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] text-xs font-mono transition cursor-pointer"
        >
          <Languages className="w-3.5 h-3.5 shrink-0" />
          <span>{locale === "zh" ? "中" : "EN"}</span>
        </button>

        <button
          type="button"
          onClick={() => setTheme(nextTheme)}
          title={t("titleBar.themeTooltip", {
            current: themeMeta[theme].label,
            next: themeMeta[nextTheme].label,
          })}
          aria-label={t("titleBar.themeAria", { current: themeMeta[theme].label })}
          className="p-1.5 rounded-lg bg-[var(--card)] border border-[var(--border)] hover:border-[var(--primary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition cursor-pointer"
        >
          <CurrentThemeIcon className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => openSettings()}
          title={t("titleBar.settingsTooltip")}
          aria-label={t("titleBar.settingsAria")}
          className={`relative p-1.5 rounded-lg border transition cursor-pointer ${
            settingsOpen
              ? "bg-[var(--primary)] text-[var(--primary-foreground)] border-[var(--primary)]"
              : "bg-[var(--card)] border-[var(--border)] hover:border-[var(--primary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
          }`}
        >
          <Settings className="w-3.5 h-3.5" />
          {hasAnyUpdate && !settingsOpen && (
            <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[var(--primary)] ring-2 ring-[var(--sidebar)] pulse-dot" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setMenubarOpen(!menubarOpen)}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition cursor-pointer ${
            menubarOpen
              ? "bg-[var(--primary)] text-[var(--primary-foreground)] border-[var(--primary)]"
              : "bg-[var(--card)] border-[var(--border)] hover:border-[var(--primary)] text-[var(--foreground)]"
          }`}
          title={t("titleBar.quickSwitchTooltip")}
        >
          <PanelTop className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{t("titleBar.quickSwitch")}</span>
        </button>
      </div>
    </header>
  );
}
