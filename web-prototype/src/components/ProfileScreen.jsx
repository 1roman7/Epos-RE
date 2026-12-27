import React from 'react';
import { PROFILES } from '../data/mockEposData';
import { IconBolt, IconChevron, IconMic, IconQr } from './Icons';

export default function ProfileScreen({
  activeProfile,
  onSelectProfile,
  gradeScale,
  onChangeGradeScale,
  onOpenModal,
  unreadNewsCount,
  unreadChatsCount,
}) {
  const styleSlots = [
    { id: 'style1', name: 'Эфир', badge: 'Активен · Стиль 1', active: true, color: '#0D6E5B' },
    { id: 'style2', name: 'Стиль 2', badge: 'После согласования', active: false, color: '#1D4ED8' },
    { id: 'style3', name: 'Стиль 3', badge: 'После согласования', active: false, color: '#18181B' },
    { id: 'style4', name: 'Оригинальный ЭПОС', badge: 'Доступен · переключить', active: false, color: '#704ABB' },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Active Account Header */}
      <div className="card" style={{ padding: 14, display: 'flex', alignItems: 'center', gap: 12 }}>
        <div
          style={{
            width: 48,
            height: 48,
            borderRadius: 14,
            background: activeProfile.avatarBg,
            color: '#FFFFFF',
            fontWeight: 700,
            fontSize: 16,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          {activeProfile.initials}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 15.5, fontWeight: 700 }}>{activeProfile.name}</div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            {activeProfile.className} · {activeProfile.school}
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
            Классный рук.: {activeProfile.mentor}
          </div>
        </div>
      </div>

      {/* Role / Child Switcher */}
      <div className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="section-label" style={{ margin: 0 }}>Смена профиля / дневника</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {PROFILES.map((p) => {
            const selected = p.id === activeProfile.id;
            return (
              <button
                key={p.id}
                onClick={() => onSelectProfile(p.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '9px 10px',
                  borderRadius: 11,
                  background: selected ? 'var(--accent-soft)' : 'var(--bg-surface-muted)',
                  border: selected ? '1px solid rgba(13,110,91,0.3)' : '1px solid var(--border-hairline)',
                  textAlign: 'left',
                }}
              >
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700 }}>{p.name}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                    {p.roleLabel} · {p.className}
                  </div>
                </div>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: selected ? 'var(--accent-text)' : 'var(--text-muted)' }}>
                  {selected ? 'Активен' : 'Выбрать'}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Grade Scale Selector */}
      <div className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="section-label" style={{ margin: 0 }}>Шкала оценивания</div>
        <div className="segmented">
          {[
            { id: 'five', label: '5-балльная' },
            { id: 'hundred', label: '100-балльная' },
            { id: 'original', label: 'Оригинальная' },
          ].map((g) => (
            <button
              key={g.id}
              className={`seg-btn ${gradeScale === g.id ? 'active' : ''}`}
              onClick={() => onChangeGradeScale(g.id)}
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>

      {/* 4 Styles Preview Card */}
      <div className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div className="section-label" style={{ margin: 0 }}>Оформление и иконка (4 стиля)</div>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Этап 1 из 4</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7 }}>
          {styleSlots.map((st) => (
            <button
              key={st.id}
              onClick={() => onOpenModal('styleInfo', st)}
              style={{
                padding: '9px 10px',
                borderRadius: 11,
                border: st.active ? `1.5px solid ${st.color}` : '1px dashed var(--border-strong)',
                background: st.active ? 'var(--accent-soft)' : '#FAF9F6',
                textAlign: 'left',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <div style={{ position: 'relative', width: 28, height: 28, flexShrink: 0 }}>
                <img
                  src="/epos-icon.png"
                  alt="ЭПОС"
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 7,
                    filter: st.id === 'style1' ? 'hue-rotate(185deg) saturate(0.9)' : st.id === 'style3' ? 'grayscale(1)' : 'none',
                  }}
                />
                <span style={{ position: 'absolute', right: -2, bottom: -2, width: 9, height: 9, borderRadius: 99, background: st.color, border: '1.5px solid #fff' }} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {st.name}
                </div>
                <div style={{ fontSize: 10, color: st.active ? 'var(--accent-text)' : 'var(--text-muted)' }}>
                  {st.badge}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Quick Actions: Notifications/Chats, QR, Voice Assistant, Tech Support */}
      <div className="card" style={{ overflow: 'hidden' }}>
        {[
          {
            label: 'Уведомления и чаты',
            sub: `Новых событий: ${unreadNewsCount} · Сообщений: ${unreadChatsCount}`,
            onClick: () => onOpenModal('notifications'),
            icon: null,
          },
          {
            label: 'Электронный пропуск (QR СКУД)',
            sub: 'Быстрая регистрация входа и посещения кружков',
            onClick: () => onOpenModal('qr'),
            icon: <IconQr size={17} />,
          },
          {
            label: 'Голосовой помощник (Алиса / Маруся)',
            sub: 'Сгенерировать кодовое слово на 15 минут',
            onClick: () => onOpenModal('voice'),
            icon: <IconMic size={17} />,
          },
          {
            label: 'Техническая поддержка ЭПОС',
            sub: 'Отправить обращение или сообщить об ошибке',
            onClick: () => onOpenModal('support'),
            icon: null,
          },
        ].map((row, idx) => (
          <button
            key={row.label}
            onClick={row.onClick}
            style={{
              width: '100%',
              padding: '11px 13px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              textAlign: 'left',
              borderTop: idx > 0 ? '1px solid var(--border-hairline)' : 'none',
            }}
          >
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>{row.label}</div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{row.sub}</div>
            </div>
            <span style={{ color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              {row.icon}
              <IconChevron dir="right" size={15} />
            </span>
          </button>
        ))}
      </div>

      {/* Rust Performance Card */}
      <div className="card" style={{ padding: 12, background: '#14171A', color: '#FFFFFF', border: 'none' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700, color: '#6EE7B7' }}>
            <IconBolt size={14} /> Движок ЭПОС на Rust (целевая архитектура)
          </div>
          <span className="mono" style={{ fontSize: 11, color: '#A1A1AA' }}>io.github.eposre.app</span>
        </div>
        <div style={{ fontSize: 12, color: '#D4D4D8', marginTop: 6, lineHeight: 1.45 }}>
          Параллельный prefetch дневника и оценок (`tokio + reqwest`), локальный SQLite WAL кэш и мгновенное переключение экранов без фризов Java/Moxy.
        </div>
      </div>
    </div>
  );
}
