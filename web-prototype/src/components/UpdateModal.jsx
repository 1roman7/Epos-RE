import React from 'react';
import { IconCheck, IconDownload } from './Icons';
import { M3ExpressiveShape, M3WavyProgressBar } from './PixelExpressive';

function normalizeChangelog(raw) {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item || '').trim()).filter(Boolean);
  }
  if (typeof raw === 'string') {
    return raw
      .split(/\r?\n/)
      .map((line) => line.replace(/^[\s•*\-—]+/, '').trim())
      .filter(Boolean);
  }
  return [];
}

function formatApkSizeMb(sizeBytes) {
  const n = Number(sizeBytes);
  if (!Number.isFinite(n) || n <= 0) return '';
  return `${(n / (1024 * 1024)).toFixed(1)} МБ`;
}

export default function UpdateModal({
  updateState,
  uiStyle = 'pixel',
  onInstall,
  onSkip,
  onRetryInstall,
}) {
  if (!updateState || !updateState.apkUpdateAvailable || updateState.dismissedThisLaunch) {
    return null;
  }

  const styleKey = uiStyle === 'guofeng' ? 'guofeng' : 'pixel';
  const dlState = String(updateState.downloadState || updateState.state || 'idle').toLowerCase();
  const progressPct = Math.max(0, Math.min(100, Math.round(Number(updateState.progress) || 0)));
  const cleanVer = String(updateState.latestVersionName || '').trim().replace(/^v/i, '');
  const versionBadge = cleanVer ? `v${cleanVer}` : 'Новая версия';
  const sizeLabel = formatApkSizeMb(updateState.sizeBytes);
  const changelog = normalizeChangelog(updateState.changelog);
  const isDownloading = dlState === 'downloading';
  const isVerifying = dlState === 'verifying';
  const isBusy = isDownloading || isVerifying;
  const isPermissionRequired = dlState === 'permission_required';
  const isInstalling = dlState === 'ready_to_install' || dlState === 'installing';
  const isError = dlState === 'error';

  const handleInstall = () => {
    if (isBusy) return;
    if (onInstall) onInstall();
  };

  const handleRetryInstall = () => {
    if (isBusy) return;
    if (onRetryInstall) onRetryInstall();
    else if (onInstall) onInstall();
  };

  const handleSkip = () => {
    if (onSkip) onSkip();
  };

  /* Theme-specific visual design tokens */
  const btnMotionBase = {
    minWidth: 0,
    outline: 'none',
    WebkitTapHighlightColor: 'transparent',
    transition: 'transform 160ms cubic-bezier(0.2, 0.9, 0.25, 1), opacity 150ms ease',
  };

  const themes = {
    guofeng: {
      backdrop: 'rgba(2, 4, 24, 0.72)',
      cardStyle: {
        background: 'linear-gradient(160deg, #091540 0%, #0D1E54 62%, #071036 100%)',
        color: '#FFFFFF',
        borderRadius: 14,
        border: '1px solid rgba(218, 178, 98, 0.45)',
        boxShadow: '0 22px 56px rgba(0, 0, 0, 0.74), inset 0 0 0 1px rgba(246, 220, 157, 0.14)',
        overflow: 'hidden',
      },
      topAccent: false,
      titleColor: '#FFFFFF',
      subColor: '#ABD2FA',
      badgeBg: 'rgba(27, 44, 193, 0.56)',
      badgeColor: '#F6DC9D',
      badgeBorder: '1px solid rgba(218, 178, 98, 0.55)',
      listBg: 'rgba(5, 12, 44, 0.62)',
      listBorder: '1px solid rgba(218, 178, 98, 0.28)',
      listText: '#E2EEFF',
      bulletChar: '❖',
      bulletColor: '#DAB262',
      progressTrackBg: 'rgba(255, 255, 255, 0.12)',
      progressFillBg: 'linear-gradient(90deg, #00D4FF 0%, #DAB262 100%)',
      infoBg: 'rgba(27, 44, 193, 0.28)',
      infoBorder: '1px solid rgba(218, 178, 98, 0.45)',
      infoText: '#ABD2FA',
      errBg: 'rgba(180, 35, 24, 0.26)',
      errBorder: '1px solid rgba(248, 113, 113, 0.45)',
      errText: '#FECACA',
      skipBtn: {
        ...btnMotionBase,
        background: 'rgba(9, 21, 64, 0.88)',
        color: '#ABD2FA',
        border: '1px solid rgba(218, 178, 98, 0.42)',
        borderRadius: 12,
      },
      primaryBtn: {
        ...btnMotionBase,
        background: 'linear-gradient(135deg, #253CD6 0%, #16268F 100%)',
        color: '#FFFFFF',
        border: '1.5px solid #DAB262',
        borderRadius: 12,
        boxShadow: '0 4px 14px rgba(0, 0, 0, 0.38)',
      },
    },
    pixel: {
      backdrop: 'rgba(12, 14, 20, 0.58)',
      cardStyle: {
        background: 'var(--m3-surface-container-high, var(--px-surface-container-high, #2A2B36))',
        color: 'var(--px-on-surface, var(--m3-text, #E6E8F0))',
        borderRadius: 28,
        border: '1px solid var(--px-outline, rgba(226, 232, 248, 0.14))',
        boxShadow: '0 18px 46px rgba(0, 0, 0, 0.28)',
        overflow: 'hidden',
      },
      topAccent: false,
      titleColor: 'var(--px-on-surface, var(--m3-text, #E6E8F0))',
      subColor: 'var(--px-on-surface-variant, var(--m3-text-sub, #BCC3D4))',
      badgeBg: 'var(--px-secondary-container, var(--m3-secondary-container, #2A3244))',
      badgeColor: 'var(--px-on-secondary-container, var(--m3-on-secondary-container, #D9E3F8))',
      badgeBorder: '1px solid var(--px-outline-variant, transparent)',
      listBg: 'var(--px-surface, var(--m3-surf, #181A20))',
      listBorder: '1px solid var(--px-outline, rgba(226, 232, 248, 0.12))',
      listText: 'var(--px-on-surface-variant, var(--m3-text-sub, #BCC3D4))',
      bulletChar: '•',
      bulletColor: 'var(--px-primary, var(--m3-primary, #A8C7FA))',
      progressTrackBg: 'var(--px-surface, rgba(255, 255, 255, 0.10))',
      progressFillBg: 'var(--px-primary, var(--m3-primary, #A8C7FA))',
      infoBg: 'var(--px-primary-container, var(--m3-primary-container, #223B6B))',
      infoBorder: '1px solid var(--px-outline-variant, transparent)',
      infoText: 'var(--px-on-primary-container, var(--m3-on-primary-container, #D3E3FD))',
      errBg: 'var(--px-error-container, rgba(220, 38, 38, 0.18))',
      errBorder: '1px solid rgba(248, 113, 113, 0.36)',
      errText: 'var(--px-on-error-container, #FCA5A5)',
      skipBtn: {
        ...btnMotionBase,
        background: 'var(--px-secondary-container, var(--m3-secondary-container, #2A3244))',
        color: 'var(--px-on-secondary-container, var(--m3-on-secondary-container, #D9E3F8))',
        border: 'none',
        borderRadius: 999,
      },
      primaryBtn: {
        ...btnMotionBase,
        background: 'var(--px-primary, var(--m3-primary, #A8C7FA))',
        color: 'var(--px-on-primary, var(--m3-on-primary, #062E6F))',
        border: 'none',
        borderRadius: 999,
      },
    },
  };

  const t = themes[styleKey];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="epos-ota-title"
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 70,
        background: t.backdrop,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        animation: 'fadeIn 150ms ease-out both',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 374,
          minWidth: 0,
          animation: 'slideUp 200ms cubic-bezier(0.2, 0.9, 0.25, 1) both',
          ...t.cardStyle,
        }}
      >
        {t.topAccent && <div style={{ height: 4, background: '#704ABB', width: '100%' }} />}

        <div style={{ padding: '18px 18px 17px', display: 'flex', flexDirection: 'column', gap: 13, minWidth: 0 }}>
          {/* Header: Theme-adapted App Emblem + Title + Version/Size Pill */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            {styleKey === 'pixel' ? (
              <M3ExpressiveShape
                shape="cookie12"
                size={52}
                fill="var(--px-primary-container, var(--m3-primary-container, #223B6B))"
              >
                <span style={{ color: 'var(--px-on-primary-container, var(--m3-on-primary-container, #D3E3FD))', display: 'inline-flex' }}>
                  <IconDownload size={22} />
                </span>
              </M3ExpressiveShape>
            ) : (
              <div
                style={{
                  width: 46,
                  height: 46,
                  flexShrink: 0,
                  clipPath: 'polygon(26% 0%, 74% 0%, 100% 26%, 100% 74%, 74% 100%, 26% 100%, 0% 74%, 0% 26%)',
                  background: 'linear-gradient(145deg, #2137AD, #0B194D)',
                  border: '1.5px solid #DAB262',
                  color: '#F6DC9D',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <IconDownload size={20} />
              </div>
            )}

            <div style={{ minWidth: 0, flex: 1 }}>
              <div
                id="epos-ota-title"
                className={styleKey === 'guofeng' ? 'gf-serif' : undefined}
                style={{
                  fontSize: styleKey === 'guofeng' ? 20 : 17.5,
                  fontWeight: 800,
                  color: t.titleColor,
                  lineHeight: 1.15,
                }}
              >
                Обновление ЭПОС
              </div>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 5, minWidth: 0 }}>
                <span
                  className="tabular"
                  style={{
                    fontSize: 11.5,
                    fontWeight: 700,
                    padding: '3px 9px',
                    borderRadius: styleKey === 'guofeng' ? 10 : 999,
                    background: t.badgeBg,
                    color: t.badgeColor,
                    border: t.badgeBorder,
                    maxWidth: '100%',
                    overflowWrap: 'anywhere',
                  }}
                >
                  {versionBadge}{sizeLabel ? ` · ${sizeLabel}` : ''}
                </span>
              </div>
            </div>
          </div>

          {/* Changelog list */}
          {changelog.length > 0 && (
            <div
              style={{
                background: t.listBg,
                border: t.listBorder,
                borderRadius: styleKey === 'pixel' ? 20 : styleKey === 'guofeng' ? 12 : 12,
                padding: '10px 12px',
                maxHeight: 152,
                overflowY: 'auto',
                overflowX: 'hidden',
                minWidth: 0,
                maxWidth: '100%',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div
                style={{
                  fontSize: 10.5,
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                  color: t.subColor,
                }}
              >
                Что нового
              </div>
              {changelog.map((line, i) => (
                <div
                  key={i}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 7,
                    minWidth: 0,
                    fontSize: 12.5,
                    lineHeight: 1.4,
                    color: t.listText,
                  }}
                >
                  <span style={{ color: t.bulletColor, fontWeight: 800, flexShrink: 0, marginTop: 0.5 }}>
                    {t.bulletChar}
                  </span>
                  <span style={{ minWidth: 0, flex: 1, overflowWrap: 'anywhere' }}>{line}</span>
                </div>
              ))}
            </div>
          )}

          {/* State: Downloading / Verifying Progress */}
          {isBusy && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                minWidth: 0,
                maxWidth: '100%',
                overflow: 'hidden',
                padding: styleKey === 'pixel' ? '10px 12px' : '8px 2px',
                borderRadius: styleKey === 'pixel' ? 18 : 10,
                background: styleKey === 'pixel' ? 'var(--px-surface, rgba(255,255,255,0.05))' : 'transparent',
                border: styleKey === 'pixel' ? '1px solid var(--px-outline-variant, transparent)' : 'none',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, minWidth: 0, fontSize: 12.5, fontWeight: 700, color: t.titleColor }}>
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                  {isVerifying
                    ? 'Проверка целостности...'
                    : `Скачивание обновления... ${progressPct}%`}
                </span>
                {isDownloading && (
                  <span className="tabular" style={{ fontSize: 12, color: t.subColor, flexShrink: 0 }}>
                    {progressPct}%
                  </span>
                )}
              </div>

              {styleKey === 'pixel' ? (
                <div style={{ width: '100%', maxWidth: '100%', minWidth: 0, overflow: 'hidden' }}>
                  <M3WavyProgressBar value={isVerifying ? 100 : progressPct} max={100} height={15} />
                </div>
              ) : (
                <div
                  role="progressbar"
                  aria-valuenow={isVerifying ? 100 : progressPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  style={{
                    width: '100%',
                    maxWidth: '100%',
                    minWidth: 0,
                    height: 8,
                    borderRadius: 999,
                    background: t.progressTrackBg,
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      width: `${isVerifying ? 100 : progressPct}%`,
                      maxWidth: '100%',
                      height: '100%',
                      borderRadius: 999,
                      background: t.progressFillBg,
                      transition: 'width 200ms ease',
                      opacity: isVerifying ? 0.85 : 1,
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {/* State: Permission Required */}
          {isPermissionRequired && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: styleKey === 'pixel' ? 18 : styleKey === 'guofeng' ? 12 : 12,
                background: t.infoBg,
                border: t.infoBorder,
                color: t.infoText,
                fontSize: 12.5,
                lineHeight: 1.42,
                fontWeight: 600,
                minWidth: 0,
                overflowWrap: 'anywhere',
              }}
            >
              Разрешите установку из этого источника в настройках Android
            </div>
          )}

          {/* State: Ready to Install / Installing */}
          {isInstalling && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '10px 12px',
                borderRadius: styleKey === 'pixel' ? 18 : styleKey === 'guofeng' ? 12 : 12,
                background: t.infoBg,
                border: t.infoBorder,
                color: t.infoText,
                fontSize: 13,
                fontWeight: 700,
                minWidth: 0,
              }}
            >
              <span style={{ display: 'inline-flex', flexShrink: 0 }}>
                <IconCheck size={15} />
              </span>
              <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>Запуск установщика...</span>
            </div>
          )}

          {/* State: Error */}
          {isError && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: styleKey === 'pixel' ? 18 : styleKey === 'guofeng' ? 12 : 12,
                background: t.errBg,
                border: t.errBorder,
                color: t.errText,
                fontSize: 12.5,
                lineHeight: 1.4,
                fontWeight: 600,
                minWidth: 0,
                maxWidth: '100%',
                overflowWrap: 'anywhere',
              }}
            >
              {updateState.errorMessage || 'Не удалось выполнить обновление'}
            </div>
          )}

          {/* Action Buttons */}
          <div style={{ display: 'flex', gap: 8, marginTop: 2, minWidth: 0 }}>
            {dlState === 'idle' && (
              <>
                <button
                  type="button"
                  onClick={handleSkip}
                  style={{
                    flex: 1,
                    padding: '11px 14px',
                    fontSize: 13.5,
                    fontWeight: 700,
                    ...t.skipBtn,
                  }}
                >
                  Пропустить
                </button>
                <button
                  type="button"
                  onClick={handleInstall}
                  style={{
                    flex: 1.25,
                    padding: '11px 14px',
                    fontSize: 13.5,
                    fontWeight: 700,
                    ...t.primaryBtn,
                  }}
                >
                  Установить
                </button>
              </>
            )}

            {isBusy && (
              <>
                <button
                  type="button"
                  onClick={handleSkip}
                  style={{
                    flex: 1,
                    padding: '11px 14px',
                    fontSize: 13.5,
                    fontWeight: 700,
                    ...t.skipBtn,
                  }}
                >
                  Свернуть
                </button>
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  style={{
                    flex: 1.25,
                    padding: '11px 14px',
                    fontSize: 13.5,
                    fontWeight: 700,
                    opacity: 0.62,
                    cursor: 'not-allowed',
                    ...t.primaryBtn,
                  }}
                >
                  {isVerifying ? 'Проверка...' : 'Загрузка...'}
                </button>
              </>
            )}

            {isPermissionRequired && (
              <>
                <button
                  type="button"
                  onClick={handleSkip}
                  style={{
                    flex: 0.9,
                    padding: '11px 12px',
                    fontSize: 13,
                    fontWeight: 700,
                    ...t.skipBtn,
                  }}
                >
                  Пропустить
                </button>
                <button
                  type="button"
                  onClick={handleRetryInstall}
                  style={{
                    flex: 1.5,
                    padding: '11px 12px',
                    fontSize: 12.5,
                    fontWeight: 700,
                    ...t.primaryBtn,
                  }}
                >
                  Открыть настройки / Установить
                </button>
              </>
            )}

            {isInstalling && (
              <>
                <button
                  type="button"
                  onClick={handleSkip}
                  style={{
                    flex: 0.9,
                    padding: '11px 12px',
                    fontSize: 13,
                    fontWeight: 700,
                    ...t.skipBtn,
                  }}
                >
                  Пропустить
                </button>
                <button
                  type="button"
                  onClick={handleRetryInstall}
                  style={{
                    flex: 1.4,
                    padding: '11px 14px',
                    fontSize: 13,
                    fontWeight: 700,
                    ...t.primaryBtn,
                  }}
                >
                  Запустить снова
                </button>
              </>
            )}

            {isError && (
              <>
                <button
                  type="button"
                  onClick={handleSkip}
                  style={{
                    flex: 1,
                    padding: '11px 14px',
                    fontSize: 13.5,
                    fontWeight: 700,
                    ...t.skipBtn,
                  }}
                >
                  Пропустить
                </button>
                <button
                  type="button"
                  onClick={handleInstall}
                  style={{
                    flex: 1.25,
                    padding: '11px 14px',
                    fontSize: 13.5,
                    fontWeight: 700,
                    ...t.primaryBtn,
                  }}
                >
                  Повторить
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
