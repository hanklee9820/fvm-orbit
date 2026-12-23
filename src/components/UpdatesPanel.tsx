import {
  AlertCircle,
  ArrowUpCircle,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  Globe,
  Info,
  Loader2,
  PackageCheck,
  RefreshCw,
  Square,
  Terminal,
  X,
} from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { useI18n } from "../i18n/useI18n";
import { openExternalUrl, revealPathInFinder } from "../services/fvmBridge";
import {
  FALLBACK_APP_VERSION,
  formatBytes,
  resolveEffectiveAppIcon,
  useFvmStore,
} from "../store/useFvmStore";

const DEFAULT_REPO_URL = "https://github.com/hanklee9820/fvm-orbit";
const DEFAULT_RELEASES_URL = "https://github.com/hanklee9820/fvm-orbit/releases";
const FVM_CLI_RELEASES_URL = "https://github.com/btwld/fvm/releases";
const FVM_INSTALL_DOCS_URL = "https://fvm.app/documentation/getting-started/installation";

function formatPublishedDate(iso: string | null, locale: "zh" | "en"): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso.slice(0, 10);
  try {
    return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(parsed);
  } catch {
    return iso.slice(0, 10);
  }
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={key++} className="font-semibold text-[var(--foreground)]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={key++}
          className="px-1 py-0.5 rounded bg-[var(--secondary)] text-[var(--code-foreground)] font-mono text-[11px]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("[")) {
      const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(token);
      if (linkMatch) {
        const [, label, href] = linkMatch;
        nodes.push(
          <button
            key={key++}
            type="button"
            onClick={() => void openExternalUrl(href)}
            className="text-[var(--link)] hover:underline cursor-pointer inline"
          >
            {label}
          </button>
        );
      } else {
        nodes.push(token);
      }
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function ReleaseNotesBlock({ notes }: { notes: string }) {
  const lines = notes.replace(/\r\n/g, "\n").split("\n");
  return (
    <div className="space-y-1.5 text-xs text-[var(--muted-foreground)] leading-relaxed">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return null;
        if (line.startsWith("### ")) {
          return (
            <div key={idx} className="pt-1 font-semibold text-[var(--foreground)]">
              {renderInlineMarkdown(line.slice(4))}
            </div>
          );
        }
        if (line.startsWith("## ") || line.startsWith("# ")) {
          const title = line.replace(/^#{1,2}\s+/, "");
          return (
            <div key={idx} className="pt-1 text-xs font-semibold text-[var(--foreground)]">
              {renderInlineMarkdown(title)}
            </div>
          );
        }
        if (line.startsWith("- ") || line.startsWith("* ")) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="mt-1.5 w-1 h-1 rounded-full bg-[var(--primary)] shrink-0" />
              <span className="min-w-0 break-words">{renderInlineMarkdown(line.slice(2))}</span>
            </div>
          );
        }
        return (
          <p key={idx} className="break-words">
            {renderInlineMarkdown(line)}
          </p>
        );
      })}
    </div>
  );
}

