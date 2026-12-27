import React, { useState } from 'react';
import { LIBRARY_MATERIALS } from '../data/mockEposData';
import { IconBookmark, IconDownload, IconSearch } from './Icons';

export default function LibraryScreen({
  favorites,
  downloadedIds,
  onToggleFavorite,
  onToggleDownload,
  onOpenMaterial,
}) {
  const [query, setQuery] = useState('');
  const [section, setSection] = useState('catalog'); // 'catalog' | 'fav' | 'offline' | 'rec'
  const [typeFilter, setTypeFilter] = useState('Все');

  const types = ['Все', 'Учебник', 'Тест', 'Видеоурок', 'Сценарий', 'Интерактив'];

  const filtered = LIBRARY_MATERIALS.filter((item) => {
    const matchesSearch =
      !query.trim() ||
      item.title.toLowerCase().includes(query.toLowerCase()) ||
      item.subject.toLowerCase().includes(query.toLowerCase()) ||
      item.author.toLowerCase().includes(query.toLowerCase());
    const matchesType = typeFilter === 'Все' || item.type === typeFilter;
    const matchesSection =
      section === 'catalog' ||
      (section === 'fav' && favorites.includes(item.id)) ||
      (section === 'offline' && downloadedIds.includes(item.id)) ||
      (section === 'rec' && item.recommended);
    return matchesSearch && matchesType && matchesSection;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Search Bar */}
      <div
        className="card"
        style={{
          padding: '6px 12px',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <span style={{ color: 'var(--text-muted)', display: 'flex' }}>
          <IconSearch size={17} />
        </span>
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Поиск учебников, тестов, сценариев..."
          style={{
            flex: 1,
            border: 'none',
            outline: 'none',
            background: 'transparent',
            padding: '5px 0',
            fontSize: 14,
            color: 'var(--text-primary)',
          }}
        />
        {query && (
          <button onClick={() => setQuery('')} style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>
            Очистить
          </button>
        )}
      </div>

      {/* Sections strip */}
      <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2 }}>
        <button className={`chip-btn ${section === 'catalog' ? 'active' : ''}`} onClick={() => setSection('catalog')}>
          Каталог ({LIBRARY_MATERIALS.length})
        </button>
        <button className={`chip-btn ${section === 'fav' ? 'active' : ''}`} onClick={() => setSection('fav')}>
          Избранное ({favorites.length})
        </button>
        <button className={`chip-btn ${section === 'offline' ? 'active' : ''}`} onClick={() => setSection('offline')}>
          Офлайн ({downloadedIds.length})
        </button>
        <button className={`chip-btn ${section === 'rec' ? 'active' : ''}`} onClick={() => setSection('rec')}>
          От учителей
        </button>
      </div>

      {/* Material Type Filter Chips */}
      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
        {types.map((t) => (
          <button
            key={t}
            onClick={() => setTypeFilter(t)}
            style={{
              padding: '4px 9px',
              borderRadius: 8,
              fontSize: 11.5,
              fontWeight: 600,
              background: typeFilter === t ? 'var(--accent-soft)' : 'transparent',
              color: typeFilter === t ? 'var(--accent-text)' : 'var(--text-muted)',
              border: typeFilter === t ? '1px solid rgba(13,110,91,0.22)' : '1px solid var(--border-hairline)',
            }}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Materials Grid */}
      {filtered.length === 0 ? (
        <div className="card" style={{ padding: '26px 16px', textAlign: 'center', color: 'var(--text-muted)' }}>
          Ничего не найдено по выбранным фильтрам
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {filtered.map((item) => {
            const isFav = favorites.includes(item.id);
            const isDown = downloadedIds.includes(item.id);
            return (
              <div
                key={item.id}
                className="card"
                style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 9 }}
              >
                <div style={{ display: 'flex', gap: 11, alignItems: 'flex-start' }}>
                  {/* Crisp Typographic Cover Tile */}
                  <button
                    onClick={() => onOpenMaterial(item)}
                    style={{
                      width: 58,
                      height: 74,
                      borderRadius: 10,
                      flexShrink: 0,
                      background: item.accent,
                      color: '#FFFFFF',
                      padding: 7,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      textAlign: 'left',
                    }}
                  >
                    <span style={{ fontSize: 9, fontWeight: 700, textTransform: 'uppercase', opacity: 0.85 }}>
                      {item.type}
                    </span>
                    <span style={{ fontSize: 11, fontWeight: 700, lineHeight: 1.15 }}>
                      {item.subject}
                    </span>
                  </button>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      onClick={() => onOpenMaterial(item)}
                      style={{ fontSize: 14, fontWeight: 700, lineHeight: 1.28, cursor: 'pointer' }}
                    >
                      {item.title}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 3 }}>
                      {item.author} · {item.grade}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, fontSize: 11.5 }}>
                      <span className="mono" style={{ fontWeight: 600, color: 'var(--amber-text)' }}>
                        ★ {item.rating.toFixed(1)}
                      </span>
                      <span style={{ color: 'var(--text-muted)' }}>· {item.sizeMb} МБ</span>
                      {isDown && (
                        <span style={{ fontSize: 10.5, fontWeight: 600, padding: '1px 6px', borderRadius: 999, background: 'var(--green-soft)', color: 'var(--green-text)' }}>
                          В кэше
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 7, borderTop: '1px solid var(--border-hairline)', paddingTop: 8 }}>
                  <button
                    onClick={() => onOpenMaterial(item)}
                    className="secondary-btn"
                    style={{ flex: 1, padding: '7px 10px', fontSize: 12.5 }}
                  >
                    Открыть
                  </button>
                  <button
                    onClick={() => onToggleFavorite(item.id)}
                    className="icon-btn"
                    style={{
                      width: 36,
                      height: 34,
                      color: isFav ? 'var(--amber-text)' : 'var(--text-secondary)',
                      background: isFav ? 'var(--amber-soft)' : 'var(--bg-surface)',
                    }}
                    title="В избранное"
                  >
                    <IconBookmark size={16} filled={isFav} />
                  </button>
                  <button
                    onClick={() => onToggleDownload(item.id)}
                    className="icon-btn"
                    style={{
                      width: 36,
                      height: 34,
                      color: isDown ? 'var(--accent-text)' : 'var(--text-secondary)',
                      background: isDown ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    }}
                    title={isDown ? 'Удалить из офлайн-кэша' : 'Скачать в кэш'}
                  >
                    <IconDownload size={16} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
