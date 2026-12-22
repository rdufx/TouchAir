import { decodeBase64Utf8 } from './storage';

export interface AppVersionInfo {
  versionName: string;
  versionCode: number;
}

export interface GithubUpdateCheckResult {
  status: 'up_to_date' | 'update_available' | 'no_repo' | 'error';
  repo: string;
  currentVersion: string;
  currentVersionCode: number;
  latestVersion?: string;
  latestTag?: string;
  downloadUrl?: string;
  fileName?: string;
  sizeBytes?: number;
  releaseHtmlUrl?: string;
  releaseNotes?: string;
  publishedAt?: string;
  errorMessage?: string;
}

export interface NativeUpdateProgress {
  status: 'idle' | 'downloading' | 'needs_install_permission' | 'ready_to_install' | 'signature_mismatch' | 'error';
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
  message: string;
}

interface UpdaterBridge {
  getAppVersionInfo?: () => string;
  checkGithubRelease?: (repo: string) => void;
  canRequestPackageInstalls?: () => boolean;
  openInstallPermissionSettings?: () => void;
  downloadAndInstallUpdate?: (url: string, fileName: string) => void;
  installPendingUpdate?: () => boolean;
  uninstallCurrentApp?: () => void;
  openExternalUrl?: (url: string) => void;
}

interface GithubReleaseAsset {
  name?: string;
  browser_download_url?: string;
  size?: number;
}

interface GithubReleasePayload {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  assets?: GithubReleaseAsset[];
}

const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export const DEFAULT_GITHUB_REPO = 'rdufx/TouchAir';
export const BUILD_GITHUB_REPO = (import.meta.env.VITE_GITHUB_REPO ?? '').trim() || DEFAULT_GITHUB_REPO;
export const BUILD_APP_VERSION = (import.meta.env.VITE_APP_VERSION ?? '1.0.0').trim();
export const BUILD_APP_VERSION_CODE = Number(import.meta.env.VITE_APP_VERSION_CODE ?? '1') || 1;

function getUpdaterBridge(): UpdaterBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { TouchAirAndroid?: UpdaterBridge }).TouchAirAndroid;
  return bridge ?? null;
}

export function isNativeUpdaterAvailable(): boolean {
  const b = getUpdaterBridge();
  return Boolean(b && typeof b.downloadAndInstallUpdate === 'function');
}

export function getInstalledAppVersion(): AppVersionInfo {
  try {
    const b = getUpdaterBridge();
    if (b && typeof b.getAppVersionInfo === 'function') {
      const raw = b.getAppVersionInfo();
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AppVersionInfo>;
        const versionName = String(parsed.versionName ?? '').trim() || BUILD_APP_VERSION;
        const versionCode = Number(parsed.versionCode);
        return {
          versionName,
          versionCode: Number.isFinite(versionCode) && versionCode > 0 ? versionCode : BUILD_APP_VERSION_CODE,
        };
      }
    }
  } catch {
    // fallback to build constants
  }
  return {
    versionName: BUILD_APP_VERSION,
    versionCode: BUILD_APP_VERSION_CODE,
  };
}

export function normalizeGithubRepo(input: string): string {
  const raw = input.trim();
  if (!raw) return '';
  // Accept full GitHub URL (e.g. https://github.com/user/repo) or owner/repo
  const cleaned = raw
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/g, '');
  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length >= 2) {
    const candidate = `${parts[0]}/${parts[1]}`;
    return REPO_PATTERN.test(candidate) ? candidate : '';
  }
  return '';
}

export function resolveEffectiveGithubRepo(userConfiguredRepo: string): string {
  const normalizedUser = normalizeGithubRepo(userConfiguredRepo);
  if (normalizedUser) return normalizedUser;
  return normalizeGithubRepo(BUILD_GITHUB_REPO) || DEFAULT_GITHUB_REPO;
}

function parseVersionParts(raw: string): number[] {
  const stripped = raw.trim().replace(/^v/i, '');
  const numericOnly = stripped.split('-')[0];
  return numericOnly
    .split('.')
    .map((part) => {
      const num = parseInt(part.replace(/[^0-9]/g, ''), 10);
      return Number.isFinite(num) ? num : 0;
    });
}

/**
 * Returns > 0 if latest > current, 0 if equal, < 0 if older.
 */
export function compareVersions(latestRaw: string, currentRaw: string): number {
  const a = parseVersionParts(latestRaw);
  const b = parseVersionParts(currentRaw);
  const len = Math.max(a.length, b.length, 3);
  for (let i = 0; i < len; i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av !== bv) return av - bv;
  }
  return 0;
}