export function UpdatesPanel() {
  const { locale, t } = useI18n();
  const {
    appVersionInfo,
    snapshot,
    theme,
    appIconStyle,
    autoCheckUpdates,
    skippedUpdateVersion,
    checkingUpdates,
    updateResult,
    updateError,
    updateCheckedAt,
    updateDownload,
    skippedFvmCliVersion,
    checkingFvmCliUpdate,
    fvmCliUpdateResult,
    fvmCliUpdateError,
    fvmCliUpdateCheckedAt,
    fvmCliUpgrade,
    setAutoCheckUpdates,
    skipUpdateVersion,
    skipFvmCliVersion,
    checkForUpdates,
    checkForFvmCliUpdate,
    upgradeFvmCli,
    cancelFvmCliUpgrade,
    downloadRecommendedUpdate,
    cancelUpdateDownload,
    openDownloadedInstaller,
    openAbout,
    setSettingsTab,
    pushToast,
  } = useFvmStore();

  const cliLogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (fvmCliUpgrade.status === "upgrading" && cliLogRef.current) {
      cliLogRef.current.scrollTop = cliLogRef.current.scrollHeight;
    }
  }, [fvmCliUpgrade.lines, fvmCliUpgrade.status]);

  const effectiveIcon = resolveEffectiveAppIcon(appIconStyle, theme);
  const currentVersion =
    appVersionInfo?.version ?? updateResult?.currentVersion ?? FALLBACK_APP_VERSION;
  const osRaw = (appVersionInfo?.os ?? snapshot?.context.osLabel ?? "").toLowerCase();
  const osDisplay =
    osRaw === "windows" ? "Windows" : osRaw === "linux" ? "Linux" : "macOS";
  const archRaw = appVersionInfo?.arch ?? snapshot?.context.archLabel ?? "";
  const archDisplay = archRaw === "aarch64" ? "arm64" : archRaw;
  const platformLabel = `${osDisplay} ${archDisplay}`.trim();
  const repoUrl = appVersionInfo?.repoUrl ?? DEFAULT_REPO_URL;
  const releasesUrl = updateResult?.releaseUrl ?? appVersionInfo?.releasesUrl ?? DEFAULT_RELEASES_URL;

  const isSkippedLatest = Boolean(
    updateResult?.hasUpdate &&
      skippedUpdateVersion &&
      updateResult.latestVersion === skippedUpdateVersion
  );

  const isSkippedCliLatest = Boolean(
    fvmCliUpdateResult?.hasUpdate &&
      skippedFvmCliVersion &&
      fvmCliUpdateResult.latestVersion === skippedFvmCliVersion
  );

  const publishedDate = formatPublishedDate(updateResult?.publishedAt ?? null, locale);
  const cliPublishedDate = formatPublishedDate(fvmCliUpdateResult?.publishedAt ?? null, locale);
  const anyChecking = checkingUpdates || checkingFvmCliUpdate;

  const cliCurrentVersion =
    fvmCliUpdateResult?.currentVersion ?? snapshot?.context.fvmVersion ?? null;
  const cliBinPath = fvmCliUpdateResult?.fvmBin ?? snapshot?.context.fvmBin ?? null;
  const cliReleasesUrl = fvmCliUpdateResult?.releaseUrl ?? FVM_CLI_RELEASES_URL;

  const installMethodLabel = (() => {
    if (!fvmCliUpdateResult) return null;
    const m = fvmCliUpdateResult.installMethod;
    const base =
      m === "homebrew"
        ? t("settings.updates.fvmCli.methodHomebrew")
        : m === "pub_global"
          ? t("settings.updates.fvmCli.methodPubGlobal")
          : m === "scoop"
            ? t("settings.updates.fvmCli.methodScoop")
            : m === "choco"
              ? t("settings.updates.fvmCli.methodChoco")
              : m === "standalone"
                ? t("settings.updates.fvmCli.methodStandalone")
                : t("settings.updates.fvmCli.methodUnknown");
    return fvmCliUpdateResult.installMethodDetail
      ? `${base} · ${fvmCliUpdateResult.installMethodDetail}`
      : base;
  })();

  const handleCopyCommand = (cmd: string) => {
    void navigator.clipboard?.writeText(cmd);
    pushToast(t("common.copied", { text: cmd }), "info");
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-0.5 min-w-0 flex-1">
          <h3 className="text-sm font-semibold">{t("settings.updates.heading")}</h3>
          <p className="text-xs text-[var(--muted-foreground)] leading-relaxed">
            {t("settings.updates.subtitle")}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => openAbout()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--secondary)] text-[var(--secondary-foreground)] hover:opacity-90 text-xs font-medium transition cursor-pointer shrink-0"
          >
            <Info className="w-3 h-3" />
            <span>{t("settings.updates.openAboutBtn")}</span>
          </button>
          <button
            type="button"
            onClick={() => void openExternalUrl(repoUrl)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--secondary)] text-[var(--secondary-foreground)] hover:opacity-90 text-xs font-medium transition cursor-pointer shrink-0"
          >
            <span>{t("settings.updates.openRepoBtn")}</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* App Identity & Manual Check Card */}
      <div className="p-3.5 rounded-xl bg-[var(--background)] border border-[var(--border)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <img
            src={effectiveIcon === "light" ? "/icons/app-icon-light.png" : "/icons/app-icon-dark.png"}
            alt="FVM Orbit"
            className="w-10 h-10 rounded-xl object-contain shrink-0"
          />
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-semibold whitespace-nowrap">FVM Orbit</span>
              <span className="px-1.5 py-0.5 rounded-md bg-[var(--secondary)] text-[var(--secondary-foreground)] font-mono text-xs font-semibold whitespace-nowrap">
                v{currentVersion}
              </span>
              {platformLabel && (
                <span className="px-2 py-0.5 rounded-full bg-[var(--card)] border border-[var(--border)] text-[var(--muted-foreground)] font-mono text-[11px] whitespace-nowrap">
                  {platformLabel}
                </span>
              )}
            </div>
            <div className="text-xs text-[var(--muted-foreground)] truncate">
              {updateCheckedAt
                ? t("settings.updates.lastChecked", { time: updateCheckedAt })
                : t("settings.updates.notCheckedYet")}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void checkForUpdates({ manual: true })}
          disabled={anyChecking}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 text-xs font-semibold transition cursor-pointer disabled:opacity-60 shrink-0 whitespace-nowrap"
        >
          {anyChecking ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          <span>
            {anyChecking
              ? t("settings.updates.checkingBtn")
              : t("settings.updates.checkNowBtn")}
          </span>
        </button>
      </div>

      {/* Auto-Check Preference */}
      <div className="p-3.5 rounded-xl bg-[var(--background)] border border-[var(--border)] flex items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="text-xs font-semibold">{t("settings.updates.autoCheckTitle")}</div>
          <p className="text-xs text-[var(--muted-foreground)] leading-relaxed">
            {t("settings.updates.autoCheckDesc")}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={autoCheckUpdates}
          onClick={() => setAutoCheckUpdates(!autoCheckUpdates)}
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
            autoCheckUpdates ? "bg-[var(--primary)]" : "bg-[var(--secondary)]"
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
              autoCheckUpdates ? "translate-x-[18px]" : "translate-x-[3px]"
            }`}
          />
        </button>
      </div>

      {/* Dynamic Update Result / Progress / Error Panel */}
      {checkingUpdates ? (
        <div className="p-4 rounded-xl bg-[var(--background)] border border-[var(--border)] flex items-center gap-3 text-xs text-[var(--muted-foreground)]">
          <Loader2 className="w-4 h-4 animate-spin text-[var(--primary)] shrink-0" />
          <span>{t("settings.updates.checkingHint")}</span>
        </div>
      ) : updateError ? (
        <div className="p-4 rounded-xl bg-[var(--error)]/10 border border-[var(--error)]/35 space-y-3 text-xs">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-[var(--error)] shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <div className="font-semibold text-[var(--error)]">
                {t("settings.updates.errorTitle")}
              </div>
              <p className="text-[var(--foreground)]/85 break-words font-mono text-[11px]">
                {updateError}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => void checkForUpdates({ manual: true })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--error)] text-white font-medium hover:opacity-90 transition cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>{t("settings.updates.retryBtn")}</span>
            </button>
            <button
              type="button"
              onClick={() => setSettingsTab("proxy")}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--card)] border border-[var(--border)] text-[var(--foreground)] hover:border-[var(--primary)] font-medium transition cursor-pointer"
            >
              <Globe className="w-3 h-3" />
              <span>{t("settings.updates.openProxyBtn")}</span>
            </button>
          </div>
        </div>
      ) : updateResult?.hasUpdate ? (
        <div className="p-4 rounded-xl bg-[var(--primary)]/8 border border-[var(--primary)]/45 space-y-3.5 text-xs">
          {/* New Version Header */}
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <ArrowUpCircle className="w-4 h-4 text-[var(--primary)] shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-[var(--foreground)]">
                    {t("settings.updates.newVersionTitle", {
                      version: updateResult.latestVersion,
                    })}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-[var(--primary)] text-[var(--primary-foreground)] font-mono text-[11px] font-semibold">
                    {t("settings.updates.versionDelta", {
                      current: updateResult.currentVersion,
                      latest: updateResult.latestVersion,
                    })}
                  </span>
                  {updateResult.prerelease && (
                    <span className="px-2 py-0.5 rounded-md bg-[var(--warning)]/15 text-[var(--warning)] text-[11px] font-medium">
                      {t("settings.updates.prereleaseBadge")}
                    </span>
                  )}
                </div>
                {publishedDate && (
                  <div className="text-[var(--muted-foreground)]">
                    {t("settings.updates.publishedAt", { date: publishedDate })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {isSkippedLatest && (
            <div className="px-3 py-2 rounded-lg bg-[var(--warning)]/12 border border-[var(--warning)]/35 text-[var(--warning)] flex flex-wrap items-center justify-between gap-2">
              <span>
                {t("settings.updates.skippedNotice", { version: updateResult.latestVersion })}
              </span>
              <button
                type="button"
                onClick={() => skipUpdateVersion(null)}
                className="underline font-semibold cursor-pointer shrink-0"
              >
                {t("settings.updates.unskipBtn")}
              </button>
            </div>
          )}

          {/* Release Notes */}
          <div className="space-y-1.5">
            <div className="font-medium text-[var(--muted-foreground)]">
              {t("settings.updates.releaseNotesHeading")}
            </div>
            <div className="p-3 rounded-xl bg-[var(--card)] border border-[var(--border)] max-h-40 overflow-y-auto scroll-thin">
              {updateResult.releaseNotes ? (
                <ReleaseNotesBlock notes={updateResult.releaseNotes} />
              ) : (
                <p className="text-[var(--muted-foreground)]">
                  {t("settings.updates.noReleaseNotes")}
                </p>
              )}
            </div>
          </div>

          {/* Matched Installer Download Card */}
          {updateResult.recommendedAsset && (
            <div className="p-3 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <div className="text-[11px] text-[var(--muted-foreground)]">
                    {t("settings.updates.recommendedAssetLabel")}
                  </div>
                  <div className="font-mono font-semibold text-[var(--foreground)] truncate">
                    {updateResult.recommendedAsset.name}
                  </div>
                </div>
                {updateResult.recommendedAsset.sizeBytes > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-[var(--secondary)] text-[var(--secondary-foreground)] font-mono tabular-nums text-[11px] shrink-0">
                    {formatBytes(updateResult.recommendedAsset.sizeBytes)}
                  </span>
                )}
              </div>

              {updateDownload.status === "downloading" ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-[var(--muted-foreground)] truncate">
                      {t("settings.updates.downloadingLabel", {
                        name: updateDownload.assetName ?? updateResult.recommendedAsset.name,
                      })}
                    </span>
                    <span className="font-mono tabular-nums font-medium shrink-0">
                      {formatBytes(updateDownload.downloadedBytes)}
                      {updateDownload.totalBytes > 0
                        ? ` / ${formatBytes(updateDownload.totalBytes)}`
                        : ""}
                      {updateDownload.percent !== null ? ` · ${updateDownload.percent}%` : ""}
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[var(--secondary)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--primary)] transition-all duration-200"
                      style={{ width: `${updateDownload.percent ?? 25}%` }}
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => void cancelUpdateDownload()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--secondary)] text-[var(--secondary-foreground)] hover:opacity-90 font-medium cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                      <span>{t("settings.updates.cancelDownloadBtn")}</span>
                    </button>
                  </div>
                </div>
              ) : updateDownload.status === "downloaded" && updateDownload.savedPath ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-[var(--success)] font-medium">
                    <PackageCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>{t("settings.updates.downloadedReadyTitle")}</span>
                  </div>
                  <div className="font-mono text-[11px] text-[var(--muted-foreground)] truncate select-text">
                    {updateDownload.savedPath}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => void openDownloadedInstaller()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--success)] text-white font-semibold hover:opacity-90 transition cursor-pointer"
                    >
                      <PackageCheck className="w-3.5 h-3.5" />
                      <span>{t("settings.updates.openInstallerBtn")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void revealPathInFinder(updateDownload.savedPath!)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--secondary)] text-[var(--secondary-foreground)] hover:opacity-90 font-medium transition cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>{t("settings.updates.revealInFinderBtn")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void downloadRecommendedUpdate()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>{t("settings.updates.redownloadBtn")}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {updateDownload.status === "error" && updateDownload.error && (
                    <div className="text-[var(--error)] font-mono text-[11px] break-words">
                      {updateDownload.error}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => void downloadRecommendedUpdate()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 font-semibold transition cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{t("settings.updates.downloadBtn")}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Footer Action Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void openExternalUrl(releasesUrl)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition cursor-pointer ${
                  updateResult.recommendedAsset
                    ? "bg-[var(--card)] border border-[var(--border)] hover:border-[var(--primary)] text-[var(--foreground)] font-medium"
                    : "bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 font-semibold"
                }`}
              >
                <span>{t("settings.updates.openGithubBtn")}</span>
                <ExternalLink className="w-3 h-3" />
              </button>
              {!isSkippedLatest && (
                <button
                  type="button"
                  onClick={() => skipUpdateVersion(updateResult.latestVersion)}
                  className="px-2.5 py-1.5 rounded-lg text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--card)] transition cursor-pointer"
                >
                  {t("settings.updates.skipVersionBtn")}
                </button>
              )}
            </div>
          </div>

          {/* Route / Fallback Metadata */}
          <div className="pt-2 border-t border-[var(--border)]/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--muted-foreground)]">
            <span>
              {updateResult.proxyUsed
                ? t("settings.updates.viaProxyNote", { proxy: updateResult.proxyUsed })
                : t("settings.updates.viaDirectNote")}
            </span>
            {updateResult.checkedVia === "github-redirect" && (
              <span>{t("settings.updates.redirectFallbackNote")}</span>
            )}
          </div>
        </div>
      ) : updateResult ? (
        <div className="p-4 rounded-xl bg-[var(--success)]/10 border border-[var(--success)]/35 space-y-2.5 text-xs">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[var(--success)] shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-semibold text-[var(--success)]">
                  {t("settings.updates.upToDateTitle")}
                </div>
                <p className="text-[var(--foreground)]/85 leading-relaxed">
                  {updateResult.checkedVia === "no-release"
                    ? t("settings.updates.noReleaseDesc", {
                        version: updateResult.currentVersion,
                      })
                    : t("settings.updates.upToDateDesc", {
                        version: updateResult.currentVersion,
                      })}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void openExternalUrl(releasesUrl)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--card)] border border-[var(--border)] hover:border-[var(--primary)] text-[var(--foreground)] font-medium transition cursor-pointer shrink-0"
            >
              <span>{t("settings.updates.openGithubBtn")}</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>
          <div className="pt-2 border-t border-[var(--border)]/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--muted-foreground)]">
            <span>
              {updateResult.proxyUsed
                ? t("settings.updates.viaProxyNote", { proxy: updateResult.proxyUsed })
                : t("settings.updates.viaDirectNote")}
            </span>
            {publishedDate && (
              <span>{t("settings.updates.publishedAt", { date: publishedDate })}</span>
            )}
          </div>
        </div>
      ) : (
        <div className="p-4 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--muted-foreground)] leading-relaxed">
          {t("settings.updates.idleHint")}
        </div>
      )}

      {/* Divider */}
      <div className="pt-1 border-t border-[var(--border)]/70" />

      {/* FVM CLI Identity & Upgrade Section */}
      <div className="space-y-3">
        <div className="p-3.5 rounded-xl bg-[var(--background)] border border-[var(--border)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <span className="w-9 h-9 rounded-xl bg-[var(--secondary)] border border-[var(--border)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <Terminal className="w-4 h-4" />
            </span>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-semibold whitespace-nowrap">
                  {t("settings.updates.fvmCli.heading")}
                </span>
                <span className="px-1.5 py-0.5 rounded-md bg-[var(--secondary)] text-[var(--secondary-foreground)] font-mono text-xs font-semibold whitespace-nowrap tabular-nums">
                  {cliCurrentVersion
                    ? `v${cliCurrentVersion}`
                    : t("about.notDetected")}
                </span>
                {installMethodLabel && (
                  <span className="px-2 py-0.5 rounded-full bg-[var(--card)] border border-[var(--border)] text-[var(--muted-foreground)] font-mono text-[11px] whitespace-nowrap">
                    {installMethodLabel}
                  </span>
                )}
              </div>
              <div
                className="text-[11px] font-mono text-[var(--muted-foreground)] truncate"
                title={cliBinPath ?? undefined}
              >
                {cliBinPath
                  ? fvmCliUpdateCheckedAt
                    ? `${cliBinPath} · ${t("settings.updates.lastChecked", { time: fvmCliUpdateCheckedAt })}`
                    : cliBinPath
                  : fvmCliUpdateCheckedAt
                    ? t("settings.updates.lastChecked", { time: fvmCliUpdateCheckedAt })
                    : t("settings.updates.notCheckedYet")}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void openExternalUrl(cliReleasesUrl)}
              title={t("settings.updates.fvmCli.openGithubBtn")}
              aria-label={t("settings.updates.fvmCli.openGithubBtn")}
              className="p-1.5 rounded-lg bg-[var(--card)] border border-[var(--border)] hover:border-[var(--primary)]/60 text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void checkForFvmCliUpdate({ manual: true })}
              disabled={checkingFvmCliUpdate || fvmCliUpgrade.status === "upgrading"}
              title={t("settings.updates.checkNowBtn")}
              aria-label={t("settings.updates.checkNowBtn")}
              className="p-1.5 rounded-lg bg-[var(--secondary)] text-[var(--secondary-foreground)] hover:opacity-90 transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingFvmCliUpdate ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {/* FVM CLI Status Panel */}
        {checkingFvmCliUpdate ? (
          <div className="p-4 rounded-xl bg-[var(--background)] border border-[var(--border)] flex items-center gap-3 text-xs text-[var(--muted-foreground)]">
            <Loader2 className="w-4 h-4 animate-spin text-[var(--primary)] shrink-0" />
            <span>{t("settings.updates.fvmCli.checking")}</span>
          </div>
        ) : fvmCliUpdateError ? (
          <div className="p-4 rounded-xl bg-[var(--error)]/10 border border-[var(--error)]/35 space-y-3 text-xs">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-[var(--error)] shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                <div className="font-semibold text-[var(--error)]">
                  {t("settings.updates.fvmCli.errorTitle")}
                </div>
                <p className="text-[var(--foreground)]/85 break-words font-mono text-[11px]">
                  {fvmCliUpdateError}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => void checkForFvmCliUpdate({ manual: true })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--error)] text-white font-medium hover:opacity-90 transition cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>{t("settings.updates.retryBtn")}</span>
              </button>
              <button
                type="button"
                onClick={() => setSettingsTab("proxy")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--card)] border border-[var(--border)] text-[var(--foreground)] hover:border-[var(--primary)] font-medium transition cursor-pointer"
              >
                <Globe className="w-3 h-3" />
                <span>{t("settings.updates.openProxyBtn")}</span>
              </button>
            </div>
          </div>
        ) : fvmCliUpdateResult && !fvmCliUpdateResult.currentVersion ? (
          <div className="p-4 rounded-xl bg-[var(--warning)]/10 border border-[var(--warning)]/35 space-y-2.5 text-xs">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertCircle className="w-4 h-4 text-[var(--warning)] shrink-0 mt-0.5" />
                <div className="space-y-0.5 min-w-0">
                  <div className="font-semibold text-[var(--warning)]">
                    {t("settings.updates.fvmCli.notDetected")}
                  </div>
                  <p className="text-[var(--foreground)]/85 leading-relaxed">
                    {t("settings.updates.fvmCli.notDetectedDesc", {
                      latest: fvmCliUpdateResult.latestVersion,
                    })}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void openExternalUrl(FVM_INSTALL_DOCS_URL)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--card)] border border-[var(--border)] hover:border-[var(--primary)] text-[var(--foreground)] font-medium transition cursor-pointer shrink-0"
              >
                <span>{t("settings.updates.fvmCli.installDocsBtn")}</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            </div>
          </div>
        ) : fvmCliUpdateResult?.hasUpdate ? (
          <div className="p-4 rounded-xl bg-[var(--primary)]/8 border border-[var(--primary)]/45 space-y-3.5 text-xs">
            {/* New CLI Version Header */}
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-2.5 min-w-0">
                <ArrowUpCircle className="w-4 h-4 text-[var(--primary)] shrink-0 mt-0.5" />
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[var(--foreground)]">
                      {t("settings.updates.fvmCli.newVersionTitle", {
                        version: fvmCliUpdateResult.latestVersion,
                      })}
                    </span>
                    {fvmCliUpdateResult.currentVersion && (
                      <span className="px-2 py-0.5 rounded-md bg-[var(--primary)] text-[var(--primary-foreground)] font-mono text-[11px] font-semibold">
                        {t("settings.updates.versionDelta", {
                          current: fvmCliUpdateResult.currentVersion,
                          latest: fvmCliUpdateResult.latestVersion,
                        })}
                      </span>
                    )}
                    {fvmCliUpdateResult.prerelease && (
                      <span className="px-2 py-0.5 rounded-md bg-[var(--warning)]/15 text-[var(--warning)] text-[11px] font-medium">
                        {t("settings.updates.prereleaseBadge")}
                      </span>
                    )}
                  </div>
                  {cliPublishedDate && (
                    <div className="text-[var(--muted-foreground)]">
                      {t("settings.updates.publishedAt", { date: cliPublishedDate })}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {isSkippedCliLatest && (
              <div className="px-3 py-2 rounded-lg bg-[var(--warning)]/12 border border-[var(--warning)]/35 text-[var(--warning)] flex flex-wrap items-center justify-between gap-2">
                <span>
                  {t("settings.updates.fvmCli.skippedNotice", {
                    version: fvmCliUpdateResult.latestVersion,
                  })}
                </span>
                <button
                  type="button"
                  onClick={() => skipFvmCliVersion(null)}
                  className="underline font-semibold cursor-pointer shrink-0"
                >
                  {t("settings.updates.unskipBtn")}
                </button>
              </div>
            )}

            {/* CLI Release Notes */}
            <div className="space-y-1.5">
              <div className="font-medium text-[var(--muted-foreground)]">
                {t("settings.updates.releaseNotesHeading")}
              </div>
              <div className="p-3 rounded-xl bg-[var(--card)] border border-[var(--border)] max-h-36 overflow-y-auto scroll-thin">
                {fvmCliUpdateResult.releaseNotes ? (
                  <ReleaseNotesBlock notes={fvmCliUpdateResult.releaseNotes} />
                ) : (
                  <p className="text-[var(--muted-foreground)]">
                    {t("settings.updates.noReleaseNotes")}
                  </p>
                )}
              </div>
            </div>

            {/* Upgrade Command & Live Execution Card */}
            <div className="p-3 rounded-xl bg-[var(--card)] border border-[var(--border)] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <div className="text-[11px] text-[var(--muted-foreground)]">
                    {t("settings.updates.fvmCli.upgradeMethodLabel")}
                  </div>
                  <div className="font-medium text-[var(--foreground)]">
                    {installMethodLabel}
                  </div>
                </div>
              </div>

              {fvmCliUpdateResult.upgradeCommand && (
                <div className="space-y-1">
                  <div className="text-[11px] text-[var(--muted-foreground)]">
                    {t("settings.updates.fvmCli.commandLabel")}
                  </div>
                  <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--background)] border border-[var(--border)] font-mono text-[11px]">
                    <span className="text-[var(--code-foreground)] truncate select-text">
                      $ {fvmCliUpdateResult.upgradeCommand}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyCommand(fvmCliUpdateResult.upgradeCommand!)}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--secondary)] text-[var(--secondary-foreground)] hover:opacity-90 shrink-0 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>{t("common.copy")}</span>
                    </button>
                  </div>
                </div>
              )}

              {fvmCliUpgrade.status === "upgrading" ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[var(--primary)] font-medium">
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      <span>{t("settings.updates.fvmCli.upgradingLabel")}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void cancelFvmCliUpgrade()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--error)]/15 text-[var(--error)] border border-[var(--error)]/40 hover:opacity-90 font-medium cursor-pointer"
                    >
                      <Square className="w-2.5 h-2.5 fill-current" />
                      <span>{t("settings.updates.fvmCli.cancelUpgradeBtn")}</span>
                    </button>
                  </div>
                  <div
                    ref={cliLogRef}
                    className="p-2.5 rounded-lg bg-[var(--background)] border border-[var(--border)] max-h-36 overflow-y-auto scroll-thin font-mono text-[11px] text-[var(--muted-foreground)] whitespace-pre-wrap break-all space-y-0.5 select-text"
                  >
                    {fvmCliUpgrade.lines.length > 0 ? (
                      fvmCliUpgrade.lines.map((line, i) => <div key={i}>{line}</div>)
                    ) : (
                      <div className="opacity-75">$ {fvmCliUpgrade.command}</div>
                    )}
                  </div>
                </div>
              ) : fvmCliUpgrade.status === "unchanged" ? (
                <div className="space-y-2">
                  <div className="p-2.5 rounded-lg bg-[var(--warning)]/12 border border-[var(--warning)]/35 space-y-1 text-[var(--warning)]">
                    <div className="font-semibold">
                      {t("settings.updates.fvmCli.unchangedTitle", {
                        version:
                          fvmCliUpgrade.currentVersion ??
                          fvmCliUpdateResult.currentVersion ??
                          "?",
                      })}
                    </div>
                    <p className="text-[var(--foreground)]/85 leading-relaxed">
                      {t("settings.updates.fvmCli.unchangedDesc", {
                        latest: fvmCliUpdateResult.latestVersion,
                      })}
                    </p>
                  </div>
                  {fvmCliUpgrade.lines.length > 0 && (
                    <details className="text-[11px]">
                      <summary className="cursor-pointer text-[var(--muted-foreground)] hover:text-[var(--foreground)] select-none">
                        {t("settings.updates.fvmCli.viewLogsLabel")}
                      </summary>
                      <div className="mt-1.5 p-2.5 rounded-lg bg-[var(--background)] border border-[var(--border)] max-h-36 overflow-y-auto scroll-thin font-mono text-[var(--muted-foreground)] whitespace-pre-wrap break-all space-y-0.5 select-text">
                        {fvmCliUpgrade.lines.map((line, i) => (
                          <div key={i}>{line}</div>
                        ))}
                      </div>
                    </details>
                  )}
                  {fvmCliUpdateResult.canUpgrade && (
                    <button
                      type="button"
                      onClick={() => void upgradeFvmCli()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 font-semibold transition cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>{t("settings.updates.fvmCli.retryUpgradeBtn")}</span>
                    </button>
                  )}
                </div>
              ) : fvmCliUpgrade.status === "error" ? (
                <div className="space-y-2">
                  <div className="p-2.5 rounded-lg bg-[var(--error)]/10 border border-[var(--error)]/35 space-y-1">
                    <div className="font-semibold text-[var(--error)]">
                      {t("settings.updates.fvmCli.upgradeErrorTitle")}
                    </div>
                    {fvmCliUpgrade.error && (
                      <div className="font-mono text-[11px] text-[var(--foreground)]/85 break-words">
                        {fvmCliUpgrade.error}
                      </div>
                    )}
                  </div>
                  {fvmCliUpgrade.lines.length > 0 && (
                    <details className="text-[11px]">
                      <summary className="cursor-pointer text-[var(--muted-foreground)] hover:text-[var(--foreground)] select-none">
                        {t("settings.updates.fvmCli.viewLogsLabel")}
                      </summary>
                      <div className="mt-1.5 p-2.5 rounded-lg bg-[var(--background)] border border-[var(--border)] max-h-36 overflow-y-auto scroll-thin font-mono text-[var(--muted-foreground)] whitespace-pre-wrap break-all space-y-0.5 select-text">
                        {fvmCliUpgrade.lines.map((line, i) => (
                          <div key={i}>{line}</div>
                        ))}
                      </div>
                    </details>
                  )}
                  {fvmCliUpdateResult.canUpgrade && (
                    <button
                      type="button"
                      onClick={() => void upgradeFvmCli()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 font-semibold transition cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>{t("settings.updates.fvmCli.retryUpgradeBtn")}</span>
                    </button>
                  )}
                </div>
              ) : fvmCliUpdateResult.canUpgrade ? (
                <button
                  type="button"
                  onClick={() => void upgradeFvmCli()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 font-semibold transition cursor-pointer"
                >
                  <ArrowUpCircle className="w-3.5 h-3.5" />
                  <span>
                    {t("settings.updates.fvmCli.upgradeBtn", {
                      version: fvmCliUpdateResult.latestVersion,
                    })}
                  </span>
                </button>
              ) : (
                <div className="space-y-2">
                  <p className="text-[var(--muted-foreground)] leading-relaxed">
                    {t("settings.updates.fvmCli.unsupportedHint")}
                  </p>
                  <button
                    type="button"
                    onClick={() => void openExternalUrl(FVM_INSTALL_DOCS_URL)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--secondary)] text-[var(--secondary-foreground)] hover:opacity-90 font-medium transition cursor-pointer"
                  >
                    <span>{t("settings.updates.fvmCli.installDocsBtn")}</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>

            {/* Footer Action Row */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void openExternalUrl(cliReleasesUrl)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--card)] border border-[var(--border)] hover:border-[var(--primary)] text-[var(--foreground)] font-medium transition cursor-pointer"
                >
                  <span>{t("settings.updates.fvmCli.openGithubBtn")}</span>
                  <ExternalLink className="w-3 h-3" />
                </button>
                {!isSkippedCliLatest && (
                  <button
                    type="button"
                    onClick={() => skipFvmCliVersion(fvmCliUpdateResult.latestVersion)}
                    className="px-2.5 py-1.5 rounded-lg text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--card)] transition cursor-pointer"
                  >
                    {t("settings.updates.skipVersionBtn")}
                  </button>
                )}
              </div>
            </div>

            {/* Route / Fallback Metadata */}
            <div className="pt-2 border-t border-[var(--border)]/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--muted-foreground)]">
              <span>
                {fvmCliUpdateResult.proxyUsed
                  ? t("settings.updates.viaProxyNote", { proxy: fvmCliUpdateResult.proxyUsed })
                  : t("settings.updates.viaDirectNote")}
              </span>
              {fvmCliUpdateResult.checkedVia === "github-redirect" && (
                <span>{t("settings.updates.redirectFallbackNote")}</span>
              )}
            </div>
          </div>
        ) : fvmCliUpdateResult ? (
          <div className="p-4 rounded-xl bg-[var(--success)]/10 border border-[var(--success)]/35 space-y-2.5 text-xs">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-[var(--success)] shrink-0 mt-0.5" />
                <div className="space-y-0.5 min-w-0">
                  <div className="font-semibold text-[var(--success)]">
                    {fvmCliUpgrade.status === "upgraded"
                      ? t("settings.updates.fvmCli.upgradedTitle", {
                          version:
                            fvmCliUpgrade.currentVersion ??
                            fvmCliUpdateResult.currentVersion ??
                            fvmCliUpdateResult.latestVersion,
                        })
                      : t("settings.updates.fvmCli.upToDateTitle")}
                  </div>
                  <p className="text-[var(--foreground)]/85 leading-relaxed">
                    {fvmCliUpgrade.status === "upgraded"
                      ? t("settings.updates.fvmCli.upgradedDesc", {
                          sec: ((fvmCliUpgrade.durationMs ?? 0) / 1000).toFixed(1),
                        })
                      : t("settings.updates.fvmCli.upToDateDesc", {
                          version:
                            fvmCliUpdateResult.currentVersion ?? fvmCliUpdateResult.latestVersion,
                        })}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void openExternalUrl(cliReleasesUrl)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--card)] border border-[var(--border)] hover:border-[var(--primary)] text-[var(--foreground)] font-medium transition cursor-pointer shrink-0"
              >
                <span>{t("settings.updates.fvmCli.openGithubBtn")}</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            </div>
            {fvmCliUpgrade.status === "upgraded" && fvmCliUpgrade.lines.length > 0 && (
              <details className="text-[11px]">
                <summary className="cursor-pointer text-[var(--muted-foreground)] hover:text-[var(--foreground)] select-none">
                  {t("settings.updates.fvmCli.viewLogsLabel")}
                </summary>
                <div className="mt-1.5 p-2.5 rounded-lg bg-[var(--background)] border border-[var(--border)] max-h-36 overflow-y-auto scroll-thin font-mono text-[var(--muted-foreground)] whitespace-pre-wrap break-all space-y-0.5 select-text">
                  {fvmCliUpgrade.lines.map((line, i) => (
                    <div key={i}>{line}</div>
                  ))}
                </div>
              </details>
            )}
            <div className="pt-2 border-t border-[var(--border)]/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--muted-foreground)]">
              <span>
                {fvmCliUpdateResult.proxyUsed
                  ? t("settings.updates.viaProxyNote", { proxy: fvmCliUpdateResult.proxyUsed })
                  : t("settings.updates.viaDirectNote")}
              </span>
              {cliPublishedDate && (
                <span>{t("settings.updates.publishedAt", { date: cliPublishedDate })}</span>
              )}
            </div>
          </div>
        ) : (
          <div className="p-4 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--muted-foreground)] leading-relaxed">
            {t("settings.updates.fvmCli.idleHint")}
          </div>
        )}
      </div>
    </div>
  );
}
