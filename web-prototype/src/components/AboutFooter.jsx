import React, { useState } from 'react';
import { ExpandablePanel } from './ExpandableLessonCard';
import { GuofengPlaque } from './GuofengOrnaments';
import { IconChevron } from './Icons';

const OFFICIAL_LINKS = [
  { label: 'edu-epos.permkrai.ru', href: 'https://edu-epos.permkrai.ru' },
  { label: 'uchebnik.permkrai.ru', href: 'https://uchebnik.permkrai.ru' },
  { label: '8-800-505-89-66', href: 'tel:88005058966', nowrap: true },
  { label: 'uchebnik@permkrai.ru', href: 'mailto:uchebnik@permkrai.ru' },
  { label: 'Политика конфиденциальности', href: 'https://edu-epos.permkrai.ru/privacy' },
];

export default function AboutFooter({
  variant = 'pixel',
  onOpenUrl = null,
}) {
  const [open, setOpen] = useState(false);
  const styleKey = variant === 'guofeng' ? 'guofeng' : 'pixel';

  const handleLinkClick = (e, url) => {
    if (!url) return;
    const isHttp = /^https?:\/\//i.test(url);
    if (typeof onOpenUrl === 'function') {
      e.preventDefault();
      onOpenUrl(url);
      return;
    }
    if (isHttp) {
      e.preventDefault();
      if (typeof window !== 'undefined' && typeof window.open === 'function') {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    }
  };

  const renderAnchor = (label, href, linkStyle, extra = {}) => {
    const isHttp = /^https?:\/\//i.test(href);
    return (
      <a
        key={href}
        href={href}
        target={isHttp ? '_blank' : undefined}
        rel={isHttp ? 'noopener noreferrer' : undefined}
        onClick={(e) => handleLinkClick(e, href)}
        style={{
          color: linkStyle.color,
          fontSize: linkStyle.fontSize,
          fontWeight: linkStyle.fontWeight,
          lineHeight: 1.38,
          textDecoration: 'none',
          overflowWrap: 'anywhere',
          whiteSpace: extra.nowrap ? 'nowrap' : 'normal',
          WebkitTapHighlightColor: 'transparent',
          display: 'inline-block',
          padding: '2px 0',
        }}
      >
        {label}
      </a>
    );
  };

  const themes = {
    pixel: {
      titleColor: 'var(--px-on-surface)',
      subColor: 'var(--px-muted)',
      badgeBg: 'var(--px-secondary-container)',
      badgeColor: 'var(--px-on-secondary-container)',
      badgeBorder: '1px solid var(--px-outline-variant)',
      disclaimerColor: 'var(--px-on-surface-variant)',
      officialTitleColor: 'var(--px-on-surface-variant)',
      bodyColor: 'var(--px-muted)',
      chevronColor: 'var(--px-muted)',
      divider: '1px solid var(--px-outline-variant)',
      link: { color: 'var(--px-primary)', fontSize: 11.5, fontWeight: 600 },
      subtleLink: { color: 'var(--px-primary)', fontSize: 11.5, fontWeight: 600 },
    },
    guofeng: {
      titleColor: '#E8C872',
      subColor: '#ABD2FA',
      badgeBg: 'rgba(2, 0, 36, 0.45)',
      badgeColor: '#E8C872',
      badgeBorder: '1px solid rgba(232, 200, 114, 0.4)',
      disclaimerColor: '#F2F8FF',
      officialTitleColor: '#E8C872',
      bodyColor: '#ABD2FA',
      chevronColor: '#E8C872',
      divider: '1px solid rgba(232, 200, 114, 0.24)',
      link: { color: '#6DE4FF', fontSize: 11.5, fontWeight: 600 },
      subtleLink: { color: '#E8C872', fontSize: 11.5, fontWeight: 600 },
    },
  };

  const t = themes[styleKey];

  const innerContent = (
    <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        style={{
          width: '100%',
          minWidth: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          textAlign: 'left',
          padding: 0,
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
          WebkitTapHighlightColor: 'transparent',
        }}
      >
        <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
            <span
              style={{
                fontSize: styleKey === 'guofeng' ? 11.5 : 14,
                fontWeight: styleKey === 'guofeng' ? 700 : 800,
                color: t.titleColor,
                letterSpacing: styleKey === 'guofeng' ? '0.07em' : undefined,
                textTransform: styleKey === 'guofeng' ? 'uppercase' : undefined,
              }}
            >
              О приложении
            </span>
            <span
              style={{
                fontSize: 10.5,
                fontWeight: 700,
                padding: '1px 7px',
                borderRadius: styleKey === 'guofeng' ? 4 : 999,
                background: t.badgeBg,
                color: t.badgeColor,
                border: t.badgeBorder,
                flexShrink: 0,
              }}
            >
              Epos-RE
            </span>
          </div>
          <span
            style={{
              fontSize: 11.5,
              color: t.subColor,
              lineHeight: 1.35,
              overflowWrap: 'anywhere',
            }}
          >
            Независимый форк · @epos_perm
          </span>
        </div>

        <span
          aria-hidden="true"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: t.chevronColor,
            flexShrink: 0,
            transform: open ? 'rotate(90deg)' : 'rotate(0deg)',
            transition: 'transform 220ms cubic-bezier(0.2, 0.9, 0.25, 1)',
          }}
        >
          <IconChevron dir="right" size={14} />
        </span>
      </button>

      <ExpandablePanel expanded={open}>
        <div
          style={{
            marginTop: 10,
            paddingTop: 10,
            borderTop: t.divider,
            display: 'flex',
            flexDirection: 'column',
            gap: 9,
            minWidth: 0,
          }}
        >
          <div
            style={{
              fontSize: 12,
              lineHeight: 1.42,
              color: t.disclaimerColor,
              overflowWrap: 'anywhere',
            }}
          >
            Независимый неофициальный форк. Не связан с официальным приложением ЭПОС и не является его продуктом.
          </div>

          <div
            style={{
              borderTop: t.divider,
              paddingTop: 9,
              display: 'flex',
              flexDirection: 'column',
              gap: 5,
              minWidth: 0,
            }}
          >
            <div
              style={{
                fontSize: 11.5,
                fontWeight: 700,
                lineHeight: 1.38,
                color: t.officialTitleColor,
                overflowWrap: 'anywhere',
              }}
            >
              Оригинальный ЭПОС — Электронная Пермская Образовательная Система, ru.permkrai.school
            </div>
            <div
              style={{
                fontSize: 11.5,
                lineHeight: 1.42,
                color: t.bodyColor,
                overflowWrap: 'anywhere',
              }}
            >
              Оператор: Министерство информационного развития и связи Пермского края (совместно с Министерством образования и науки Пермского края; Постановление Правительства Пермского края от 30.09.2020 № 730-п).
            </div>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                columnGap: 12,
                rowGap: 2,
                paddingTop: 2,
                minWidth: 0,
              }}
            >
              {OFFICIAL_LINKS.map((item) =>
                renderAnchor(item.label, item.href, t.link, { nowrap: item.nowrap })
              )}
            </div>
          </div>

          <div
            style={{
              borderTop: t.divider,
              paddingTop: 9,
              display: 'flex',
              flexDirection: 'column',
              gap: 3,
              minWidth: 0,
            }}
          >
            <div
              style={{
                fontSize: 11.5,
                color: t.bodyColor,
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                columnGap: 12,
                rowGap: 2,
                minWidth: 0,
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                <span>Канал:</span>
                {renderAnchor('@epos_perm', 'https://t.me/epos_perm', t.link)}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                <span>Связь:</span>
                {renderAnchor('@lx_lox3', 'https://t.me/lx_lox3', t.link)}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                <span>GitHub:</span>
                {renderAnchor('github.com/1roman7/Epos-RE', 'https://github.com/1roman7/Epos-RE', t.subtleLink)}
              </span>
            </div>
          </div>
        </div>
      </ExpandablePanel>
    </div>
  );

  if (styleKey === 'guofeng') {
    return (
      <footer aria-label="О приложении" style={{ minWidth: 0 }}>
        <GuofengPlaque variant="jade" staggerIdx={6} style={{ padding: '12px 13px' }} corners={['tr', 'bl']} cornerSize={18}>
          {innerContent}
        </GuofengPlaque>
      </footer>
    );
  }

  return (
    <footer aria-label="О приложении" className="px-card" style={{ padding: '13px 16px', minWidth: 0 }}>
      {innerContent}
    </footer>
  );
}