interface NativeReleasePayload {
  ok?: boolean;
  tag?: string;
  downloadUrl?: string;
  fileName?: string;
  sizeBytes?: number;
  releaseHtmlUrl?: string;
  releaseNotes?: string;
  publishedAt?: string;
  error?: string;
}

function checkGithubReleaseViaNative(repo: string): Promise<NativeReleasePayload | null> {
  const b = getUpdaterBridge();
  if (!b || typeof b.checkGithubRelease !== 'function' || typeof window === 'undefined') {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    const win = window as unknown as { __asafAirReleaseCheckResult?: (b64: string) => void };
    let settled = false;
    const finish = (val: NativeReleasePayload | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      delete win.__asafAirReleaseCheckResult;
      resolve(val);
    };

    const timer = window.setTimeout(() => {
      finish({ ok: false, error: 'GitHub sürüm kontrolü zaman aşımına uğradı.' });
    }, 15000);

    win.__asafAirReleaseCheckResult = (b64: string) => {
      try {
        const decoded = decodeBase64Utf8(b64);
        const parsed = JSON.parse(decoded) as NativeReleasePayload;
        finish(parsed);
      } catch {
        finish({ ok: false, error: 'GitHub yanıtı çözümlenemedi.' });
      }
    };

    try {
      b.checkGithubRelease!(repo);
    } catch {
      finish(null);
    }
  });
}

function buildUpdateResultFromRelease(
  repo: string,
  installed: AppVersionInfo,
  tag: string,
  downloadUrl: string | undefined,
  fileName: string | undefined,
  sizeBytes: number | undefined,
  releaseHtmlUrl: string | undefined,
  releaseNotes: string | undefined,
  publishedAt: string | undefined
): GithubUpdateCheckResult {
  const cleanTag = tag.trim();
  const latestVersion = cleanTag.replace(/^v/i, '') || installed.versionName;
  const resolvedDownloadUrl =
    downloadUrl ||
    (cleanTag ? `https://github.com/${repo}/releases/download/${cleanTag}/AsafAir-${cleanTag}.apk` : undefined);
  const resolvedFileName = fileName || `AsafAir-${cleanTag || 'latest'}.apk`;

  const isNewer = latestVersion ? compareVersions(latestVersion, installed.versionName) > 0 : false;

  if (isNewer && resolvedDownloadUrl) {
    return {
      status: 'update_available',
      repo,
      currentVersion: installed.versionName,
      currentVersionCode: installed.versionCode,
      latestVersion,
      latestTag: cleanTag || `v${latestVersion}`,
      downloadUrl: resolvedDownloadUrl,
      fileName: resolvedFileName,
      sizeBytes: sizeBytes && sizeBytes > 0 ? sizeBytes : undefined,
      releaseHtmlUrl,
      releaseNotes: (releaseNotes ?? '').trim(),
      publishedAt,
    };
  }

  return {
    status: 'up_to_date',
    repo,
    currentVersion: installed.versionName,
    currentVersionCode: installed.versionCode,
    latestVersion: latestVersion || installed.versionName,
    latestTag: cleanTag || `v${installed.versionName}`,
    downloadUrl: resolvedDownloadUrl,
    fileName: resolvedFileName,
    releaseHtmlUrl,
    publishedAt,
  };
}

