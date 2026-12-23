/* UI-контроллер CheckGeo v3 — чистый 1-кнопочный поток + автосбор Яндекс Карт / 2ГИС / сайта */
(function () {
  'use strict';

  const STORAGE_KEY = 'checkgeo_state_v3';
  const $ = (id) => document.getElementById(id);

  /* Готовый ответ на один настоящий отзыв — бесплатный образец (те же правила, что в платном отчёте) */
  function sampleReply(rv, pt) {
    const first = String(rv.author || '').trim().split(/\s+/)[0] || '';
    const who = first && !/инкогнито|аноним|пользовател|гость|user/i.test(first) && /^[А-ЯЁA-Z][а-яёa-z-]{1,20}$/.test(first) ? first + ', ' : '';
    const area = String(pt.district || '').split(',').map(x => x.trim()).filter(Boolean).slice(-1)[0] || '';
    const where = area && area.length < 40 ? ` (${area})` : '';
    const txt = String(rv.text || '').toLowerCase();
    if (Number(rv.rating) && Number(rv.rating) <= 3) {
      return `${who}спасибо, что написали прямо. Нам жаль, что так вышло. Хотим разобраться: позвоните, пожалуйста, ${pt.phone ? 'по номеру ' + pt.phone : 'нам'} или напишите удобное время — администратор свяжется с вами сегодня.`.replace(/^./, c => c.toUpperCase());
    }
    const topic = /педагог|преподават|учител|тренер|мастер|врач|специалист/.test(txt) ? 'Передадим ваши слова команде — им очень важно это слышать.'
      : /сын|доч|ребен|ребён|дет/.test(txt) ? 'Здорово, что ребёнку интересно — ради этого мы и работаем.'
      : /атмосфер|уют|чист|удобн/.test(txt) ? 'Приятно, что у нас комфортно — стараемся, чтобы так было каждый раз.'
      : 'Очень приятно читать такие отзывы.';
    return `${who}спасибо за отзыв! ${topic} Ждём вас снова в «${pt.name || 'нашей точке'}»${where}.`.replace(/^./, c => c.toUpperCase());
  }

  function pluralWord(n, one, few, many) {
    const a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmtRub(n) {
    return Math.round(Number(n) || 0).toLocaleString('ru-RU') + ' ₽';
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  async function copyText(text, successMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      showToast(successMsg || 'Скопировано в буфер');
    } catch (_) {
      showToast('Не удалось скопировать — выделите текст вручную');
    }
  }

  /* =====================================================================
   * РЕЖИМ 1: АВТОНОМНЫЙ «УМНЫЙ ПОМОЩНИК ОТЗЫВА» ДЛЯ КЛИЕНТА (?review=...)
   * ===================================================================== */
  function initCustomerReviewMode(token) {
    const data = KartaEngine.decodePayload(token);
    $('main-app').classList.add('hidden');
    const root = $('review-helper-view');
    root.classList.remove('hidden');

    if (!data || !data.n) {
      root.innerHTML = `<div class="review-card"><h1>Ссылка устарела</h1><p style="margin-top:8px;color:var(--muted);">Попросите у администратора свежий QR-код или вернитесь на главную страницу.</p><div class="btn-row"><a class="btn btn-primary" href="./">Открыть CheckGeo</a></div></div>`;
      return;
    }

    const niche = KartaData.NICHES[data.k] || KartaData.NICHES.other;
    const yandexLink = /^\d+$/.test(data.y || '')
      ? `https://yandex.ru/maps/org/${data.y}/reviews/?add-review=true`
      : (data.y || '');
    const gisLink = /^\d+$/.test(data.g || '')
      ? `https://2gis.ru/firm/${data.g}/tab/reviews/addreview`
      : (data.g || '');
    const contactLink = (data.c || '').trim();

    document.title = `Оставить отзыв — ${data.n}`;

    let mood = 'good';
    const selectedTags = new Set([niche.reviewTags[0], niche.reviewTags[1]]);
    let customNote = '';

    function buildDraftText() {
      const picked = Array.from(selectedTags);
      const parts = [];
      if (picked.length === 1) {
        parts.push(`Очень понравилось в «${data.n}»: ${picked[0].toLowerCase()}.`);
      } else if (picked.length >= 2) {
        const last = picked[picked.length - 1].toLowerCase();
        const rest = picked.slice(0, -1).map(t => t.toLowerCase()).join(', ');
        parts.push(`Отличные впечатления от «${data.n}» — ${rest} и ${last}.`);
      } else {
        parts.push(`Остались очень довольны визитом в «${data.n}»!`);
      }
      if (customNote.trim()) parts.push(customNote.trim());
      parts.push('Смело рекомендуем!');
      return parts.join(' ');
    }

    function renderHelper() {
      const draft = buildDraftText();
      const mapButtons = [];
      if (yandexLink) mapButtons.push(`<button type="button" class="btn btn-primary" style="width:100%;" data-open-map="${esc(yandexLink)}">Скопировать текст и открыть Яндекс Карты ↗</button>`);
      if (gisLink) mapButtons.push(`<button type="button" class="btn btn-dark" style="width:100%;" data-open-map="${esc(gisLink)}">Скопировать текст и открыть 2ГИС ↗</button>`);
      if (!mapButtons.length) mapButtons.push(`<button type="button" class="btn btn-primary" style="width:100%;" id="btn-only-copy">Скопировать текст отзыва</button>`);

      // Отзыв пишет сам клиент — своими словами. Готовый текст за клиента Яндекс отсекает как накрутку,
      // поэтому даём подсказки, о чём написать, и одинаковый путь к публичному отзыву для всех
      const reviewLinks = [];
      if (yandexLink) reviewLinks.push(`<a class="btn btn-primary" style="width:100%;" href="${esc(yandexLink)}" target="_blank" rel="noopener">Оставить отзыв в Яндекс Картах ↗</a>`);
      if (gisLink) reviewLinks.push(`<a class="btn btn-dark" style="width:100%;" href="${esc(gisLink)}" target="_blank" rel="noopener">Оставить отзыв в 2ГИС ↗</a>`);
      root.innerHTML = `
        <div class="review-card">
          <h1>Как прошёл ваш визит в «${esc(data.n)}»?</h1>
          <p class="hint" style="margin:8px 0 12px;">Ваш отзыв помогает другим выбрать. Пара фраз своими словами — например:</p>
          <ul class="review-prompts">
            <li>Что понравилось или запомнилось?</li>
            <li>Кто помог — имя мастера, педагога, администратора?</li>
            <li>Что получилось в итоге?</li>
          </ul>
          <div style="display:flex;flex-direction:column;gap:8px;margin-top:14px;">${reviewLinks.join('') || '<p class="hint">Ссылка на отзыв не указана — спросите администратора.</p>'}</div>
          <p class="hint" style="margin-top:16px;">Что-то не так? ${contactLink ? `<a href="${esc(contactLink)}" target="_blank" rel="noopener">Напишите руководителю</a> — разберёмся сегодня.` : 'Скажите администратору — разберёмся сегодня.'}</p>
          <p class="hint" style="text-align:center;margin-top:18px;font-size:12px;">Сделано в <a href="./">CheckGeo</a> · Честные отзывы реальных клиентов</p>
        </div>
      `;

      root.querySelectorAll('[data-mood]').forEach(btn => btn.addEventListener('click', () => { mood = btn.getAttribute('data-mood'); renderHelper(); }));
      root.querySelectorAll('[data-tag]').forEach(btn => btn.addEventListener('click', () => {
        const t = btn.getAttribute('data-tag');
        if (selectedTags.has(t)) selectedTags.delete(t); else selectedTags.add(t);
        renderHelper();
      }));
      const extraInput = $('rh-extra');
      if (extraInput) {
        extraInput.addEventListener('input', () => {
          customNote = extraInput.value;
          const draftEl = $('rh-draft');
          if (draftEl) draftEl.value = buildDraftText();
        });
      }
      root.querySelectorAll('[data-open-map]').forEach(btn => btn.addEventListener('click', async () => {
        const url = btn.getAttribute('data-open-map');
        const txt = ($('rh-draft') && $('rh-draft').value) || buildDraftText();
        await copyText(txt, 'Текст скопирован! Вставьте его в форму отзыва');
        window.open(url, '_blank', 'noopener');
      }));
      const onlyCopy = $('btn-only-copy');
      if (onlyCopy) onlyCopy.addEventListener('click', () => copyText(($('rh-draft') && $('rh-draft').value) || buildDraftText(), 'Текст отзыва скопирован!'));
    }

    renderHelper();
  }

  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.has('review')) {
    initCustomerReviewMode(urlParams.get('review'));
    return;
  }

  /* =====================================================================
   * РЕЖИМ 2: ОСНОВНОЕ ПРИЛОЖЕНИЕ CHECKGEO v3 (ФОКУСНЫЙ ПОТОК)
   * ===================================================================== */
  function createBlankPoint() {
    return {
      id: 'pt-' + Date.now(),
      isDemo: false,
      name: '',
      niche: 'other',
      city: '',
      district: '',
      yandexUrl: '',
      gisUrl: '',
      siteUrl: '',
      tgContact: '',
      rating: 4.7,
      reviewsCount: 18,
      recentReviews30d: 1,
      replyRate: 40,
      photosCount: 20,
      verified: false,
      rubricMatchesLeaders: false,
      servicesUpdated: false,
      hasOnlineBooking: false,
      hasNewsStories: false,
      hasCompetitorAds: false,
      hasDuplicates: false,
      hasOwnerAccess: true,
      has2gisSynced: false,
      hasOtherDirs: false,
      leaderRating: 5.0,
      leaderReviews: 90,
      avgCheck: 5000,
      ltvMonths: 6,
      monthlyDemand: 1000,
      doneSteps: {},
      lookupNotice: '',
      lookupOk: false
    };
  }

  function defaultState() {
    return {
      hasRunCheck: false,
      point: createBlankPoint(),
      findingFilter: 'all',
      activeProTab: 'qr',
      qrMode: 'helper',
      tentTheme: 'yellow',
      tentCta: 'Понравилось у нас? Поделитесь за 30 секунд!',
      shortScriptLink: true
    };
  }

  function loadState() {
    let st = defaultState();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.point && !parsed.point.isDemo && (parsed.point.name || parsed.point.yandexUrl)) {
          st = Object.assign(st, parsed);
          st.point = Object.assign(createBlankPoint(), parsed.point);
        }
      }
    } catch (_) {}

    if (window.location.hash && window.location.hash.startsWith('#share=')) {
      const payload = KartaEngine.decodePayload(window.location.hash.slice(7));
      if (payload && payload.name) {
        st.point = Object.assign(createBlankPoint(), payload, { isDemo: false });
        st.hasRunCheck = true;
        history.replaceState(null, '', window.location.pathname + window.location.search);
        setTimeout(() => showToast(`Открыт отчёт по точке «${payload.name}»`), 300);
      }
    }
    return st;
  }

  let state = loadState();

  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
  }

  function getPoint() {
    if (!state.point) state.point = createBlankPoint();
    if (!state.point.doneSteps) state.point.doneSteps = {};
    return state.point;
  }

  function getBackendUrl() {
    return (window.KARTA_CONFIG && window.KARTA_CONFIG.backendUrl)
      ? window.KARTA_CONFIG.backendUrl.replace(/\/+$/, '')
      : '';
  }

  function trackEvent(event, meta) {
    const api = getBackendUrl();
    if (!api) return;
    try {
      fetch(`${api}/api/telemetry/event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ app: 'kartachek', event, meta: meta || {} }),
        keepalive: true
      }).catch(() => {});
    } catch (_) {}
  }

  function syncTapChipsVisual() {
    document.querySelectorAll('.tap-chip').forEach(lbl => {
      const cb = lbl.querySelector('input[type="checkbox"]');
      if (cb) lbl.classList.toggle('checked', cb.checked);
    });
  }

  function initStaticControls() {
    $('f-niche').innerHTML = Object.values(KartaData.NICHES)
      .map(n => `<option value="${esc(n.id)}">${esc(n.label)}</option>`)
      .join('');
  }

  function populateFormFromPoint(pt) {
    $('quick-url').value = pt.yandexUrl || pt.gisUrl || '';
    $('quick-site').value = pt.siteUrl || '';

    $('f-name').value = pt.name || '';
    $('f-niche').value = pt.niche || 'other';
    $('f-city').value = pt.city || '';
    $('f-district').value = pt.district || '';
    $('f-yandex-url').value = pt.yandexUrl || '';
    $('f-gis-url').value = pt.gisUrl || '';
    $('f-site-url').value = pt.siteUrl || '';
    $('f-rating').value = pt.rating != null ? pt.rating : '';
    $('f-reviews').value = pt.reviewsCount != null ? pt.reviewsCount : '';
    $('f-recent30').value = pt.recentReviews30d != null ? pt.recentReviews30d : '';
    $('f-reply-rate').value = pt.replyRate != null ? pt.replyRate : '';
    $('f-photos').value = pt.photosCount != null ? pt.photosCount : '';
    $('f-leader-reviews').value = pt.leaderReviews != null ? pt.leaderReviews : '';
    $('f-check').value = pt.avgCheck != null ? pt.avgCheck : '';
    $('f-tg').value = pt.tgContact || '';

    $('c-verified').checked = !!pt.verified;
    $('c-rubric').checked = !!pt.rubricMatchesLeaders;
    $('c-services').checked = !!pt.servicesUpdated;
    $('c-booking').checked = !!pt.hasOnlineBooking;
    $('c-news').checked = !!pt.hasNewsStories;
    $('c-owner').checked = !!pt.hasOwnerAccess;
    $('c-2gis').checked = !!pt.has2gisSynced;
    $('c-dirs').checked = !!pt.hasOtherDirs;
    $('c-comp-ads').checked = !!pt.hasCompetitorAds;
    $('c-dupes').checked = !!pt.hasDuplicates;
    syncTapChipsVisual();
  }

  const UNKNOWN_BY_INPUT = {
    'c-verified': 'verified', 'c-rubric': 'rubricMatchesLeaders', 'c-services': 'servicesUpdated',
    'c-booking': 'hasOnlineBooking', 'c-news': 'hasNewsStories', 'c-2gis': 'has2gisSynced', 'c-dirs': 'hasOtherDirs',
    'f-rating': 'reviews', 'f-reviews': 'reviews', 'f-recent30': 'reviews', 'f-reply-rate': 'reviews', 'f-photos': 'photosCount'
  };

  function syncPointFromManualForm(touchedId) {
    const pt = getPoint();
    if (touchedId && pt.unknown && UNKNOWN_BY_INPUT[touchedId]) delete pt.unknown[UNKNOWN_BY_INPUT[touchedId]];
    const niche = KartaData.NICHES[$('f-niche').value] || KartaData.NICHES.other;
    pt.isDemo = false;
    pt.name = $('f-name').value.trim();
    pt.niche = niche.id;
    pt.city = $('f-city').value.trim();
    pt.district = $('f-district').value.trim();
    pt.yandexUrl = $('f-yandex-url').value.trim();
    pt.gisUrl = $('f-gis-url').value.trim();
    pt.siteUrl = $('f-site-url').value.trim();
    pt.tgContact = $('f-tg').value.trim();
    pt.rating = Math.min(5, Math.max(0, parseFloat($('f-rating').value) || 0));
    pt.reviewsCount = Math.max(0, parseInt($('f-reviews').value, 10) || 0);
    pt.recentReviews30d = Math.max(0, parseInt($('f-recent30').value, 10) || 0);
    pt.replyRate = Math.min(100, Math.max(0, parseInt($('f-reply-rate').value, 10) || 0));
    pt.photosCount = Math.max(0, parseInt($('f-photos').value, 10) || 0);
    pt.leaderReviews = Math.max(1, parseInt($('f-leader-reviews').value, 10) || niche.benchLeaderReviews);
    if (touchedId === 'f-leader-reviews') pt.leaderFromData = true;
    pt.avgCheck = Math.max(100, parseInt($('f-check').value, 10) || niche.defaultCheck);
    pt.ltvMonths = niche.defaultLtvMonths;
    pt.monthlyDemand = niche.defaultMonthlyDemand;

    pt.verified = $('c-verified').checked;
    pt.rubricMatchesLeaders = $('c-rubric').checked;
    pt.servicesUpdated = $('c-services').checked;
    pt.hasOnlineBooking = $('c-booking').checked;
    pt.hasNewsStories = $('c-news').checked;
    pt.hasOwnerAccess = $('c-owner').checked;
    pt.has2gisSynced = $('c-2gis').checked;
    pt.hasOtherDirs = $('c-dirs').checked;
    pt.hasCompetitorAds = $('c-comp-ads').checked;
    pt.hasDuplicates = $('c-dupes').checked;
    syncTapChipsVisual();
    saveState();
    return pt;
  }

  /* Всплеск отзывов: за 30 дней пришло намного больше, чем в среднем раньше (Яндекс такие пачки фильтрует). */
  function detectReviewSpike(sem) {
    const recent = Number(sem && sem.recent30d) || 0;
    const total = Number(sem && sem.totalParsed) || 0;
    if (recent < 8 || !sem.oldestDate) return null;
    const months = Math.max(1, Math.round((Date.now() - new Date(sem.oldestDate).getTime()) / (30.4 * 864e5)) - 1);
    const prevAvg = Math.max(0, (total - recent) / months);
    if (recent < Math.max(4, prevAvg * 4)) return null;
    return { recent, prevAvg: Math.max(1, Math.round(prevAvg)) };
  }

  async function runOneClickCardCheck() {
    const errEl = $('form-error');
    errEl.classList.add('hidden');

    const rawUrlOrText = ($('quick-url').value || '').trim();
    let rawSite = ($('quick-site').value || '').trim();
    // В главное поле можно вставить и название с городом: «Инжинириум, Москва» — карточку найдём сами
    let rawNameCity = '';

    if (!rawUrlOrText && !rawSite) {
      errEl.textContent = 'Вставьте ссылку на свою точку в Яндекс Картах — или напишите название и город.';
      errEl.classList.remove('hidden');
      $('quick-url').focus();
      return;
    }

    const pt = createBlankPoint();
    let pastedDetected = false;
    let pastedPatch = {};

    // Если пользователь вставил в поле ссылки целиком скопированный текст карточки — парсим его!
    if (rawUrlOrText.length > 140 || /\n/.test(rawUrlOrText)) {
      const parsed = KartaEngine.parsePastedCardText(rawUrlOrText);
      if (parsed.detected) { Object.assign(pt, parsed.patch); pastedDetected = true; pastedPatch = parsed.patch; }
    } else if (/yandex\./i.test(rawUrlOrText)) {
      pt.yandexUrl = /^https?:\/\//i.test(rawUrlOrText) ? rawUrlOrText : 'https://' + rawUrlOrText;
    } else if (/2gis\./i.test(rawUrlOrText)) {
      pt.gisUrl = /^https?:\/\//i.test(rawUrlOrText) ? rawUrlOrText : 'https://' + rawUrlOrText;
    } else if (rawUrlOrText && /\.[a-zа-яё]{2,}/i.test(rawUrlOrText) && !rawSite) {
      rawSite = rawUrlOrText;
    } else if (rawUrlOrText) {
      rawNameCity = rawUrlOrText;
    }

    if (rawNameCity) {
      const parts = rawNameCity.split(',').map(s => s.trim()).filter(Boolean);
      if (!pt.name && parts[0]) pt.name = parts[0];
      if (parts.length > 1) pt.city = parts[1];
      if (parts.length > 2) pt.district = parts.slice(2).join(', ');
    }
    if (rawSite) {
      pt.siteUrl = /^https?:\/\//i.test(rawSite) ? rawSite : 'https://' + rawSite;
    }

    const btn = $('btn-check-card-now');
    btn.disabled = true;
    btn.textContent = 'Проверяем…';
    const chips = [];

    const api = getBackendUrl();
    if (api && (pt.yandexUrl || pt.name || pt.siteUrl)) {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 28000);
        const r = await fetch(`${api}/api/geo/lookup`, {
          method: 'POST',
          signal: ctrl.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            yandexUrl: pt.yandexUrl,
            query: pt.name,
            city: pt.city,
            district: pt.district,
            niche: pt.niche,
            siteUrl: pt.siteUrl
          })
        });
        clearTimeout(t);
        const data = await r.json();
        if (r.ok && data.ok) {
          if (data.yandexCard && data.yandexCard.ok) {
            const m = data.yandexCard.meta || {};
            const sem = data.yandexCard.semantics || {};
            // Карточка — источник правды: имя и адрес берём из неё, а не из поля, оставшегося от прошлой проверки
            if (m.title) pt.name = m.title;
            if (m.address) pt.district = m.address;
            pt.city = Cities.find(m.address)[0] || Cities.canon(m.locality) || pt.city;
            // Карточку нашли сами (по названию или сайту) — запоминаем ссылку и как нашли
            if (!pt.yandexUrl && m.orgId) pt.yandexUrl = `https://yandex.ru/maps/org/${m.orgId}/`;
            pt.cardMatch = data.cardMatch || null;
            const detectedNiche = KartaEngine.detectNicheFromText([m.title, ...(m.categories || []), pt.name].filter(Boolean).join(' '));
            if (detectedNiche) pt.niche = detectedNiche;
            if (m.rating != null) pt.rating = Number(m.rating);
            if (m.reviewCount != null) pt.reviewsCount = Number(m.reviewCount);
            if (sem.recent30d != null) pt.recentReviews30d = Number(sem.recent30d);
            if (sem.replyRate != null) pt.replyRate = Number(sem.replyRate);
            if (m.photoCount != null) pt.photosCount = Number(m.photoCount);
            if (m.hasBooking) pt.hasOnlineBooking = true;
            pt.bookingOnlyInAd = !!m.bookingOnlyInAd;
            pt.bookingButton = m.bookingButton || '';
            if (m.hasStories) pt.hasNewsStories = true;
            if (m.hasCompetitorAds) pt.hasCompetitorAds = true;
            if (m.isVerified || m.hasGoodPlace) pt.verified = true;
            if (Array.isArray(m.categories) && m.categories.length >= 2) pt.rubricMatchesLeaders = true;
            if (!pt.siteUrl && Array.isArray(m.urls) && m.urls[0]) pt.siteUrl = m.urls[0];
            if (!pt.tgContact && Array.isArray(m.socialLinks)) {
              const tg = m.socialLinks.find(s => /telegram/i.test(s.type || '') && s.href);
              if (tg) pt.tgContact = tg.href;
            }
            pt.unansweredRecent30d = Number(sem.unansweredRecent30d) || 0;
            pt.unansweredTotal = Number(sem.unansweredTotal) || 0;
            pt.unansweredNegative12m = Number(sem.unansweredNegative12m) || 0;
            // Для превью полного отчёта: реальные отзывы без ответа и темы отзывов этой точки
            pt.unansweredSample = (sem.unansweredReviews || []).slice(0, 4).map(r => ({ author: r.author || '', rating: r.rating, text: String(r.text || '').slice(0, 160) }));
            pt.themes = { strong: (sem.strongThemes || []).slice(0, 3), gap: (sem.gapThemes || []).slice(0, 4), total: Number(sem.totalParsed) || 0 };
            // Измеренное прямо из карточки: прайс, атрибуты, конкурент на карточке, «Хорошее место»
            if (m.priceItems) { pt.priceItems = m.priceItems; pt.servicesUpdated = m.priceItems.count >= 2; pt.pricesMeasured = true; }
            if (m.attributes) {
              const kinds = (m.attributes.kinds || []).filter(k => !/групп|индивид/i.test(k));
              pt.missingAttrs = [!(m.attributes.ages || []).length ? 'возраст' : '', !kinds.length ? 'вид занятий' : ''].filter(Boolean);
            }
            pt.competitorOnCard = m.competitorOnCard || '';
            if (m.competitorOnCard) pt.hasCompetitorAds = true;
            pt.goodPlaceYear = m.goodPlaceYear || '';
            pt.verified = !!m.isVerified;
            pt.reviewSpike = detectReviewSpike(sem);
            pt.httpOnlyUrl = !!m.httpOnlyUrl;
            if (!m.hasBooking && Array.isArray(m.socialLinks) && m.socialLinks.some(s => /telegram|whatsapp|max|viber/i.test(s.type || '') && s.href)) pt.hasMessengerLink = true;
            pt.lookupOk = true;
            const unansNote = sem.unansweredRecent30d >= 2 ? ` ⚠ На ${sem.unansweredRecent30d} свежих отзывов за месяц нет ответа!` : '';
            pt.lookupNotice = `Данные загружены прямо с Яндекс Карт: рейтинг ${pt.rating}, ${pt.reviewsCount} ${plural(pt.reviewsCount, 'отзыв', 'отзыва', 'отзывов')} (${pt.recentReviews30d} за 30 дней), ответы ${pt.replyRate}%.${unansNote}`;
            chips.push(`✓ Яндекс Карты: ${pt.rating} ★ · ${pt.reviewsCount} отз.`);
            if (m.httpOnlyUrl) chips.push('⚠ В Я.Картах сайт указан через http:// (нужен https:// + UTM)');
            const yPh = String(m.phones?.[0] || '').replace(/\D/g, '').slice(-10);
            const sPhList = (data.siteReport?.phones || []).map(x => String(x).replace(/\D/g, '').slice(-10)).filter(Boolean);
            if (yPh.length === 10 && sPhList.length && !sPhList.includes(yPh)) {
              pt.napConflict = { card: m.phones[0], site: data.siteReport.phones[0] };
              chips.push(`⚠ Разные телефоны: Я.Карты ${m.phones[0]} vs сайт ${data.siteReport.phones[0]}`);
            }
          } else if (pt.yandexUrl && data.yandexCard && data.yandexCard.captchaBlocked) {
            pt.lookupOk = false;
            pt.lookupNotice = 'Яндекс Карты запросили капчу при авточтении — QR-код уже готов, а для точного индекса уточните 4 цифры ниже или вставьте текст карточки.';
            chips.push('⚠ Яндекс запросил капчу — можно уточнить цифры вручную');
          } else if (!pt.yandexUrl) {
            pt.lookupOk = false;
            pt.lookupNotice = 'Показана базовая оценка — чтобы подтянуть точный рейтинг, отзывы и готовый QR-код, добавьте ссылку на Яндекс Карты или уточните 4 цифры в блоке ниже.';
          }

          if (data.mapsVisibility && data.mapsVisibility.ok) {
            const mv = data.mapsVisibility;
            pt.maps = mv;
            const okR = (mv.rankings || []).filter(r => r.ok);
            // Настоящий лидер района вместо ориентира ниши
            // Лидер — тот, кто стоит выше вас по главному запросу (включая рекламу); если вы первые — ближайший сосед ниже
            const r0 = okR[0];
            const youIdx = r0.top.findIndex(x => x.isYou || x.isBrand);
            const aboveList = (youIdx > 0 ? r0.top.slice(0, youIdx) : []).filter(x => !x.isBrand);
            const leader = aboveList.length
              ? aboveList.sort((a, b) => (b.reviewCount || 0) - (a.reviewCount || 0))[0]
              : r0.top.filter(x => !x.isBrand)[youIdx >= 0 ? youIdx : 0];
            if (leader && leader.reviewCount) { pt.leaderReviews = leader.reviewCount; pt.leaderName = leader.title; pt.leaderFromData = true; }
            // Рубрика как у лидеров: сравниваем с первой рубрикой трёх первых соседей без рекламы
            const myCats = new Set(((data.yandexCard && data.yandexCard.meta && data.yandexCard.meta.categories) || []).map(c => String(c).toLowerCase()));
            const leadCats = okR.flatMap(r => r.top.filter(x => !x.isBrand && !x.isAd).slice(0, 3)).map(x => String((x.categories || [])[0] || '').toLowerCase()).filter(Boolean);
            if (myCats.size && leadCats.length) pt.rubricMatchesLeaders = leadCats.some(c => myCats.has(c)) || [...myCats].some(c => leadCats.includes(c));
            pt.rubricMeasured = !!(myCats.size && leadCats.length);
            const own = (mv.brandCards || []).filter(c => c.sameNiche);
            // Несколько карточек у сети — норма. Ошибка — две на один адрес или разные названия (так же считает платный отчёт)
            const ckey = x => String(x || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/g, ' ').trim();
            const ownAddrs = own.map(c => ckey(c.address)).filter(Boolean);
            const sameAddr = new Set(ownAddrs).size < ownAddrs.length;
            const namesDiffer = new Set(own.map(c => ckey(c.title))).size > 1;
            if (own.length >= 2 && (sameAddr || namesDiffer)) pt.brandSplit = { sameAddr, cards: own.length, ratingCount: mv.brandTotals.ratingCount, reviewCount: mv.brandTotals.reviewCount, list: own.slice(0, 6).map(c => `«${c.title}» (${String(c.address || '').replace(/^Москва,\s*/, '')}) — ${c.rating ? c.rating.toFixed(1) : 'без рейтинга'}, ${c.ratingCount || 0} ${plural(c.ratingCount || 0, 'оценка', 'оценки', 'оценок')}`) };
            else pt.brandSplit = null;
            const best = okR.filter(r => r.position).sort((a, b) => a.position - b.position)[0];
            if (best) chips.push(`✓ В выдаче Карт «${best.query}»: ${best.position}-е место`);
          }

          if (data.twogis) {
            pt.has2gisSynced = true;
            if (data.twogis.gisUrl && !pt.gisUrl) pt.gisUrl = data.twogis.gisUrl;
            if (data.twogis.address && !pt.district) pt.district = data.twogis.address;
            chips.push(`✓ 2ГИС: ${data.twogis.rating || '—'} ★`);
          }

          if (data.siteReport) {
            const sr = data.siteReport;
            if (sr.tls?.isRussianTrustedCa) chips.push('⚠ Сертификат Минцифры РФ (риск для зарубежных ИИ)');
            else if (sr.tlsError) chips.push('⚠ Ошибка SSL-сертификата сайта');
            else chips.push(sr.https ? `✓ Сайт HTTPS` : '⚠ Сайт без HTTPS');
            if (sr.wafBlocked) chips.push(`⚠ Защита ${sr.wafProvider || 'WAF'} закрыла HTML (HTTP ${sr.status || '401/403'})`);
            else if (sr.wafBlockedAuditor) chips.push(`⚠ ${sr.wafProvider || 'WAF'} режет ботов 401/403`);
            if (sr.links?.yandexUrl && !pt.yandexUrl) { pt.yandexUrl = sr.links.yandexUrl; chips.push('✓ Найдена карточка Яндекс Карт'); }
            if (sr.links?.gisUrl && !pt.gisUrl) { pt.gisUrl = sr.links.gisUrl; pt.has2gisSynced = true; chips.push('✓ Найден 2ГИС'); }
            if (sr.links?.zoonUrl || sr.links?.otzovikUrl || sr.links?.irecommendUrl) { pt.hasOtherDirs = true; chips.push('✓ Найдены отзовики'); }
            if (sr.links?.tgUrl && !pt.tgContact) pt.tgContact = sr.links.tgUrl;
          }
        }
      } catch (_) {
        pt.lookupNotice = 'Показан быстрый расчёт — вы можете уточнить рейтинг, отзывы и фото в блоке ниже.';
      }
    }

    // Что не удалось проверить автоматически — честно помечаем «не проверено», а не «дыра».
    const unknown = {};
    const cardData = pt.lookupOk || pastedDetected;
    if (!cardData) {
      ['reviews', 'verified', 'photosCount', 'hasNewsStories', 'hasOnlineBooking', 'rubricMatchesLeaders'].forEach(k => { unknown[k] = true; });
    } else if (!pt.rubricMatchesLeaders && !pt.rubricMeasured) {
      unknown.rubricMatchesLeaders = true;
    }
    if (!pt.pricesMeasured && !(pastedDetected && pastedPatch.servicesUpdated !== undefined)) unknown.servicesUpdated = true;
    if (!pt.has2gisSynced) unknown.has2gisSynced = true;
    if (!pt.hasOtherDirs) unknown.hasOtherDirs = true;
    pt.unknown = unknown;

    if (!pt.name) pt.name = 'Ваша точка';
    state.point = pt;
    state.hasRunCheck = true;
    saveState();
    populateFormFromPoint(pt);
    renderAll();

    $('paste-signals').innerHTML = chips.map(s => `<span class="sig-chip ${s.startsWith('⚠') ? 'warn' : ''}">${esc(s)}</span>`).join('');
    btn.disabled = false;
    btn.innerHTML = 'Проверить <span aria-hidden="true">→</span>';
    showToast('Проверка карточки готова!');
    $('results-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderFindingsList(items) {
    if (!items.length) return '<p class="hint">В этой категории пунктов нет.</p>';
    return items.map(f => {
      const tagLabel = f.level === 'red' ? 'Критично' : f.level === 'yellow' ? 'Улучшить' : f.level === 'unknown' ? 'Проверьте' : 'Хорошо';
      if (f.level === 'unknown') {
        const linkOnly = f.field === 'reviews' || f.field === 'photosCount';
        return `
        <div class="unk-row">
          <div class="unk-q"><b>${esc(f.title)}</b><span>${esc(f.fix)}</span></div>
          <div class="unk-actions">${linkOnly
            ? `<button type="button" class="btn btn-outline btn-xs" data-unk-answer="link" data-unk-field="${esc(f.field)}">Вставить ссылку ↑</button>`
            : `<button type="button" class="btn btn-outline btn-xs" data-unk-answer="yes" data-unk-field="${esc(f.field)}">Да</button><button type="button" class="btn btn-outline btn-xs" data-unk-answer="no" data-unk-field="${esc(f.field)}">Нет</button>`}</div>
        </div>`;
      }
      return `
        <div class="finding ${f.level}">
          <span class="f-tag ${f.level}">${tagLabel}</span>
          <div>
            <h4>${esc(f.title)}</h4>
            <div class="f-fix"><b>Что сделать:</b> ${esc(f.fix)}</div>
            ${f.why ? `<details class="f-more"><summary>Почему это важно</summary><p class="f-why">${esc(f.why)}</p></details>` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  function plural(n, one, few, many) {
    const a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  }

  /* Превью полного отчёта: на данных самой точки, первое видно, остальное под замком.
   * Принцип как у Grammarly: показать человеку его же «ещё N», а не общие обещания. */
  function renderLockedPreview(pt, audit) {
    const sec = $('locked-section');
    if (!sec) return;
    const cards = [];
    let hidden = 0;
    const lock = '<span class="lk-badge">в полном отчёте</span>';
    const first = (s) => String(s || '').trim().split(/\s+/)[0] || '';
    const unans = (pt.unansweredSample || []);
    if (unans.length) {
      const r0 = unans[0];
      const name = /^[А-ЯЁA-Z][а-яёa-z-]+$/.test(first(r0.author)) ? first(r0.author) + ', ' : '';
      const rest = unans.slice(1).map(r => `<div class="lk-item"><b>${esc(first(r.author) || 'Клиент')} · ${esc(String(r.rating || ''))}★</b><span>«${esc(r.text.slice(0, 90))}…»</span></div>`).join('');
      const unansN = Number(pt.unansweredTotal) || Number(pt.unansweredRecent30d) || unans.length;
      hidden += Math.max(0, unansN - 1);
      cards.push(`<div class="lk-card"><div class="lk-head"><h3>Ответы на ${unansN} ${pluralWord(unansN, 'отзыв', 'отзыва', 'отзывов')} без ответа${Number(pt.unansweredNegative12m) ? ` · из них ${pt.unansweredNegative12m} ${pluralWord(Number(pt.unansweredNegative12m), 'жалоба', 'жалобы', 'жалоб')}` : ''}</h3>${lock}</div>
        <div class="lk-item lk-open"><b>${esc(first(r0.author) || 'Клиент')} · ${esc(String(r0.rating || ''))}★</b><span>«${esc(r0.text.slice(0, 110))}${r0.text.length > 110 ? '…' : ''}»</span>
        <em>↳ ${esc(sampleReply(r0, pt))}</em><span class="lk-free">Это бесплатный образец — скопируйте и вставьте в Яндекс Бизнесе.</span></div>
        <div class="lk-blur" aria-hidden="true">${rest || '<div class="lk-item"><b>Ответ</b><span>…</span></div>'}</div></div>`);
    }
    const th = pt.themes || {};
    if ((th.strong || []).length || (th.gap || []).length) {
      const s0 = (th.strong || [])[0];
      const gaps = (th.gap || []).map(g => `<div class="lk-bar"><span>${esc(g.label)}</span><i style="width:${Math.max(4, g.pct)}%"></i></div>`).join('');
      hidden += (th.gap || []).length;
      cards.push(`<div class="lk-card"><div class="lk-head"><h3>Разбор ваших ${th.total || pt.reviewsCount || ''} отзывов</h3>${lock}</div>
        ${s0 ? `<div class="lk-item lk-open"><b>Сильнее всего звучит</b><span>${esc(s0.label)} — ${s0.pct}% отзывов</span></div>` : ''}
        <div class="lk-item"><b>О чём клиенты молчат — и что попросить написать</b></div>
        <div class="lk-blur" aria-hidden="true">${gaps}</div></div>`);
    }
    const plan = (audit.plan14 || []).slice(0, 6);
    if (plan.length) {
      hidden += plan.length - 1;
      cards.push(`<div class="lk-card"><div class="lk-head"><h3>План на 14 дней</h3>${lock}</div>
        <div class="lk-item lk-open"><b>${esc(plan[0].day)}</b><span>${esc(plan[0].title)}</span></div>
        <div class="lk-blur" aria-hidden="true">${plan.slice(1).map(s => `<div class="lk-item"><b>${esc(s.day)}</b><span>${esc(s.title)}</span></div>`).join('')}</div></div>`);
    }
    sec.classList.toggle('hidden', cards.length < 2);
    $('locked-grid').innerHTML = cards.join('');
    $('locked-sub').textContent = hidden > 0 ? `Ещё ${hidden} ${plural(hidden, 'пункт', 'пункта', 'пунктов')} по вашей точке под замком: ответы на отзывы, находки, шаги плана. Первое видно целиком, чтобы было понятно, что внутри.` : 'Первое видно целиком, остальное — в полном отчёте.';
    trackEvent('locked_preview_shown', { cards: cards.length, hidden });
  }

  /* «Поиск глазами клиента»: живая выдача Карт по запросам без названия */
  function renderMapsVisibility(pt) {
    const sec = $('maps-vis-section');
    if (!sec) return;
    const mv = pt.maps;
    const okR = mv && (mv.rankings || []).filter(r => r.ok);
    if (!okR || !okR.length) { sec.classList.add('hidden'); return; }
    sec.classList.remove('hidden');
    const dt = mv.checkedAt ? new Date(mv.checkedAt).toLocaleDateString('ru-RU') : '';
    $('maps-vis-note').textContent = `Снято ${dt} с точки на карте рядом с вами. Выдача зависит от того, где стоит человек, поэтому это срез, а не приговор.`;
    $('maps-vis-queries').innerHTML = okR.map(r => {
      const rows = r.top.slice(0, 6).map(x => `
        <div class="mv-row ${x.isYou ? 'you' : ''} ${x.isBrand ? 'is-brand' : ''}">
          <span class="n">${x.pos}</span>
          <span>${esc(x.title)}${x.isAd ? '<span class="mv-ad">реклама</span>' : ''}${x.isYou ? ' <b>← вы</b>' : (x.isBrand ? ' <span class="hint">· ваша другая карточка</span>' : '')}</span>
          <span class="r">${x.rating ? x.rating.toFixed(1) : '—'} · ${x.ratingCount || 0}</span>
        </div>`).join('');
      const vCls = r.position ? (r.youIsAd ? 'mid' : (r.position <= 3 ? 'ok' : 'mid')) : (r.brandPosition ? 'mid' : 'bad');
      const vTxt = r.position ? (r.youIsAd ? `${r.position}-е — за рекламу` : `${r.position}-е место`) : (r.brandPosition ? `другая ваша карточка, ${r.brandPosition}-е` : 'нет в первых 15');
      return `<div class="mv-query ${vCls}"><div class="mv-head"><h4>«${esc(r.query)}»</h4><span class="mv-pill ${vCls}">${esc(vTxt)}</span></div>${rows}</div>`;
    }).join('');
    const own = (mv.brandCards || []).filter(c => c.sameNiche);
    const ns = (mv.brandCards || []).filter(c => !c.sameNiche);
    $('maps-vis-brand').innerHTML = own.length >= 2 || ns.length ? `
      <div class="mv-brand">
        <h4>${own.length >= 2 ? `У бренда ${own.length} ${plural(own.length, 'карточка', 'карточки', 'карточек')}: вместе ${mv.brandTotals.ratingCount} ${plural(mv.brandTotals.ratingCount, 'оценка', 'оценки', 'оценок')} и ${mv.brandTotals.reviewCount} ${plural(mv.brandTotals.reviewCount, 'отзыв', 'отзыва', 'отзывов')}` : 'Тёзки рядом'}</h4>
        ${own.length >= 2 ? own.map(c => `<div class="mv-row ${c.isYou ? 'you' : 'is-brand'}"><span class="n">·</span><span>${esc(c.title)} <span class="hint">${esc(String(c.address || '').replace(/^Москва,\s*/, ''))}</span></span><span class="r">${c.rating ? c.rating.toFixed(1) : '—'} · ${c.ratingCount || 0}</span></div>`).join('') : ''}
        ${ns.length ? `<p class="hint" style="margin-top:8px;">Тёзки другого профиля: ${ns.map(c => `«${esc(c.title)}» (${esc((c.categories || [])[0] || '')})`).join(', ')} — их путают с вами клиенты и нейросети.</p>` : ''}
      </div>` : '';
  }

  /* Мостик к оплате: не общие слова, а что именно получит эта точка — из её же цифр. */
  function renderPersonalCta(pt, audit) {
    const ul = $('cta-personal');
    const gen = $('cta-generic');
    if (!ul) return;
    const items = [];
    const unans = Number(pt.unansweredTotal) || Number(pt.unansweredRecent30d) || 0;
    if (unans >= 2) items.push(`<b>Готовые ответы на ${unans} отзывов без ответа</b> — с услугой и районом. Копируете и вставляете.`);
    if (pt.napConflict) items.push('<b>Где ещё расходятся телефон и адрес</b>: сайт, Яндекс, 2ГИС, Zoon — и что куда вписать.');
    if (pt.lookupOk && pt.reviewsCount > 0) items.push(`<b>Разбор ваших ${pt.reviewsCount} отзывов</b>: о чём клиенты пишут, о чём молчат и что попросить написать, чтобы вас советовали нейросети.`);
    items.push('<b>Кого Алиса и ChatGPT советуют вместо вас</b> по запросам вашего района — и с каких сайтов берут ответы.');
    if (pt.brandSplit) items.push(pt.brandSplit.sameAddr ? '<b>Что делать с двойной карточкой</b>: какую оставить, что закрыть и как не потерять отзывы.' : `<b>Как назвать ${pt.brandSplit.cards} карточки бренда</b>, чтобы клиент и нейросеть видели одну компанию.`);
    if (pt.reviewSpike) items.push('<b>Как собирать отзывы ровно</b>, чтобы Яндекс не скрывал их как пачку.');
    items.push('<b>Готовые файлы</b>: QR-стенд для отзывов, тексты для администратора, ссылка с UTM, план на 14 дней.');
    const ready = pt.lookupOk || unans || pt.napConflict;
    ul.innerHTML = items.slice(0, 5).map(s => `<li>${s}</li>`).join('');
    ul.classList.toggle('hidden', !ready);
    if (gen) gen.classList.toggle('hidden', !!ready);
    const h = ul.closest('section') && ul.closest('section').querySelector('h3');
    if (h) h.textContent = ready ? `Что будет в полном отчёте по «${pt.name}»` : 'Что дальше: разобрать 1 канал или забрать всё под ключ';
  }

  function getQrTargetUrl(pt, audit) {
    const basePage = window.location.origin === 'null' || window.location.protocol === 'file:'
      ? 'https://checkgeo.ru/'
      : (window.location.origin + window.location.pathname);
    if (state.qrMode === 'yandex') return audit.urls.yandexDirectReviewUrl || 'https://yandex.ru/maps/';
    if (state.qrMode === 'gis') return audit.urls.gisDirectReviewUrl || 'https://2gis.ru/';
    return KartaEngine.buildReviewHelperUrl(basePage, pt);
  }

  function renderQrStudio(pt, audit) {
    const targetUrl = getQrTargetUrl(pt, audit);
    $('qr-target-url').textContent = targetUrl;
    $('tent-biz-name').textContent = pt.name || 'Ваша точка';
    $('tent-cta-preview').textContent = state.tentCta;

    const tentEl = $('tent-preview');
    tentEl.className = 'tent-preview theme-' + (state.tentTheme || 'yellow');
    $('tent-themes').querySelectorAll('[data-tent-theme]').forEach(b => {
      b.classList.toggle('active', b.getAttribute('data-tent-theme') === (state.tentTheme || 'yellow'));
    });

    try {
      $('tent-qr-svg').innerHTML = KartaQR.toSVG(targetUrl, { sizePx: 196, quietZone: 4 });
    } catch (e) {
      $('tent-qr-svg').innerHTML = `<p class="hint" style="color:var(--pin);padding:16px;">${esc(e.message)}</p>`;
    }

    const chatLink = (state.shortScriptLink && audit.urls.yandexDirectReviewUrl)
      ? audit.urls.yandexDirectReviewUrl
      : targetUrl;

    const scripts = [
      { title: '1. Вслух на ресепшене / после визита', text: audit.niche.scripts.live },
      { title: '2. Сообщение в WhatsApp / Telegram через 2 часа', text: audit.niche.scripts.messenger },
      { title: '3. Пост в общий чат клиентов / родителей', text: audit.niche.scripts.chat }
    ].map(s => ({
      title: s.title,
      text: s.text.replace(/\[Название\]/g, pt.name || 'нашу точку').replace(/\[ССЫЛКА\]/g, chatLink)
    }));

    $('scripts-container').innerHTML = scripts.map((s, i) => `
      <div class="copy-block">
        <div class="copy-block-head">
          <strong>${esc(s.title)}</strong>
          <button type="button" class="btn btn-outline btn-sm" data-copy-script="${i}">Копировать</button>
        </div>
        <div class="copy-text">${esc(s.text)}</div>
      </div>
    `).join('');

    $('scripts-container').querySelectorAll('[data-copy-script]').forEach(btn => {
      btn.addEventListener('click', () => copyText(scripts[parseInt(btn.getAttribute('data-copy-script'), 10)].text, 'Скрипт скопирован!'));
    });
  }

  function renderReplies(pt, audit) {
    const res = KartaEngine.generateReviewReplies({
      reviewText: $('rep-text').value || 'Отличный специалист, всё подробно объяснили, очень понравилось!',
      clientName: $('rep-client').value,
      tone: $('rep-tone').value,
      businessName: pt.name,
      serviceKeyword: $('rep-kw').value || audit.niche.seoKeywords[0],
      district: pt.district,
      contactInfo: pt.tgContact || 'по телефону точки'
    });
    const toneName = res.tone === 'negative' ? 'Негативный' : res.tone === 'neutral' ? 'Смешанный' : 'Позитивный';
    $('replies-output').innerHTML = `<p class="hint" style="margin-bottom:8px;">Тональность: <b>${toneName}</b></p>` +
      res.variants.map((v, idx) => `
        <div class="copy-block">
          <div class="copy-block-head">
            <strong>Вариант ${idx + 1}: ${esc(v.style)}</strong>
            <button type="button" class="btn btn-outline btn-sm" data-copy-reply="${idx}">Копировать</button>
          </div>
          <div class="copy-text">${esc(v.text)}</div>
        </div>
      `).join('');

    $('replies-output').querySelectorAll('[data-copy-reply]').forEach(btn => {
      btn.addEventListener('click', () => copyText(res.variants[parseInt(btn.getAttribute('data-copy-reply'), 10)].text, 'Ответ скопирован!'));
    });
  }

  function renderProTools(pt, audit) {
    const svcs = (audit.niche.serviceTemplates || []).map((s, i) => `${i + 1}. ${s}`).join('\n');
    $('services-template-text').textContent = svcs;

    const tc = audit.titleCheck;
    $('title-compliance-box').innerHTML = tc.ok
      ? `<div class="finding green" style="grid-template-columns:1fr;"><div><h4>✓ Название «${esc(pt.name)}» безопасно</h4><p class="f-why">Соответствует правилам Яндекс Бизнеса и 2ГИС.</p></div></div>`
      : `<div class="finding red" style="grid-template-columns:1fr;"><div><h4>⚠ Есть риск блокировки правок</h4><ul style="margin:6px 0;padding-left:18px;font-size:13px;">${tc.issues.map(i => `<li>${esc(i)}</li>`).join('')}</ul><div class="f-fix"><b>Безопасный вариант:</b> ${esc(tc.cleanSuggestion)}</div></div></div>`;

    const utms = KartaEngine.buildUtmLinks(pt.siteUrl);
    $('utm-output').innerHTML = utms.length
      ? utms.map((u, idx) => `
          <div class="copy-block" style="padding:9px 11px;">
            <div class="copy-block-head">
              <strong>${esc(u.label)}</strong>
              <button type="button" class="btn btn-outline btn-sm" data-copy-utm="${idx}">Копировать</button>
            </div>
            <div class="mono" style="font-size:11.5px;word-break:break-all;color:var(--muted);">${esc(u.url)}</div>
          </div>
        `).join('')
      : `<p class="hint">Укажите сайт выше — здесь появятся готовые UTM-ссылки.</p>`;

    $('utm-output').querySelectorAll('[data-copy-utm]').forEach(btn => {
      btn.addEventListener('click', () => copyText(utms[parseInt(btn.getAttribute('data-copy-utm'), 10)].url, 'UTM-ссылка скопирована!'));
    });

    const q = encodeURIComponent(`${pt.name || ''} ${pt.city || ''}`.trim() || 'ваша компания');
    const dirs = [
      { name: 'Zoon.ru', desc: 'Один из главных источников локального SEO и нейросетей.', url: `https://zoon.ru/search/?q=${q}` },
      { name: 'Отзовик.ру', desc: 'Часто стоит в топ-3 Яндекса по запросу «[бренд] отзывы».', url: `https://otzovik.com/?search_text=${q}` },
      { name: 'IRecommend', desc: 'Сильный траст у поисковиков и ИИ по услугам.', url: `https://irecommend.ru/srch?query=${q}` }
    ];
    $('ext-dirs-strip').innerHTML = dirs.map(d => `
      <div class="dir-box">
        <div><strong>${esc(d.name)}</strong><p style="margin-top:3px;">${esc(d.desc)}</p></div>
        <a class="btn btn-outline btn-sm" href="${d.url}" target="_blank" rel="noopener">Проверить ↗</a>
      </div>
    `).join('');

    const doneMap = pt.doneSteps || {};
    $('plan-14-list').innerHTML = audit.plan14.map(step => {
      const done = !!doneMap[step.id];
      return `
        <label class="plan-item ${done ? 'done' : ''}">
          <input type="checkbox" data-plan-step="${esc(step.id)}" ${done ? 'checked' : ''}>
          <div>
            <span class="plan-day">${esc(step.day)} · ${esc(step.pillar)}</span>
            <div style="font-weight:700;font-size:14.5px;">${esc(step.title)}</div>
            <div style="font-size:13.5px;color:var(--muted);margin-top:2px;">${esc(step.action)}</div>
          </div>
        </label>
      `;
    }).join('');

    $('plan-14-list').querySelectorAll('[data-plan-step]').forEach(cb => {
      cb.addEventListener('change', () => {
        pt.doneSteps[cb.getAttribute('data-plan-step')] = cb.checked;
        saveState();
        renderProTools(pt, audit);
      });
    });
  }

  function renderAll() {
    const hx = document.getElementById('hx');
    if (hx) hx.classList.toggle('hx-has-result', !!state.hasRunCheck);
    const ws = $('results-workspace');
    ws.classList.toggle('hidden', !state.hasRunCheck);
    if (!state.hasRunCheck) return;

    const pt = getPoint();
    const safePt = Object.assign({}, pt, { name: pt.name || 'Ваша точка' });
    const audit = KartaEngine.runCardAudit(safePt);

    const notice = $('lookup-banner');
    if (pt.lookupNotice) {
      notice.className = 'info-strip no-print' + (pt.lookupOk ? ' ok' : '');
      notice.innerHTML = `<span>${esc(pt.lookupNotice)}</span>${pt.lookupOk ? '' : '<button type="button" class="btn btn-outline btn-sm" id="btn-open-tune-inline">Уточнить цифры ▾</button>'}`;
      notice.classList.remove('hidden');
      const tuneBtn = $('btn-open-tune-inline');
      if (tuneBtn) tuneBtn.addEventListener('click', () => { $('manual-drawer').open = true; $('f-rating').focus(); });
    } else {
      notice.classList.add('hidden');
    }

    $('yandex-url-hint').textContent = audit.urls.yandexOrgId
      ? `✓ Найден ID ${audit.urls.yandexOrgId} — прямая ссылка на отзыв готова`
      : 'Вставьте ссылку из браузера (/maps/org/.../ID/)';
    $('gis-url-hint').textContent = audit.urls.gisFirmId
      ? `✓ Найден 2ГИС ID ${audit.urls.gisFirmId} — ссылка готова`
      : 'Для QR-стенда и отзывов 2ГИС';

    $('res-point-title').textContent = safePt.name;
    const addrEl = $('res-point-addr');
    if (addrEl) {
      const addr = String(safePt.district || safePt.city || '').replace(/^Москва,\s*/, '');
      const cm = pt.cardMatch;
      const how = !cm ? '' : cm.source === 'site_link' ? 'Карточку нашли по ссылке на вашем сайте.'
        : cm.source === 'domain' ? (cm.confidence === 'high' ? 'Карточку нашли по адресу сайта.' : `По адресу сайта в Картах ${cm.candidates.length} ${plural(cm.candidates.length, 'точка', 'точки', 'точек')} — проверили ту, где больше всего отзывов.`)
        : 'Карточку нашли по названию — проверьте, что это вы.';
      addrEl.innerHTML = esc(addr) + (how ? ` <span class="found-note">${esc(how)} <button type="button" class="link-btn" data-wrong-point>Не та точка? Вставьте ссылку</button></span>` : '');
    }
    $('res-score').textContent = audit.totalScore;
    const badge = $('res-status-badge');
    badge.textContent = audit.status.label;
    badge.className = 'status-badge ' + audit.status.code;
    $('res-summary').textContent = audit.status.summary;

    const arc = $('gauge-arc');
    arc.style.strokeDashoffset = (314.16 * (1 - audit.totalScore / 100)).toFixed(1);
    arc.style.stroke = audit.status.code === 'good' ? '#15803D' : audit.status.code === 'mid' ? '#D97706' : '#B91C1C';

    $('res-traffic-counts').innerHTML = `
      <span class="t-pill red">● ${audit.counts.red} критично</span>
      <span class="t-pill yellow">● ${audit.counts.yellow} улучшить</span>
      <span class="t-pill green">● ${audit.counts.green} ок</span>
      ${audit.counts.unknown ? `<span class="t-pill unknown">● ${audit.counts.unknown} проверить</span>` : ''}
    `;

    $('res-pillars').innerHTML = audit.pillars.map(pl => {
      if (pl.max <= 0) {
        return `
        <div class="pillar-row">
          <span>${esc(pl.label)}</span>
          <div class="bar-track"></div>
          <span class="mono" style="text-align:right;font-weight:700;color:var(--muted);white-space:nowrap;font-size:12px;justify-self:end;">не проверено</span>
        </div>`;
      }
      const pct = Math.round((pl.score / pl.max) * 100);
      const cls = pct >= 75 ? 'good' : pct >= 45 ? 'mid' : 'bad';
      return `
        <div class="pillar-row">
          <span>${esc(pl.label)}</span>
          <div class="bar-track"><div class="bar-fill ${cls}" style="width:${pct}%"></div></div>
          <span class="mono" style="text-align:right;font-weight:700;">${pl.score}/${pl.max}</span>
        </div>
      `;
    }).join('');

    const topIssues = audit.findings.filter(f => f.level === 'red' || f.level === 'yellow').slice(0, 3);
    const unknowns = audit.findings.filter(f => f.level === 'unknown');
    $('top-findings').innerHTML = renderFindingsList(topIssues.length ? topIssues : audit.findings.filter(f => f.level !== 'unknown').slice(0, 3));
    const unkSec = $('unk-section');
    if (unkSec) {
      unkSec.classList.toggle('hidden', !unknowns.length);
      $('unk-list').innerHTML = unknowns.length ? renderFindingsList(unknowns) : '';
    }
    $('all-findings-label').textContent = `Показать все ${audit.findings.length} пунктов аудита (критично: ${audit.counts.red}, улучшить: ${audit.counts.yellow}${audit.counts.unknown ? `, проверить: ${audit.counts.unknown}` : ''})`;

    const listed = audit.findings.filter(f => f.level !== 'unknown');
    const filtered = state.findingFilter === 'all' ? listed : listed.filter(f => f.level === state.findingFilter);
    $('res-findings').innerHTML = renderFindingsList(filtered);

    const c = audit.competitor;
    // Вы первые в выдаче — «лидер» тогда сосед ниже: показываем запас, а не «разрыв −0»
    const ahead = c.reviewGap === 0;
    $('comp-desc').textContent = ahead
      ? (safePt.leaderFromData
        ? `По числу отзывов вы впереди соседей в выдаче. Чтобы не потерять место, нужен ровный поток свежих отзывов — хотя бы ${Math.max(2, c.recommendedPace || 0)} в месяц.`
        : 'По числу отзывов вы на уровне сильных карточек ниши — удерживайте регулярный поток свежих отзывов.')
      : (safePt.leaderFromData
        ? `Чтобы догнать ${safePt.leaderName ? `«${safePt.leaderName}», который выше вас в выдаче` : 'лидера'} (${c.leaderReviews} ${plural(c.leaderReviews, 'отзыв', 'отзыва', 'отзывов')}), нужен ровный поток ~${c.recommendedPace} отзывов в месяц.`
        : `У сильных карточек в вашей нише обычно от ${c.leaderReviews} отзывов. Чтобы выйти на этот уровень, нужен ровный поток ~${c.recommendedPace} отзывов в месяц. Число лидера своего района можно вписать в «Уточнить цифры».`);
    $('comp-stats').innerHTML = `
      <div class="stat-box"><span class="k">Ваши отзывы</span><span class="v">${safePt.reviewsCount}</span></div>
      <div class="stat-box"><span class="k">${safePt.leaderFromData ? (ahead ? 'Ближайший сосед' : 'Лидер района') : 'Ориентир ниши'}</span><span class="v">${c.leaderReviews}</span></div>
      <div class="stat-box highlight"><span class="k">${ahead ? 'Запас' : 'Разрыв'}</span><span class="v">${ahead ? '+' + Math.max(0, (safePt.reviewsCount || 0) - (c.leaderReviews || 0)) : '−' + c.reviewGap}</span></div>
      <div class="stat-box"><span class="k">Срок догона</span><span class="v">${c.monthsToCatch ? c.monthsToCatch + ' мес' : 'В топе'}</span></div>
    `;

    const r = audit.roi;
    $('roi-check-slider').value = Math.min(25000, Math.max(500, r.avgCheck));
    $('roi-check-label').textContent = fmtRub(r.avgCheck);
    $('roi-stats').innerHTML = `
      <div class="stat-box"><span class="k">Упущено обращений/мес</span><span class="v">~${r.missedLeadsMonth}</span></div>
      <div class="stat-box"><span class="k">Упущено клиентов/мес</span><span class="v">~${r.missedClientsMonth}</span></div>
      <div class="stat-box highlight"><span class="k">Потеря в 1-й месяц</span><span class="v">${fmtRub(r.missedFirstMonthRev)}</span></div>
      <div class="stat-box"><span class="k">Потеря с учётом LTV</span><span class="v">${fmtRub(r.missedLtvRev)}</span></div>
    `;

    renderPersonalCta(safePt, audit);
    renderMapsVisibility(safePt);
    renderLockedPreview(safePt, audit);
    renderQrStudio(safePt, audit);
    if (!$('rep-kw').value && audit.niche.seoKeywords[0]) $('rep-kw').placeholder = audit.niche.seoKeywords[0];
    $('appeal-text').textContent = KartaEngine.generateAppealTemplate(safePt.name, '[дата и имя автора]');
    if (!$('replies-output').innerHTML) renderReplies(safePt, audit);
    renderProTools(safePt, audit);
  }

  function runSmartPaste(rawText) {
    const parsed = KartaEngine.parsePastedCardText(rawText);
    const sigWrap = $('paste-signals');
    if (!parsed.detected) {
      sigWrap.innerHTML = `<span class="sig-chip warn">Мало данных — откройте карточку на Яндекс Картах или 2ГИС, нажмите Cmd/Ctrl+A → C и вставьте целиком.</span>`;
      return false;
    }
    const pt = Object.assign(createBlankPoint(), parsed.patch, {
      isDemo: false,
      lookupOk: true,
      lookupNotice: 'Карточка распознана из вставленного текста — все цифры и QR-код обновлены.'
    });
    state.point = pt;
    state.hasRunCheck = true;
    saveState();
    populateFormFromPoint(pt);
    renderAll();
    sigWrap.innerHTML = parsed.signals.map(s => `<span class="sig-chip ${s.startsWith('⚠') ? 'warn' : ''}">${esc(s)}</span>`).join('');
    showToast('Карточка распознана — результаты ниже!');
    setTimeout(() => $('results-section').scrollIntoView({ behavior: 'smooth', block: 'start' }), 180);
    return true;
  }

  function bindEvents() {
    $('quick-check-form').addEventListener('submit', (e) => {
      e.preventDefault();
      runOneClickCardCheck();
    });

    $('btn-toggle-paste').addEventListener('click', () => {
      const box = $('paste-box-wrap');
      box.classList.toggle('hidden');
      if (!box.classList.contains('hidden')) $('smart-paste-input').focus();
    });

    $('btn-toggle-manual').addEventListener('click', () => {
      state.hasRunCheck = true;
      saveState();
      renderAll();
      $('manual-drawer').open = true;
      $('manual-drawer').scrollIntoView({ behavior: 'smooth', block: 'start' });
      $('f-name').focus();
    });

    $('smart-paste-input').addEventListener('paste', () => {
      setTimeout(() => {
        const val = $('smart-paste-input').value;
        if (val && val.trim().length > 20) runSmartPaste(val);
      }, 30);
    });
    $('btn-parse-paste').addEventListener('click', () => runSmartPaste($('smart-paste-input').value));
    $('btn-paste-clipboard').addEventListener('click', async () => {
      try {
        const clip = await navigator.clipboard.readText();
        if (!clip || !clip.trim()) { showToast('Буфер пуст — сначала скопируйте страницу карточки'); return; }
        $('smart-paste-input').value = clip;
        runSmartPaste(clip);
      } catch (_) {
        $('smart-paste-input').focus();
        showToast('Нажмите Cmd+V (или Ctrl+V) прямо в поле выше');
      }
    });

    $('btn-new-check').addEventListener('click', () => {
      state.point = createBlankPoint();
      state.hasRunCheck = false;
      saveState();
      populateFormFromPoint(state.point);
      $('paste-signals').innerHTML = '';
      renderAll();
      $('quick-url').value = '';
      $('quick-site').value = '';
      window.scrollTo({ top: 0, behavior: 'smooth' });
      setTimeout(() => $('quick-url').focus(), 350);
    });

    $('audit-form').addEventListener('input', (e) => { syncPointFromManualForm(e.target && e.target.id); renderAll(); });
    $('audit-form').addEventListener('change', (e) => { syncPointFromManualForm(e.target && e.target.id); renderAll(); });
    // Ответы «Да / Нет» на пункты, которые не удалось проверить автоматически
    document.addEventListener('click', (e) => {
      if (e.target.closest && e.target.closest('[data-wrong-point]')) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        setTimeout(() => { const q = $('quick-url'); q.focus(); q.select(); }, 350);
        return;
      }
      const b = e.target.closest && e.target.closest('[data-unk-answer]');
      if (!b) return;
      const field = b.getAttribute('data-unk-field');
      const pt = getPoint();
      if (field === 'reviews' || field === 'photosCount') {
        const box = $('quick-url');
        if (box) { box.scrollIntoView({ behavior: 'smooth', block: 'center' }); box.focus(); }
        return;
      }
      pt[field] = b.getAttribute('data-unk-answer') === 'yes';
      if (pt.unknown) delete pt.unknown[field];
      saveState();
      populateFormFromPoint(pt);
      renderAll();
      trackEvent('unknown_answer', { field, answer: b.getAttribute('data-unk-answer') });
      showToast('Учли — индекс пересчитан');
    });

    $('roi-check-slider').addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10) || 5000;
      getPoint().avgCheck = val;
      $('f-check').value = val;
      saveState();
      renderAll();
    });

    $('btn-open-yandex-serp').addEventListener('click', () => {
      const pt = getPoint();
      const niche = KartaData.NICHES[pt.niche] || KartaData.NICHES.other;
      const q = `${niche.primaryRubrics[0]} ${pt.city || ''} ${pt.district || ''}`.trim();
      window.open(`https://yandex.ru/maps/?text=${encodeURIComponent(q)}`, '_blank', 'noopener');
    });

    $('btn-share-report').addEventListener('click', () => {
      const pt = Object.assign({}, getPoint());
      delete pt.id;
      const base = window.location.origin + window.location.pathname;
      copyText(`${base}#share=${KartaEngine.encodePayload(pt)}`, 'Ссылка на отчёт скопирована!');
    });

    $('btn-print-report').addEventListener('click', () => {
      document.body.classList.remove('print-tent-only');
      window.print();
    });

    $('findings-filters').querySelectorAll('[data-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.findingFilter = btn.getAttribute('data-filter');
        $('findings-filters').querySelectorAll('[data-filter]').forEach(b => b.classList.toggle('active', b === btn));
        renderAll();
      });
    });

    $('pro-tabs').querySelectorAll('[data-pro-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.getAttribute('data-pro-tab');
        state.activeProTab = tab;
        $('pro-tabs').querySelectorAll('[data-pro-tab]').forEach(b => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.pro-pane').forEach(p => p.classList.toggle('hidden', p.id !== 'pro-pane-' + tab));
      });
    });

    $('qr-mode').addEventListener('change', (e) => { state.qrMode = e.target.value; saveState(); renderAll(); });
    $('tent-cta').addEventListener('input', (e) => { state.tentCta = e.target.value; saveState(); $('tent-cta-preview').textContent = state.tentCta; });
    $('c-short-script-link').addEventListener('change', (e) => { state.shortScriptLink = e.target.checked; saveState(); renderAll(); });
    $('tent-themes').querySelectorAll('[data-tent-theme]').forEach(btn => {
      btn.addEventListener('click', () => { state.tentTheme = btn.getAttribute('data-tent-theme'); saveState(); renderAll(); });
    });

    $('btn-copy-qr-url').addEventListener('click', () => copyText($('qr-target-url').textContent, 'Ссылка скопирована!'));
    $('btn-shorten-clck').addEventListener('click', () => {
      const target = $('qr-target-url').textContent;
      copyText(target, 'Ссылка скопирована — открываем clck.ru!');
      window.open(`https://clck.ru/?url=${encodeURIComponent(target)}`, '_blank', 'noopener');
    });
    $('btn-open-helper-preview').addEventListener('click', () => {
      const pt = Object.assign({}, getPoint(), { name: getPoint().name || 'Ваша точка' });
      const url = getQrTargetUrl(pt, KartaEngine.runCardAudit(pt));
      window.open(url, '_blank', 'noopener');
    });
    $('btn-download-qr-png').addEventListener('click', () => {
      const canvas = document.createElement('canvas');
      KartaQR.drawToCanvas(canvas, $('qr-target-url').textContent, { scale: 12, quietZone: 4 });
      const a = document.createElement('a');
      a.download = `qr-${(getPoint().name || 'tochka').toLowerCase().replace(/[^a-zа-я0-9]+/gi, '-')}.png`;
      a.href = canvas.toDataURL('image/png');
      a.click();
      showToast('QR-код сохранён в PNG');
    });
    $('btn-print-tent').addEventListener('click', () => {
      const slot = $('tent-print-slot');
      slot.innerHTML = $('tent-preview').outerHTML;
      document.body.classList.add('print-tent-only');
      window.print();
      setTimeout(() => { document.body.classList.remove('print-tent-only'); slot.innerHTML = ''; }, 300);
    });

    $('btn-gen-replies').addEventListener('click', async () => {
      const safe = Object.assign({}, getPoint(), { name: getPoint().name || 'Ваша точка' });
      const audit = KartaEngine.runCardAudit(safe);
      const api = getBackendUrl();
      const reviewText = $('rep-text').value.trim();
      if (api && reviewText.length >= 5) {
        const btn = $('btn-gen-replies');
        btn.disabled = true;
        btn.textContent = 'Генерируем живой ответ...';
        try {
          const r = await fetch(`${api}/api/reviews/reply`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              reviewText,
              clientName: $('rep-client').value,
              tone: $('rep-tone').value,
              businessName: safe.name,
              serviceKeyword: $('rep-kw').value || audit.niche.seoKeywords[0],
              district: safe.district
            })
          });
          const data = await r.json();
          if (r.ok && data.ok && Array.isArray(data.variants)) {
            $('replies-output').innerHTML = `<p class="hint" style="margin-bottom:8px;">✨ Живые ИИ-ответы (<b>${esc(data.provider)}</b>)</p>` +
              data.variants.map((v, idx) => `
                <div class="copy-block">
                  <div class="copy-block-head">
                    <strong>Вариант ${idx + 1}: ${esc(v.style || 'Живой ответ')}</strong>
                    <button type="button" class="btn btn-outline btn-sm" data-copy-ai-reply="${idx}">Копировать</button>
                  </div>
                  <div class="copy-text">${esc(v.text)}</div>
                </div>
              `).join('');
            $('replies-output').querySelectorAll('[data-copy-ai-reply]').forEach(b => {
              b.addEventListener('click', () => copyText(data.variants[Number(b.getAttribute('data-copy-ai-reply'))].text, 'Ответ скопирован!'));
            });
            showToast('Готово 3 живых ИИ-ответа!');
            btn.disabled = false;
            btn.textContent = 'Сгенерировать 3 ответа ИИ';
            return;
          }
        } catch (_) {}
        btn.disabled = false;
        btn.textContent = 'Сгенерировать 3 ответа ИИ';
      }
      renderReplies(safe, audit);
      showToast('Готово 3 варианта SEO-ответа');
    });
    $('btn-copy-appeal').addEventListener('click', () => copyText($('appeal-text').textContent, 'Шаблон жалобы скопирован!'));
    $('btn-copy-services').addEventListener('click', () => copyText($('services-template-text').textContent, 'Список услуг скопирован!'));

    function planToTariff(plan) {
      const planLow = String(plan || '').toLowerCase();
      return planLow.includes('ии-сайт') ? 'ai_site'
        : planLow.includes('250') ? 'recs_250'
        : planLow.includes('3 карточ') ? 'pack_3'
        : planLow.includes('10 карточ') ? 'pack_10'
        : planLow.includes('vip') || planLow.includes('5 000') ? 'vip_5000'
        : 'pro_950';
    }
    function payLinkFor(tariffId) {
      const links = (window.KARTA_CONFIG && window.KARTA_CONFIG.payLinks) || {};
      return links[tariffId] || '';
    }

    // Принимает ли сервер оплату онлайн (ключи ЮKassa в geo-api). Без них — режим заявки.
    let payOnline = false;
    (function probePayments() {
      const api = getBackendUrl();
      if (!api) return;
      fetch(`${api}/health`).then(r => r.json()).then(h => { payOnline = !!(h && h.payments && h.payments.yookassa); }).catch(() => {});
    })();

    // Что покупают: название, цена и что внутри — показываем в окне оплаты
    const TARIFF_INFO = {
      recs_250: { title: 'Разбор 1 канала · Карты', price: 250, online: true, desc: 'Ваши места в поиске Карт рядом, разбор ошибок карточки, план 7 шагов и 5 вопросов маркетологу.' },
      pro_950: { title: 'Всё под ключ · Карты + нейросети', price: 950, online: true, desc: 'Оба разбора (Карты + Яндекс + ChatGPT), разбор до 50 отзывов и конкурентов + все готовые материалы: ответы на 15 отзывов, картинка с QR-кодом, прайс, «вопросы и ответы» и код для сайта, план на 14 дней. Вставить готовое на сайт и в карточку вам нужно самим.' },
      pack_3: { title: 'Пакет на 3 точки', price: 2490, online: false, desc: '3 полных отчёта «Карты + ИИ» и сравнение филиалов.' },
      pack_10: { title: 'Пакет на 10 точек', price: 6900, online: false, desc: 'Рейтинг всех филиалов и единый план работ.' },
      vip_5000: { title: 'Пилот для сети', price: 0, online: false, desc: 'Каждый месяц замеряем все ваши точки в Картах и нейросетях и присылаем задачи команде. Расскажите о сети, предложим, с чего начать.' },
      ai_site: { title: 'ИИ-сайт: создание и размещение', price: 5500, online: true, monthly: 2500, desc: 'Сайт, который нейросети легко читают: текст без скриптов, разметка, цены таблицей, ответы на вопросы клиентов. Размещаем у себя, добавляем в Яндекс и Bing, обновляем каждый месяц.' }
    };

    // Order / pricing modal
    const ordBack = $('order-backdrop');
    let selectedPlan = '';
    let ordInitialPoint = '';
    let ordOpener = null;
    const closeOrder = () => {
      if (ordBack.classList.contains('hidden')) return;
      ordBack.classList.add('hidden');
      if (ordOpener && ordOpener.focus) ordOpener.focus({ preventScroll: true });
    };
    document.querySelectorAll('[data-order-plan]').forEach(btn => {
      btn.addEventListener('click', () => {
        ordOpener = btn;
        selectedPlan = btn.getAttribute('data-order-plan') || '';
        const pt = getPoint();
        const tid = planToTariff(selectedPlan);
        const info = TARIFF_INFO[tid];
        const online = !!info && info.online;
        const lead = !online;
        $('order-eyebrow').textContent = tid === 'ai_site' ? 'Заказ сайта' : online ? 'Оплата отчёта' : 'Заявка';
        const ptLbl = document.querySelector('label[for="ord-point"]');
        if (ptLbl) ptLbl.textContent = tid === 'ai_site' ? 'Ваш сайт сейчас или название компании' : lead ? 'Компания: название или сайт' : 'Ваша точка — ссылка на Яндекс Карты, сайт или название с городом';
        $('order-title').textContent = info ? info.title : selectedPlan;
        $('order-plan-label').textContent = info ? info.desc : '';
        $('order-price').innerHTML = info && info.price ? `${info.price.toLocaleString('ru-RU')} ₽ <span>${info.monthly ? `создание и первый месяц · дальше ${info.monthly.toLocaleString('ru-RU')} ₽ в месяц` : online ? 'разово, без подписки · 1 точка' : ''}</span>` : '';
        ordInitialPoint = [pt.name, lead ? '' : pt.city, pt.yandexUrl || pt.siteUrl].filter(Boolean).join(' · ');
        $('ord-point').value = ordInitialPoint;
        const ordLbl = document.querySelector('label[for="ord-contact"]');
        if (ordLbl) ordLbl.textContent = tid === 'ai_site' ? 'Почта — для чека и связи по сайту' : lead ? 'Куда ответить: почта или Telegram' : 'Почта — для чека и ссылки на отчёт';
        const contactEl = $('ord-contact');
        contactEl.type = lead ? 'text' : 'email';
        contactEl.placeholder = lead ? 'name@mail.ru или @имя' : 'name@mail.ru';
        $('ord-lead').classList.toggle('hidden', !lead);
        $('ord-branches').required = lead;
        $('ord-branches-label').textContent = tid === 'vip_5000' ? 'Сколько филиалов и в каких городах' : 'Какие точки проверить: ссылки или названия с городом';
        $('ord-branches').placeholder = tid === 'vip_5000' ? 'Например: 12, Москва и Казань' : 'Через запятую, можно начать с одной';
        // Полный отчёт без карточки — без половины про Карты. Говорим до оплаты, а не после
        const noCard = tid === 'pro_950' && state.hasRunCheck && !pt.yandexUrl;
        $('ord-card').classList.toggle('hidden', !noCard);
        $('ord-yandex').value = '';
        $('order-consent').innerHTML = lead
          ? 'Нажимая «Оставить заявку», вы соглашаетесь с <a href="privacy.html" target="_blank">политикой обработки данных</a>.'
          : 'Нажимая «Оплатить», вы принимаете <a href="oferta.html" target="_blank">оферту</a> и <a href="privacy.html" target="_blank">политику обработки данных</a>.';
        $('order-status').textContent = tid === 'ai_site' ? 'После оплаты напишем вам на почту в течение рабочего дня и начнём делать сайт.' : online ? 'Отчёт соберётся сам и откроется после оплаты, обычно за 1–2 минуты.' : 'Сейчас платить не нужно. Ответим в течение рабочего дня.';
        const subBtn = $('order-submit');
        subBtn.disabled = false;
        subBtn.textContent = online ? `Оплатить ${info.price.toLocaleString('ru-RU')} ₽` : 'Оставить заявку';
        ordBack.classList.remove('hidden');
        setTimeout(() => (($('ord-point').value && !lead) ? contactEl : $('ord-point').value ? $('ord-branches') : $('ord-point')).focus(), 60);
        trackEvent('order_open', { plan: selectedPlan });
      });
    });
    $('btn-close-order').addEventListener('click', closeOrder);
    ordBack.addEventListener('click', (e) => { if (e.target === ordBack) closeOrder(); });
    // С клавиатуры: Esc закрывает, Tab не уходит за пределы окна
    document.addEventListener('keydown', (e) => {
      if (ordBack.classList.contains('hidden')) return;
      if (e.key === 'Escape') { e.preventDefault(); closeOrder(); return; }
      if (e.key !== 'Tab') return;
      const f = [...ordBack.querySelectorAll('button, input, textarea, a[href]')].filter(x => !x.disabled && x.offsetParent);
      const first = f[0], last = f[f.length - 1];
      if (!ordBack.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    // Ссылка из отчёта «Заказать ИИ-сайт» (?plan=ai-site) сразу открывает окно оплаты
    if (new URLSearchParams(location.search).get('plan') === 'ai-site') {
      const aiBtn = document.querySelector('[data-order-plan^="ИИ-сайт"]');
      if (aiBtn) setTimeout(() => aiBtn.click(), 400);
    }
    $('order-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pointName = ($('ord-point').value || '').trim();
      const contact = ($('ord-contact').value || '').trim();
      const pt = getPoint();
      const tariffId = planToTariff(selectedPlan);
      const info = TARIFF_INFO[tariffId];
      const online = !!(info && info.online);
      const api = getBackendUrl();
      const stEl = $('order-status');
      const subBtn = $('order-submit');
      if (subBtn.disabled) return;
      if (!pointName) {
        stEl.textContent = 'Укажите ссылку на Яндекс Карты, сайт или название точки с городом.';
        $('ord-point').focus();
        return;
      }
      if (!online && !/^[^\s@]+@[^\s@]+\.[^\s@]+$|^@[a-z0-9_]{4,32}$|t\.me\/\+?[a-z0-9_-]{4,}/i.test(contact) && contact.replace(/\D/g, '').length < 10) {
        stEl.textContent = 'Проверьте почту или Telegram: иначе мы не сможем ответить.';
        $('ord-contact').focus();
        return;
      }
      const userEdited = Boolean(pointName && pointName !== ordInitialPoint);
      const yMatch = pointName.match(/https?:\/\/[^\s]*yandex\.[a-z]+\/[^\s,]+/i);
      const urlMatch = pointName.match(/https?:\/\/(?![^\s]*yandex\.)[^\s,]+/i);
      const bareDom = !yMatch && !urlMatch ? pointName.match(/(?:^|[\s,(])([a-zа-яё0-9][a-zа-яё0-9.-]*\.(?:ru|рф|com|org|net|io|pro|su|moscow))(?:\/[^\s,]*)?/i) : null;
      const parsedYandex = yMatch ? yMatch[0] : '';
      const parsedSite = urlMatch ? urlMatch[0] : (bareDom ? 'https://' + bareDom[1] : '');
      const cardUrl = ($('ord-yandex').value || '').trim().replace(/^(?!https?:\/\/)(?=\S)/i, 'https://');
      const payloadInput = userEdited
        ? {
            name: (parsedYandex || parsedSite) ? '' : pointName,
            // Человек вписал город в строку — отчёт будет про него
            city: Cities.find(pointName.replace(/https?:\/\/\S+/g, ' '))[0] || '',
            scope: '',
            district: '',
            niche: 'other',
            yandexUrl: parsedYandex,
            gisUrl: '',
            siteUrl: parsedSite
          }
        : {
            name: pt.name || ((parsedYandex || parsedSite) ? '' : pointName),
            city: pt.city,
            scope: '',
            district: pt.district || '',
            niche: pt.niche || 'other',
            yandexUrl: pt.yandexUrl || parsedYandex,
            gisUrl: pt.gisUrl || '',
            siteUrl: pt.siteUrl || parsedSite
          };

      if (cardUrl && /yandex\./i.test(cardUrl)) payloadInput.yandexUrl = cardUrl;

      const restoreBtn = () => {
        subBtn.disabled = false;
        subBtn.textContent = online ? `Оплатить ${info.price.toLocaleString('ru-RU')} ₽` : 'Оставить заявку';
      };
      subBtn.disabled = true;
      subBtn.textContent = online ? 'Переходим к оплате...' : 'Отправляем...';
      stEl.textContent = online ? 'Создаём платёж в ЮKassa...' : 'Сохраняем заявку...';
      if (api) {
        try {
          const r = await fetch(`${api}/api/orders/create`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              app: 'checkgeo',
              tariffId,
              contact,
              email: contact,
              ...(online ? {} : { lead: { branches: $('ord-branches').value.trim(), comment: $('ord-comment').value.trim() } }),
              input: payloadInput
            })
          });
          const d = await r.json();
          if (!r.ok || !d.ok) {
            restoreBtn();
            stEl.textContent = (d && d.message) || 'Не получилось создать заказ. Проверьте почту или напишите нам: hello@checkgeo.ru.';
            trackEvent('order_failed', { status: r.status, error: d && d.error });
            return;
          }
          if (r.ok && d.ok && d.mode === 'payment' && d.paymentUrl) {
            stEl.textContent = 'Переходим на страницу оплаты ЮKassa...';
            window.location.href = d.paymentUrl;
            return;
          }
          if (r.ok && d.ok && d.mode === 'preorder') {
            restoreBtn();
            stEl.textContent = online
              ? 'Заказ сохранён, но платёжный шлюз временно не ответил — попробуйте ещё раз через минуту или напишите на hello@checkgeo.ru.'
              : `✓ Заявка у нас. Ответим в течение рабочего дня: ${contact}.`;
            if (!online) { subBtn.disabled = true; subBtn.textContent = 'Заявка отправлена'; $('ord-comment').value = ''; }
            return;
          }
        } catch (_) {
          restoreBtn();
          stEl.textContent = 'Не удалось связаться с сервером — проверьте интернет и нажмите ещё раз.';
          trackEvent('order_network_error', { tariffId });
          return;
        }
      }
      const payLink = payLinkFor(tariffId);
      if (payLink) {
        trackEvent('pay_redirect', { plan: selectedPlan, tariffId });
        stEl.textContent = 'Открываем страницу оплаты...';
        setTimeout(() => { window.location.href = payLink; }, 400);
        return;
      }
      restoreBtn();
      const txt = `Заявка CheckGeo (${selectedPlan}): ${pointName} | Контакт: ${contact}`;
      copyText(txt, 'Заявка отправлена и скопирована!');
      stEl.textContent = '✓ Заявка принята! Напишем на указанную почту.';
      setTimeout(() => ordBack.classList.add('hidden'), 1800);
    });

    trackEvent('page_view');
  }

  initStaticControls();
  populateFormFromPoint(getPoint());
  $('qr-mode').value = state.qrMode || 'helper';
  $('tent-cta').value = state.tentCta || 'Понравилось у нас? Поделитесь за 30 секунд!';
  $('c-short-script-link').checked = state.shortScriptLink !== false;
  bindEvents();
  renderAll();
})();
