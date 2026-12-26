/* LIGHT Krusher Shizuku Repo — app.js (Compact Edition) */
(() => {
  'use strict';

  const DATA_URL = './modules.json';
  const AUTHOR = 'LIGHT Krusher';

  const CATEGORIES = {
    apk: { label: 'APK' },
    script: { label: 'Script' },
    tweak: { label: 'Tweak' },
    other: { label: 'Lainnya' }
  };

  const ICONS = {
    apk: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="6" y="2.5" width="12" height="19" rx="2.6"></rect><path d="M10.5 18.5h3"></path><path d="M12 7v6"></path><path d="m9.3 10.4 2.7 2.7 2.7-2.7"></path></svg>',
    script: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m7 8-4 4 4 4"></path><path d="m17 8 4 4-4 4"></path><path d="m14 5-4 14"></path></svg>',
    tweak: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 6h9"></path><path d="M17 6h3"></path><circle cx="15" cy="6" r="2"></circle><path d="M4 12h3"></path><path d="M11 12h9"></path><circle cx="9" cy="12" r="2"></circle><path d="M4 18h9"></path><path d="M17 18h3"></path><circle cx="15" cy="18" r="2"></circle></svg>',
    other: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v4M12 17v4M3 12h4M17 12h4"></path><circle cx="12" cy="12" r="4"></circle></svg>'
  };

  const META_ICONS = {
    size: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><path d="M7 10l5 5 5-5"></path><path d="M12 15V3"></path></svg>',
    date: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="5" width="18" height="16" rx="2"></rect><path d="M16 3v4M8 3v4M3 11h18"></path></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 4v11"></path><path d="m7.5 11 4.5 4.5 4.5-4.5"></path><path d="M5 20h14"></path></svg>'
  };

  const dateFormatter = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  const numberFormatter = new Intl.NumberFormat('id-ID');

  const state = { modules: [], filter: 'all', query: '', lastFocus: null };

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const grid = $('#module-grid');
  const searchForm = $('#search-form');
  const searchInput = $('#search-input');
  const searchClear = $('#search-clear');
  const resultSummary = $('#result-summary');
  const filters = $$('.filter');
  const modal = $('#detail-modal');

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function categoryKey(value) {
    const key = String(value || '').toLowerCase().trim();
    return CATEGORIES[key] ? key : 'other';
  }

  function categoryLabel(value) {
    return CATEGORIES[categoryKey(value)].label;
  }

  function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : dateFormatter.format(date);
  }

  function normalizeModule(raw) {
    const category = categoryKey(raw.category);
    const changelog = Array.isArray(raw.changelog)
      ? raw.changelog.map((entry) => ({
          version: entry.version || '',
          date: entry.date || '',
          changes: Array.isArray(entry.changes) ? entry.changes : []
        }))
      : [];
    return {
      id: String(raw.id || raw.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      name: raw.name || 'Tanpa Nama',
      category,
      version: raw.version || '—',
      subtitle: raw.subtitle || raw.tagline || categoryLabel(category),
      description: raw.description || raw.desc || '',
      author: raw.author || AUTHOR,
      size: raw.size || '—',
      updated: raw.updated || '',
      requires: raw.requires || raw.requirement || '—',
      tags: Array.isArray(raw.tags) ? raw.tags : [],
      file: raw.file || raw.url || '#',
      changelog
    };
  }

  function matchesQuery(mod, query) {
    if (!query) return true;
    const haystack = [
      mod.name,
      mod.subtitle,
      mod.description,
      categoryLabel(mod.category),
      mod.version,
      mod.author,
      ...mod.tags
    ].join(' ').toLowerCase();
    return query.split(/\s+/).every((word) => haystack.includes(word));
  }

  function cardTemplate(mod) {
    const cat = mod.category;
    const label = categoryLabel(cat);
    const fileName = mod.file.split('/').pop() || mod.name;
    return `
      <article class="module-card module-card--${cat}" data-category="${cat}" data-id="${escapeHtml(mod.id)}">
        <div class="module-card__top">
          <span class="badge badge--${cat}">${escapeHtml(label)}</span>
          <span class="module-card__version">${escapeHtml(mod.version)}</span>
        </div>
        <div class="module-card__identity">
          <span class="module-card__icon module-card__icon--${cat}" aria-hidden="true">${ICONS[cat]}</span>
          <div class="module-card__heading">
            <h3 class="module-card__title">${escapeHtml(mod.name)}</h3>
            <p class="module-card__subtitle">${escapeHtml(mod.subtitle)}</p>
          </div>
        </div>
        <p class="module-card__desc">${escapeHtml(mod.description)}</p>
        <div class="module-card__meta">
          <span>${META_ICONS.size}${escapeHtml(mod.size)}</span>
          <span>${META_ICONS.date}${escapeHtml(formatDate(mod.updated))}</span>
        </div>
        <div class="module-card__footer">
          <button class="btn btn--ghost" type="button" data-action="detail" aria-label="Lihat detail ${escapeHtml(mod.name)}">Detail</button>
          <a class="btn btn--primary" href="${escapeHtml(mod.file)}" download="${escapeHtml(fileName)}" aria-label="Unduh ${escapeHtml(mod.name)}">${META_ICONS.download}<span>Unduh</span></a>
        </div>
      </article>`;
  }

  function renderStats() {
    const total = state.modules.length;
    const counts = { apk: 0, script: 0, tweak: 0, other: 0 };
    let latest = '';
    const cats = new Set();

    state.modules.forEach((mod) => {
      counts[mod.category] += 1;
      cats.add(mod.category);
      if (mod.updated && (!latest || new Date(mod.updated) > new Date(latest))) latest = mod.updated;
    });

    const setText = (selector, value) => {
      $$(selector).forEach((el) => { el.textContent = value; });
    };

    setText('[data-stat="total"]', numberFormatter.format(total));
    setText('[data-stat="categories"]', numberFormatter.format(cats.size));
    setText('[data-stat="latest"]', formatDate(latest));
    setText('[data-stat="apk"]', numberFormatter.format(counts.apk));
    setText('[data-stat="script"]', numberFormatter.format(counts.script));
    setText('[data-stat="tweak"]', numberFormatter.format(counts.tweak));
    setText('[data-filter-count="all"]', numberFormatter.format(total));
    setText('[data-filter-count="apk"]', numberFormatter.format(counts.apk));
    setText('[data-filter-count="script"]', numberFormatter.format(counts.script));
    setText('[data-filter-count="tweak"]', numberFormatter.format(counts.tweak));
  }

  function renderCards() {
    grid.innerHTML = state.modules.map(cardTemplate).join('');
    grid.setAttribute('aria-busy', 'false');
  }

  function applyFilters() {
    const cards = $$('.module-card', grid);
    const query = state.query.trim().toLowerCase();
    const byId = new Map(state.modules.map((mod) => [mod.id, mod]));
    let visible = 0;

    cards.forEach((card) => {
      const mod = byId.get(card.dataset.id);
      if (!mod) return;
      const show = (state.filter === 'all' || mod.category === state.filter) && matchesQuery(mod, query);
      card.hidden = !show;
      if (show) visible += 1;
    });

    const empty = $('.empty-state', grid);
    if (empty) empty.remove();

    if (visible === 0 && state.modules.length > 0) {
      const emptyEl = document.createElement('div');
      emptyEl.className = 'empty-state';
      emptyEl.setAttribute('role', 'status');
      const reasons = [];
      if (query) reasons.push(`kata kunci <code>${escapeHtml(state.query.trim())}</code>`);
      if (state.filter !== 'all') reasons.push(`kategori <code>${escapeHtml(categoryLabel(state.filter))}</code>`);
      emptyEl.innerHTML = `<strong>Tidak ada modul yang cocok.</strong>Coba ubah atau hapus filter ${reasons.join(' dan ') || 'kamu'}.`;
      grid.appendChild(emptyEl);
    }

    const isFiltered = state.filter !== 'all' || query.length > 0;
    if (state.modules.length === 0) {
      resultSummary.textContent = 'Belum ada modul';
    } else if (!isFiltered) {
      resultSummary.textContent = `${visible} modul tersedia`;
    } else {
      resultSummary.textContent = `${visible} dari ${state.modules.length} modul`;
    }
  }

  function setFilter(filter) {
    state.filter = filter === 'all' || CATEGORIES[filter] ? filter : 'all';
    filters.forEach((btn) => {
      const active = btn.dataset.filter === state.filter;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    applyFilters();
  }

  function openDetail(mod, trigger) {
    if (!mod || !modal) return;
    state.lastFocus = trigger || document.activeElement;
    const cat = mod.category;
    const dialog = modal;

    $('#modal-tags').innerHTML = `
      <span class="badge badge--${cat}">${escapeHtml(categoryLabel(cat))}</span>
      <span class="badge badge--other">${escapeHtml(mod.version)}</span>`;

    const icon = $('#modal-icon');
    icon.className = `modal__icon modal__icon--${cat}`;
    icon.innerHTML = ICONS[cat];

    $('#modal-title').textContent = mod.name;
    $('#modal-author').textContent = mod.author;
    $('#modal-desc').textContent = mod.description;

    const facts = [
      ['Versi', mod.version],
      ['Ukuran', mod.size],
      ['Diperbarui', formatDate(mod.updated)],
      ['Kebutuhan', mod.requires],
      ['Kategori', categoryLabel(cat)]
    ];
    if (mod.tags.length) facts.push(['Tag', mod.tags.join(' · ')]);

    $('#modal-facts').innerHTML = facts.map(([label, value]) => `
      <div class="fact">
        <span class="fact__label">${escapeHtml(label)}</span>
        <span class="fact__value">${escapeHtml(value)}</span>
      </div>`).join('');

    const changelogEl = $('#modal-changelog');
    $('#modal-changelog-count').textContent = `${mod.changelog.length} versi`;
    if (mod.changelog.length === 0) {
      changelogEl.innerHTML = '<li class="changelog__empty">Belum ada catatan perubahan.</li>';
    } else {
      changelogEl.innerHTML = mod.changelog.map((entry, index) => `
        <li class="changelog__item">
          <div class="changelog__meta">
            <span class="changelog__version">${escapeHtml(entry.version || `Update ${index + 1}`)}</span>
            ${index === 0 ? '<span class="changelog__latest">Terbaru</span>' : ''}
            <span class="changelog__date">${escapeHtml(formatDate(entry.date))}</span>
          </div>
          <ul class="changelog__changes">
            ${entry.changes.map((change) => `<li>${escapeHtml(change)}</li>`).join('')}
          </ul>
        </li>`).join('');
    }

    $('#modal-file').textContent = mod.file;
    const download = $('#modal-download');
    download.href = mod.file;
    download.setAttribute('download', mod.file.split('/').pop() || mod.name);
    download.setAttribute('aria-label', `Download ${mod.name}`);

    $('#modal-scroll').scrollTop = 0;
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    document.documentElement.classList.add('modal-open');
  }

  function closeDetail() {
    if (!modal || !modal.open) return;
    if (typeof modal.close === 'function') modal.close();
    else modal.removeAttribute('open');
  }

  function bindEvents() {
    filters.forEach((btn) => btn.addEventListener('click', () => setFilter(btn.dataset.filter || 'all')));

    searchForm.addEventListener('submit', (event) => {
      event.preventDefault();
      searchInput.blur();
    });

    searchInput.addEventListener('input', () => {
      state.query = searchInput.value;
      searchClear.hidden = state.query.length === 0;
      applyFilters();
    });

    searchClear.addEventListener('click', () => {
      searchInput.value = '';
      state.query = '';
      searchClear.hidden = true;
      applyFilters();
      searchInput.focus();
    });

    document.addEventListener('keydown', (event) => {
      const target = event.target;
      const typing = target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (event.key === '/' && !typing && !modal.open) {
        event.preventDefault();
        searchInput.focus();
        searchInput.select();
      }
      if (event.key === 'Escape' && document.activeElement === searchInput && searchInput.value) {
        searchInput.value = '';
        state.query = '';
        searchClear.hidden = true;
        applyFilters();
      }
    });

    grid.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      if (target.closest('a')) return;
      const card = target.closest('.module-card');
      if (!card || card.classList.contains('module-card--skeleton')) return;
      const mod = state.modules.find((item) => item.id === card.dataset.id);
      if (mod) openDetail(mod, target.closest('[data-action="detail"]') || card);
    });

    if (modal) {
      $('#modal-close').addEventListener('click', closeDetail);
      modal.addEventListener('click', (event) => {
        if (event.target === modal) closeDetail();
      });
      modal.addEventListener('close', () => {
        document.documentElement.classList.remove('modal-open');
        if (state.lastFocus instanceof HTMLElement) state.lastFocus.focus({ preventScroll: true });
      });
    }
  }

  async function loadModules() {
    try {
      const response = await fetch(DATA_URL, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (!Array.isArray(data)) throw new Error('Format modules.json tidak valid');
      state.modules = data.map(normalizeModule);
      renderStats();
      renderCards();
      applyFilters();
    } catch (error) {
      console.error('Gagal memuat katalog:', error);
      grid.setAttribute('aria-busy', 'false');
      grid.innerHTML = '<div class="empty-state"><strong>Katalog gagal dimuat.</strong>Pastikan <code>modules.json</code> bisa diakses, lalu muat ulang halaman.</div>';
      resultSummary.textContent = 'Katalog gagal dimuat';
    }
  }

  function init() {
    const year = $('#year');
    if (year) year.textContent = String(new Date().getFullYear());
    bindEvents();
    loadModules();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