export async function checkGithubForUpdate(userConfiguredRepo: string): Promise<GithubUpdateCheckResult> {
  const installed = getInstalledAppVersion();
  const repo = resolveEffectiveGithubRepo(userConfiguredRepo);

  if (!repo) {
    return {
      status: 'no_repo',
      repo: '',
      currentVersion: installed.versionName,
      currentVersionCode: installed.versionCode,
      errorMessage: 'GitHub depo adresi tanımlı değil. Aşağıdaki alana "kullaniciadi/depo" girip tekrar deneyin.',
    };
  }

  // 1. On Android APK, run the check natively via Java HttpURLConnection (no WebView CORS & includes redirect fallback)
  const nativeRes = await checkGithubReleaseViaNative(repo);
  if (nativeRes !== null) {
    if (nativeRes.ok && nativeRes.tag) {
      return buildUpdateResultFromRelease(
        repo,
        installed,
        nativeRes.tag,
        nativeRes.downloadUrl,
        nativeRes.fileName,
        nativeRes.sizeBytes,
        nativeRes.releaseHtmlUrl,
        nativeRes.releaseNotes,
        nativeRes.publishedAt
      );
    }
    return {
      status: 'error',
      repo,
      currentVersion: installed.versionName,
      currentVersionCode: installed.versionCode,
      errorMessage:
        nativeRes.error || 'GitHub Releases üzerinde yayınlanmış sürüm bulunamadı veya internet bağlantısı yok.',
    };
  }

  // 2. Web preview fallback using GitHub REST API
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 10000);

  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
      },
      cache: 'no-store',
      signal: controller.signal,
    });

    if (res.status === 404) {
      return {
        status: 'error',
        repo,
        currentVersion: installed.versionName,
        currentVersionCode: installed.versionCode,
        errorMessage:
          'GitHub Releases üzerinde henüz yayınlanmış sürüm bulunamadı (veya depo gizli/Private olabilir).',
      };
    }

    if (!res.ok) {
      return {
        status: 'error',
        repo,
        currentVersion: installed.versionName,
        currentVersionCode: installed.versionCode,
        errorMessage: `GitHub sürüm kontrolü başarısız oldu (HTTP ${res.status}).`,
      };
    }

    const release = (await res.json()) as GithubReleasePayload;
    const tag = String(release.tag_name ?? release.name ?? '').trim();
    const assets = Array.isArray(release.assets) ? release.assets : [];

    const apkAsset =
      assets.find((a) => a.name && /^AsafAir-v.*\.apk$/i.test(a.name)) ??
      assets.find((a) => a.name && /\.apk$/i.test(a.name));

    return buildUpdateResultFromRelease(
      repo,
      installed,
      tag,
      apkAsset?.browser_download_url,
      apkAsset?.name,
      apkAsset?.size,
      release.html_url,
      release.body,
      release.published_at
    );
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    return {
      status: 'error',
      repo,
      currentVersion: installed.versionName,
      currentVersionCode: installed.versionCode,
      errorMessage: isAbort
        ? 'GitHub bağlantısı zaman aşımına uğradı. İnternet bağlantınızı kontrol edin.'
        : 'GitHub sürüm kontrolüne ulaşılamadı.',
    };
  } finally {
    window.clearTimeout(timeout);
  }
}

export function triggerNativeApkDownloadAndInstall(downloadUrl: string, fileName: string): boolean {
  try {
    const b = getUpdaterBridge();
    if (b && typeof b.downloadAndInstallUpdate === 'function') {
      b.downloadAndInstallUpdate(downloadUrl, fileName);
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

export function triggerNativeInstallPendingApk(): boolean {
  try {
    const b = getUpdaterBridge();
    if (b && typeof b.installPendingUpdate === 'function') {
      return Boolean(b.installPendingUpdate());
    }
  } catch {
    // ignore
  }
  return false;
}

export function openNativeInstallPermissionSettings(): boolean {
  try {
    const b = getUpdaterBridge();
    if (b && typeof b.openInstallPermissionSettings === 'function') {
      b.openInstallPermissionSettings();
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

export function canNativeRequestPackageInstalls(): boolean {
  try {
    const b = getUpdaterBridge();
    if (b && typeof b.canRequestPackageInstalls === 'function') {
      return Boolean(b.canRequestPackageInstalls());
    }
  } catch {
    // ignore
  }
  return false;
}

export function openNativeExternalUrl(url: string): boolean {
  try {
    const b = getUpdaterBridge();
    if (b && typeof b.openExternalUrl === 'function') {
      b.openExternalUrl(url);
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

export function triggerNativeUninstallApp(): boolean {
  try {
    const b = getUpdaterBridge();
    if (b && typeof b.uninstallCurrentApp === 'function') {
      b.uninstallCurrentApp();
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

export function subscribeNativeUpdateProgress(
  onProgress: (progress: NativeUpdateProgress) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const win = window as unknown as { __asafAirUpdateProgress?: (b64: string) => void };
  win.__asafAirUpdateProgress = (b64: string) => {
    try {
      const decoded = decodeBase64Utf8(b64);
      const parsed = JSON.parse(decoded) as Partial<NativeUpdateProgress>;
      onProgress({
        status: (parsed.status as NativeUpdateProgress['status']) ?? 'downloading',
        progress: Number(parsed.progress) || 0,
        downloadedBytes: Number(parsed.downloadedBytes) || 0,
        totalBytes: Number(parsed.totalBytes) || 0,
        message: String(parsed.message ?? ''),
      });
    } catch {
      // ignore malformed callback
    }
  };
  return () => {
    delete win.__asafAirUpdateProgress;
  };
}

export function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
