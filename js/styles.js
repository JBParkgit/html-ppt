/* 요소 효과와 스타일 프리셋 — 속성 패널(요소를 선택했을 때)
 *  - 효과: 그림자 · 빛 번짐 · 안쪽 그림자 · 흐림 · 유리 · 색 보정 · 겹침 방식 · 그라데이션 채우기 · 테두리 종류 · 글자 외곽선/그림자/그라데이션
 *    (그리는 쪽은 core.js 의 elFilter · applyBoxStyle · applyTextStyle · applyTextFill)
 *  - 스타일 프리셋: 모양(색·테두리·그림자·효과)을 묶어 두었다가 한 번에 입힌다. 내장 프리셋 + 내 프리셋(localStorage 'hppt.stylePresets').
 *    내장 프리셋의 '@accent' 같은 색 이름은 입히는 순간 지금 덱의 테마 색으로 바뀐다. 위치·크기·내용·글꼴·글자 크기는 건드리지 않는다. */
const Styles = (() => {
  const S = {};
  const h = (...a) => Panels.h(...a);
  const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

  /* ---------- 어떤 요소에 어떤 속성을 쓸 수 있나 ---------- */
  const FX_KEYS = ['opacity', 'shadow', 'shadowFx', 'glow', 'fxBlur', 'fx', 'blend'];
  const BOX_KEYS = ['fill', 'grad', 'borderWidth', 'borderColor', 'borderStyle', 'radius', 'innerShadow', 'backdropBlur'];
  const TEXT_KEYS = ['color', 'bold', 'italic', 'textShadow', 'textShadowFx', 'textStroke', 'textGrad'];
  const IMG_KEYS = ['radius', 'borderWidth', 'borderColor', 'borderStyle', 'grayscale', 'brightness', 'contrast', 'sepia', 'blur'];
  const isLine = (el) => el.type === 'shape' && el.shape === 'line';
  const hasBox = (el) => (el.type === 'text' || el.type === 'shape') && !isLine(el);
  const hasText = hasBox;
  const isPic = (el) => el.type === 'image' || el.type === 'video';
  // 프리셋 분류: box(상자) · text(글자) · image(이미지) · any(효과)
  const catOf = (el) => (hasBox(el) ? 'box' : isPic(el) ? 'image' : 'any');
  const keysFor = (el) => FX_KEYS.concat(hasBox(el) ? BOX_KEYS.concat(TEXT_KEYS) : isPic(el) ? IMG_KEYS : []);
  const CAT_LABEL = { box: '상자', text: '글자', image: '이미지', any: '효과', mine: '내 프리셋' };

  /* ---------- 색 ---------- */
  const hexToRgb = (c) => {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(c || '').trim());
    if (!m) return null;
    const x = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
    return [parseInt(x.slice(0, 2), 16), parseInt(x.slice(2, 4), 16), parseInt(x.slice(4, 6), 16)];
  };
  // 색 문자열 → { hex, a }  (rgba( ) 와 #rrggbb 를 읽는다)
  function parseColor(c, defHex, defA) {
    const s = String(c || '').trim();
    const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?\s*\)$/i.exec(s);
    if (m) return { hex: '#' + [m[1], m[2], m[3]].map((v) => Math.max(0, Math.min(255, Math.round(+v))).toString(16).padStart(2, '0')).join(''), a: m[4] == null ? 1 : +m[4] };
    const rgb = hexToRgb(s);
    if (rgb) return { hex: '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join(''), a: 1 };
    return { hex: defHex || '#000000', a: defA == null ? 1 : defA };
  }
  const toColor = (hex, a) => { const r = hexToRgb(hex) || [0, 0, 0]; return a >= 1 ? hex : `rgba(${r[0]},${r[1]},${r[2]},${Math.round(a * 100) / 100})`; };
  const lum = (hex) => { const r = hexToRgb(hex) || [0, 0, 0]; return (0.299 * r[0] + 0.587 * r[1] + 0.114 * r[2]) / 255; };
  // '@accent', '@accent/0.2' 같은 테마 색 이름을 지금 덱의 색으로 바꾼다
  function themeColors() {
    const t = deckTheme(Store.deck);
    const bg = (t.bg && t.bg.color) || '#ffffff';
    return { accent: t.accent, accent2: t.accent2, title: t.title, text: t.text, bg, onAccent: lum(parseColor(t.accent).hex) > 0.62 ? '#1f2430' : '#ffffff', onBg: lum(parseColor(bg).hex) > 0.55 ? '#1f2430' : '#ffffff' };
  }
  function resolve(v, tc) {
    if (typeof v === 'string' && v[0] === '@') {
      const [name, alpha] = v.slice(1).split('/');
      const c = tc[name] || '#888888';
      return alpha ? toColor(parseColor(c).hex, +alpha) : c;
    }
    if (Array.isArray(v)) return v.map((x) => resolve(x, tc));
    if (v && typeof v === 'object') { const o = {}; Object.keys(v).forEach((k) => { o[k] = resolve(v[k], tc); }); return o; }
    return v;
  }

  /* ---------- 내장 프리셋 ---------- */
  const sh = (x, y, blur, color) => ({ x, y, blur, color });
  const NO_FX = { opacity: 1, shadow: 0, shadowFx: null, glow: null, fxBlur: 0, fx: null, blend: null };
  const NO_BOX = { grad: null, borderWidth: 0, borderStyle: null, innerShadow: null, backdropBlur: 0 };
  const NO_TEXT = { textShadow: false, textShadowFx: null, textStroke: null, textGrad: null };
  const NO_IMG = { borderWidth: 0, borderStyle: null, grayscale: 0, brightness: 1, contrast: 1, sepia: 0, blur: 0 };
  const B = (id, name, cat, props, dark) => ({ id: 'b-' + id, name, cat, props, builtin: true, dark: !!dark });
  const BUILTIN = [
    // 효과 — 어떤 요소에나
    B('fx-none', '효과 없음', 'any', { ...NO_FX }),
    B('fx-soft', '부드러운 그림자', 'any', { ...NO_FX, shadowFx: sh(0, 10, 24, 'rgba(15,23,42,0.28)') }),
    B('fx-float', '떠 있는 그림자', 'any', { ...NO_FX, shadowFx: sh(0, 30, 56, 'rgba(15,23,42,0.32)') }),
    B('fx-hard', '딱딱한 그림자', 'any', { ...NO_FX, shadowFx: sh(12, 12, 0, 'rgba(17,17,17,0.85)') }),
    B('fx-color', '색 그림자', 'any', { ...NO_FX, shadowFx: sh(0, 16, 32, '@accent/0.5') }),
    B('fx-glow', '빛 번짐', 'any', { ...NO_FX, glow: { color: '@accent', size: 22, strength: 2 } }),
    B('fx-blur', '흐림', 'any', { ...NO_FX, fxBlur: 6 }),
    B('fx-gray', '흑백', 'any', { ...NO_FX, fx: { grayscale: 1 } }),
    B('fx-faint', '반투명', 'any', { ...NO_FX, opacity: 0.55 }),
    // 상자 — 텍스트 상자 · 도형의 채우기와 테두리 (글자색은 읽히도록 함께 바꾼다)
    B('bx-card', '흰 카드', 'box', { ...NO_FX, ...NO_BOX, fill: '#ffffff', color: '#1f2430', shadowFx: sh(0, 10, 24, 'rgba(15,23,42,0.22)') }),
    B('bx-accent', '강조 채우기', 'box', { ...NO_FX, ...NO_BOX, fill: '@accent', color: '@onAccent' }),
    B('bx-soft', '연한 강조', 'box', { ...NO_FX, ...NO_BOX, fill: '@accent/0.14', color: '@title' }),
    B('bx-grad', '그라데이션', 'box', { ...NO_FX, ...NO_BOX, fill: '@accent', grad: { angle: 135, colors: ['@accent', '@accent2'] }, color: '#ffffff', shadowFx: sh(0, 14, 30, '@accent/0.45') }),
    B('bx-glass', '유리', 'box', { ...NO_FX, ...NO_BOX, fill: 'rgba(255,255,255,0.22)', color: '@onBg', borderWidth: 2, borderColor: 'rgba(255,255,255,0.7)', backdropBlur: 12, shadowFx: sh(0, 12, 30, 'rgba(15,23,42,0.2)') }),
    B('bx-outline', '외곽선', 'box', { ...NO_FX, ...NO_BOX, fill: 'transparent', borderWidth: 4, borderColor: '@title', color: '@title' }),
    B('bx-dash', '점선', 'box', { ...NO_FX, ...NO_BOX, fill: '@accent/0.1', borderWidth: 3, borderStyle: 'dashed', borderColor: '@accent', color: '@title' }),
    B('bx-dark', '어두운 카드', 'box', { ...NO_FX, ...NO_BOX, fill: '#1f2430', color: '#ffffff', shadowFx: sh(0, 14, 30, 'rgba(15,23,42,0.35)') }),
    B('bx-pressed', '눌린 면', 'box', { ...NO_FX, ...NO_BOX, fill: '#e6eaf1', color: '#1f2430', innerShadow: sh(5, 7, 18, 'rgba(60,72,100,0.45)') }),
    B('bx-sticker', '스티커', 'box', { ...NO_FX, ...NO_BOX, fill: '#fde047', color: '#1f2430', borderWidth: 8, borderColor: '#ffffff', shadowFx: sh(0, 6, 14, 'rgba(0,0,0,0.3)') }),
    B('bx-neon', '네온', 'box', { ...NO_FX, ...NO_BOX, fill: 'transparent', borderWidth: 4, borderColor: '@accent', color: '@accent', glow: { color: '@accent', size: 18, strength: 2 } }, true),
    // 글자
    B('tx-plain', '효과 없음', 'text', { ...NO_TEXT }),
    B('tx-accent', '강조색', 'text', { ...NO_TEXT, color: '@accent', bold: true }),
    B('tx-shadow', '그림자', 'text', { ...NO_TEXT, textShadowFx: sh(0, 8, 18, 'rgba(0,0,0,0.35)') }),
    B('tx-outline', '외곽선', 'text', { ...NO_TEXT, color: '#ffffff', textStroke: { width: 10, color: '@title' } }),
    B('tx-3d', '입체', 'text', { ...NO_TEXT, color: '@accent', textShadowFx: sh(6, 6, 0, '@title') }),
    B('tx-grad', '그라데이션', 'text', { ...NO_TEXT, textGrad: { angle: 90, colors: ['@accent', '@accent2'] } }),
    B('tx-sticker', '스티커', 'text', { ...NO_TEXT, color: '@accent', textStroke: { width: 14, color: '#ffffff' }, textShadowFx: sh(0, 6, 12, 'rgba(0,0,0,0.35)') }),
    B('tx-neon', '네온', 'text', { ...NO_TEXT, color: '#ffffff', textShadowFx: sh(0, 0, 22, '@accent') }, true),
    // 이미지 · 동영상
    B('im-plain', '원본', 'image', { ...NO_FX, ...NO_IMG, radius: 0 }),
    B('im-card', '둥근 카드', 'image', { ...NO_FX, ...NO_IMG, radius: 28, shadowFx: sh(0, 18, 40, 'rgba(15,23,42,0.3)') }),
    B('im-frame', '흰 액자', 'image', { ...NO_FX, ...NO_IMG, radius: 0, borderWidth: 16, borderColor: '#ffffff', shadowFx: sh(0, 12, 30, 'rgba(15,23,42,0.35)') }),
    B('im-circle', '원형', 'image', { ...NO_FX, ...NO_IMG, radius: 9999 }),
    B('im-mono', '흑백', 'image', { ...NO_FX, ...NO_IMG, grayscale: 1, contrast: 1.1 }),
    B('im-vintage', '빈티지', 'image', { ...NO_FX, ...NO_IMG, sepia: 0.7, contrast: 0.9, brightness: 1.05 }),
    B('im-vivid', '선명', 'image', { ...NO_FX, ...NO_IMG, contrast: 1.15, fx: { saturate: 1.25 } }),
    B('im-haze', '흐린 배경', 'image', { ...NO_FX, ...NO_IMG, blur: 10, brightness: 0.92 }),
  ];

  /* ---------- 내 프리셋 (이 브라우저에 저장) ---------- */
  const KEY = 'hppt.stylePresets';
  let mine = [];
  try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); if (Array.isArray(v)) mine = v.filter((p) => p && p.id && p.props); } catch (e) { /* 저장소 막힘 */ }
  const saveMine = () => { try { localStorage.setItem(KEY, JSON.stringify(mine)); } catch (e) { UI.toast('프리셋을 저장하지 못했습니다 (브라우저 저장소가 막혀 있음)', 'error'); } };
  S.presets = () => mine.concat(BUILTIN);

  /* ---------- 읽기 · 입히기 ---------- */
  // 요소의 지금 모양을 프리셋 속성으로 읽는다 (없는 값은 null → 입힐 때 지운다)
  S.styleOf = function (el) {
    const props = {};
    keysFor(el).forEach((k) => { props[k] = el[k] == null ? null : clone(el[k]); });
    return { cat: catOf(el), props };
  };
  // 프리셋 속성 가운데 이 요소에 쓸 수 있는 것만 넣는다
  function applyTo(el, props) {
    const ok = new Set(keysFor(el));
    Object.keys(props).forEach((k) => {
      if (!ok.has(k)) return;
      if (props[k] == null) delete el[k]; else el[k] = clone(props[k]);
    });
  }
  S.apply = function (preset, els) {
    els = els || Store.selected();
    if (!els.length) return;
    const props = resolve(preset.props, themeColors());
    Store.checkpoint();
    els.forEach((el) => applyTo(el, props));
    Store.emit({ content: true });
  };

  /* ---------- 프리셋 미리보기 ---------- */
  const SAMPLE_IMG = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 200"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8ec5ff"/><stop offset="1" stop-color="#ffe3c2"/></linearGradient></defs><rect width="300" height="200" fill="url(#s)"/><circle cx="222" cy="58" r="24" fill="#fff6d6"/><path d="M0 150 L70 80 L125 135 L175 95 L300 170 V200 H0Z" fill="#5b8c6e"/><path d="M0 172 L95 128 L190 168 L300 140 V200 H0Z" fill="#3f6b55"/></svg>');
  const PW = 480, PH = 300, TILE_W = 76;
  const tileCache = new Map();
  function previewNode(preset, el) {
    const t = deckTheme(Store.deck), tc = themeColors();
    const sbg = Store.slide().bg || {};
    const bg = preset.dark ? { type: 'color', color: '#12141c' } : (sbg.type === 'color' || sbg.type === 'gradient') ? sbg : { type: 'color', color: tc.bg };
    const cat = preset.cat === 'mine' ? preset.from : preset.cat;
    const src = cat === 'image' ? (isPic(el) && el.type === 'image' && el.src ? el.src : SAMPLE_IMG) : '';
    const key = [preset.id, JSON.stringify(preset.props), JSON.stringify(bg), JSON.stringify(tc), src].join('|');
    if (tileCache.has(key)) return tileCache.get(key).cloneNode(true);
    const base = { id: 'pv', x: 90, y: 65, w: 300, h: 170, rotation: 0, opacity: 1 };
    let pe;
    if (cat === 'image') pe = Object.assign(base, { type: 'image', src, fit: 'cover' });
    else if (cat === 'text') pe = Object.assign(base, { type: 'text', x: 20, w: 440, html: '가나 Aa', fontSize: 110, bold: true, align: 'center', valign: 'middle', color: t.title, fontFamily: t.fontTitle });
    else if (cat === 'box') pe = Object.assign(base, { type: 'shape', shape: 'rounded', html: '가나다', fontSize: 64, bold: true, align: 'center', valign: 'middle', fill: tc.accent, color: tc.onAccent });
    else pe = Object.assign(base, { type: 'shape', shape: 'rounded', html: '', fill: tc.accent });
    const props = resolve(preset.props, tc);
    Object.keys(props).forEach((k) => { if (props[k] == null) delete pe[k]; else pe[k] = clone(props[k]); });
    const deck = { width: PW, height: PH, theme: Store.deck.theme };
    const node = Core.renderSlide(deck, { id: 'pv', bg, elements: [pe], anims: [], transition: { type: 'none' } }, { mode: 'thumb', resolve: Media.resolve });
    const sc = TILE_W / PW;
    node.style.transform = `scale(${sc})`;
    node.style.transformOrigin = '0 0';
    const wrap = h('span', { class: 'sp-view', style: `width:${TILE_W}px;height:${Math.round(PH * sc)}px` });
    wrap.appendChild(node);
    if (tileCache.size > 400) tileCache.clear();
    tileCache.set(key, wrap);
    return wrap.cloneNode(true);
  }

  /* ---------- 패널: 스타일 프리셋 ---------- */
  let tab = ''; // 지금 보고 있는 분류
  function presetSection(el, sel) {
    const cats = hasBox(el) ? ['box', 'text', 'any'] : isPic(el) ? ['image', 'any'] : ['any'];
    const usable = mine.filter((p) => cats.includes(p.from));
    if (usable.length) cats.push('mine');
    if (!cats.includes(tab)) tab = cats[0];
    const list = tab === 'mine' ? usable : BUILTIN.filter((p) => p.cat === tab);
    const rerender = () => Panels.renderProps();
    const tabs = h('div', { class: 'sp-tabs' }, cats.map((c) => h('button', { class: 'sp-tab' + (c === tab ? ' on' : ''), onclick: () => { tab = c; rerender(); } }, CAT_LABEL[c])));
    const grid = h('div', { class: 'sp-grid' }, list.map((p) => {
      const tile = h('button', {
        class: 'sp-tile' + (p.builtin ? '' : ' mine'), title: p.name + (p.builtin ? '' : ' (내 프리셋 · 우클릭: 이름 바꾸기·삭제)'),
        onclick: () => { S.apply(p, sel); },
        oncontextmenu: (e) => {
          if (p.builtin) return;
          e.preventDefault();
          UI.menu(tile, [
            ['✎ 이름 바꾸기', () => { const n = window.prompt('프리셋 이름', p.name); if (n && n.trim()) { p.name = n.trim().slice(0, 30); saveMine(); rerender(); } }, ''],
            ['🗑 삭제', () => { mine = mine.filter((x) => x.id !== p.id); saveMine(); rerender(); }, ''],
          ]);
        },
      }, previewNode(p, el), h('span', { class: 'sp-name' }, p.name));
      return tile;
    }));
    const save = () => {
      const n = window.prompt('지금 선택한 요소의 모양을 프리셋으로 저장합니다.\n프리셋 이름:', (Panels.elLabel(el).split(' · ')[0] || '스타일') + ' 스타일');
      if (!n || !n.trim()) return;
      const st = S.styleOf(el);
      mine.unshift({ id: 'u-' + Date.now().toString(36), name: n.trim().slice(0, 30), cat: 'mine', from: st.cat, props: st.props });
      saveMine();
      tab = 'mine';
      UI.toast(`“${n.trim()}” 프리셋을 저장했습니다 — 내 프리셋 탭에서 다른 요소에 입힐 수 있습니다`);
      rerender();
    };
    return h('div', { class: 'p-sec' }, h('div', { class: 'p-sec-title' }, '스타일 프리셋', h('button', { class: 'p-mini', title: '선택한 요소의 지금 모양(색·테두리·그림자·효과)을 내 프리셋으로 저장', onclick: save }, '＋ 지금 모양 저장')),
      tabs, grid);
  }

  /* ---------- 패널: 효과 ---------- */
  let pending = false;
  const begin = () => { if (!pending) { Store.checkpoint(); pending = true; } };
  const done = () => { pending = false; };
  // 값을 바꾼다. fn(el) 이 요소를 직접 고친다. rebuild 면 패널을 다시 그린다(켜고 끄기), 아니면 그대로 둔다(슬라이더를 끄는 중)
  function change(fn, rebuild) {
    begin();
    Store.selected().forEach(fn);
    Panels.suppress = true;
    Store.emit({ content: true });
    Panels.suppress = false;
    if (rebuild) { done(); Panels.renderProps(); }
  }
  const row = (label, ...ctrls) => h('label', { class: 'p-row' }, h('span', { class: 'p-lab' }, label), h('div', { class: 'p-ctrl' }, ...ctrls));
  function slider(value, min, max, step, set) {
    const out = h('span', { class: 'p-rv' }, String(value));
    return h('div', { class: 'p-range' }, h('input', { type: 'range', min, max, step, value, oninput: (e) => { out.textContent = e.target.value; set(+e.target.value); }, onchange: done }), out);
  }
  const colorInput = (hex, set) => h('input', { type: 'color', class: 'p-color', value: hex, oninput: (e) => set(e.target.value), onchange: done });
  const onOff = (on, label, set) => h('label', { class: 'p-check p-strong' }, h('input', { type: 'checkbox', checked: !!on, onchange: (e) => set(e.target.checked) }), label);
  // 접었다 펴는 묶음. 켜져 있는 효과는 제목에 점으로 표시한다.
  const open = new Set(['shadow']);
  function group(id, title, active, ...kids) {
    const d = h('details', { class: 'fx-group' + (active ? ' active' : ''), open: open.has(id) }, h('summary', null, title, active ? h('i', { class: 'fx-dot', title: '적용됨' }) : null), ...kids);
    d.addEventListener('toggle', () => { if (d.open) open.add(id); else open.delete(id); });
    return d;
  }
  // 객체 속성(el[key] = { … })의 한 칸을 바꾼다
  const setIn = (key, def, sub, val) => change((e) => { e[key] = Object.assign({}, def, e[key] || {}, { [sub]: val }); });

  // { x, y, blur, color } 묶음 (그림자 · 안쪽 그림자 · 글자 그림자)
  function shadowRows(key, cur, def, range, before) {
    const c = parseColor(cur.color, '#000000', 0.35);
    const set = (sub, v) => change((e) => { if (before) before(e); e[key] = Object.assign({}, def, cur, e[key] || {}, { [sub]: v }); });
    return [
      row('색', colorInput(c.hex, (v) => { c.hex = v; set('color', toColor(c.hex, c.a)); })),
      row('진하기', slider(c.a, 0, 1, 0.05, (v) => { c.a = v; set('color', toColor(c.hex, c.a)); })),
      row('흐림', slider(cur.blur, 0, range, 1, (v) => set('blur', v))),
      row('가로', slider(cur.x, -range, range, 1, (v) => set('x', v))),
      row('세로', slider(cur.y, -range, range, 1, (v) => set('y', v))),
    ];
  }
  const BLENDS = [['', '보통'], ['multiply', '곱하기 (어둡게)'], ['screen', '스크린 (밝게)'], ['overlay', '오버레이'], ['darken', '어두운 쪽'], ['lighten', '밝은 쪽'], ['soft-light', '소프트 라이트'], ['hard-light', '하드 라이트'], ['color-dodge', '색 닷지'], ['color-burn', '색 번'], ['difference', '차이'], ['luminosity', '밝기만']];

  function effectSection(el) {
    const tc = themeColors();
    const kids = [];
    const box = hasBox(el), pic = isPic(el), txt = hasText(el);

    // 그림자 (예전의 그림자 숫자는 같은 모양의 값으로 읽는다)
    const legacy = +el.shadow > 0 ? { x: 0, y: +el.shadow, blur: +el.shadow * 2, color: 'rgba(0,0,0,0.35)' } : null;
    const shDef = { x: 0, y: 10, blur: 24, color: 'rgba(15,23,42,0.3)' };
    const shCur = el.shadowFx || legacy;
    kids.push(group('shadow', '그림자', !!shCur,
      onOff(shCur, '그림자 넣기', (on) => change((e) => { if (on) e.shadowFx = Object.assign({}, shDef); else delete e.shadowFx; e.shadow = 0; }, true)),
      ...(shCur ? shadowRows('shadowFx', Object.assign({}, shDef, shCur), shDef, 80, (e) => { e.shadow = 0; }) : [])));

    // 빛 번짐
    const glDef = { color: tc.accent, size: 20, strength: 2 };
    const gl = el.glow && +el.glow.size > 0 ? Object.assign({}, glDef, el.glow) : null;
    kids.push(group('glow', '빛 번짐 (네온)', !!gl,
      onOff(gl, '빛 번짐 넣기', (on) => change((e) => { if (on) e.glow = Object.assign({}, glDef); else delete e.glow; }, true)),
      ...(gl ? [
        row('색', colorInput(parseColor(gl.color, tc.accent).hex, (v) => setIn('glow', glDef, 'color', v))),
        row('크기', slider(gl.size, 1, 80, 1, (v) => setIn('glow', glDef, 'size', v))),
        row('세기', slider(gl.strength, 1, 4, 1, (v) => setIn('glow', glDef, 'strength', v))),
      ] : [])));

    if (box) {
      // 채우기 그라데이션
      const base = el.fill && el.fill !== 'transparent' ? parseColor(el.fill, tc.accent).hex : tc.accent;
      const gDef = { angle: 135, colors: [base, tc.accent2] };
      const g = el.grad && Array.isArray(el.grad.colors) && el.grad.colors.length >= 2 ? el.grad : null;
      const setStop = (i, v) => change((e) => { const cur = e.grad || gDef; const colors = cur.colors.slice(); colors[i] = v; e.grad = { angle: cur.angle, colors }; });
      kids.push(group('grad', '그라데이션 채우기', !!g,
        onOff(g, '그라데이션으로 채우기', (on) => change((e) => { if (on) e.grad = clone(gDef); else delete e.grad; }, true)),
        ...(g ? [
          row('색', colorInput(parseColor(g.colors[0]).hex, (v) => setStop(0, v)), h('span', { class: 'p-unit' }, '→'), colorInput(parseColor(g.colors[g.colors.length - 1]).hex, (v) => setStop(g.colors.length - 1, v)),
            h('button', { class: 'p-mini', title: '두 색을 맞바꿉니다', onclick: () => change((e) => { if (e.grad) e.grad = { angle: e.grad.angle, colors: e.grad.colors.slice().reverse() }; }, true) }, '⇄')),
          row('방향', slider(+g.angle || 0, 0, 360, 5, (v) => change((e) => { e.grad = { angle: v, colors: (e.grad || gDef).colors }; })), h('span', { class: 'p-unit' }, '°')),
        ] : [])));

      // 테두리 종류 · 안쪽 그림자 · 유리
      const inDef = { x: 0, y: 6, blur: 16, color: 'rgba(0,0,0,0.4)' };
      kids.push(group('inner', '안쪽 그림자', !!el.innerShadow,
        onOff(el.innerShadow, '안쪽 그림자 넣기', (on) => change((e) => { if (on) e.innerShadow = Object.assign({}, inDef); else delete e.innerShadow; }, true)),
        ...(el.innerShadow ? shadowRows('innerShadow', Object.assign({}, inDef, el.innerShadow), inDef, 60) : [])));
      kids.push(group('glass', '유리 (뒤를 흐리게 비추기)', +el.backdropBlur > 0,
        row('흐림', slider(+el.backdropBlur || 0, 0, 40, 1, (v) => change((e) => { if (v > 0) e.backdropBlur = v; else delete e.backdropBlur; }))),
        h('div', { class: 'p-btns wrap' }, h('button', { class: 'p-btn', title: '채우기를 반투명한 흰색으로 바꾸고 흐림을 넣습니다', onclick: () => S.apply(BUILTIN.find((p) => p.id === 'b-bx-glass')) }, '유리 모양 한 번에')),
        h('p', { class: 'p-hint' }, '채우기가 반투명해야 뒤가 비쳐 보입니다. 빛 번짐·색 보정·흐림과 함께 쓰면 유리 효과가 꺼집니다.')));
    }
    if (box || pic) {
      kids.push(group('border', '테두리 종류', !!el.borderStyle && el.borderStyle !== 'solid',
        row('종류', h('select', { class: 'p-sel', onchange: (e) => change((x) => { if (e.target.value) x.borderStyle = e.target.value; else delete x.borderStyle; if (e.target.value && !(+x.borderWidth > 0)) x.borderWidth = 3; }, true) },
          [['', '실선'], ['dashed', '파선'], ['dotted', '점선'], ['double', '겹선']].map(([v, l]) => h('option', { value: v, selected: (el.borderStyle || '') === v }, l)))),
        h('p', { class: 'p-hint' }, '굵기와 색은 위의 "테두리"에서 정합니다. 겹선은 굵기 6 이상에서 보입니다.')));
    }

    if (txt) {
      // 글자 효과
      const tsDef = { x: 0, y: 4, blur: 18, color: 'rgba(0,0,0,0.45)' };
      const tsCur = el.textShadowFx || (el.textShadow ? tsDef : null);
      const stDef = { width: 8, color: tc.title };
      const st = el.textStroke && +el.textStroke.width > 0 ? Object.assign({}, stDef, el.textStroke) : null;
      const tgDef = { angle: 90, colors: [tc.accent, tc.accent2] };
      const tg = el.textGrad && Array.isArray(el.textGrad.colors) && el.textGrad.colors.length >= 2 ? el.textGrad : null;
      const setTg = (i, v) => change((e) => { const cur = e.textGrad || tgDef; const colors = cur.colors.slice(); colors[i] = v; e.textGrad = { angle: cur.angle, colors }; });
      kids.push(group('text', '글자 효과', !!(tsCur || st || tg),
        onOff(tsCur, '글자 그림자', (on) => change((e) => { if (on) e.textShadowFx = Object.assign({}, tsDef); else delete e.textShadowFx; e.textShadow = false; }, true)),
        ...(tsCur ? shadowRows('textShadowFx', Object.assign({}, tsDef, tsCur), tsDef, 40, (e) => { e.textShadow = false; }) : []),
        onOff(st, '글자 외곽선', (on) => change((e) => { if (on) e.textStroke = Object.assign({}, stDef); else delete e.textStroke; }, true)),
        ...(st ? [
          row('색', colorInput(parseColor(st.color, tc.title).hex, (v) => setIn('textStroke', stDef, 'color', v))),
          row('굵기', slider(st.width, 1, 40, 1, (v) => setIn('textStroke', stDef, 'width', v))),
        ] : []),
        onOff(tg, '그라데이션 글자', (on) => change((e) => { if (on) e.textGrad = clone(tgDef); else delete e.textGrad; }, true)),
        ...(tg ? [
          row('색', colorInput(parseColor(tg.colors[0]).hex, (v) => setTg(0, v)), h('span', { class: 'p-unit' }, '→'), colorInput(parseColor(tg.colors[tg.colors.length - 1]).hex, (v) => setTg(tg.colors.length - 1, v))),
          row('방향', slider(+tg.angle || 0, 0, 360, 5, (v) => change((e) => { e.textGrad = { angle: v, colors: (e.textGrad || tgDef).colors }; })), h('span', { class: 'p-unit' }, '°')),
          h('p', { class: 'p-hint' }, '글 안에서 따로 색을 준 글자는 그 색 그대로 보입니다.'),
        ] : [])));
    }

    // 흐림 · 색 보정 · 겹침
    const fx = el.fx || {};
    const FXS = [['brightness', '밝기', 0.2, 2, 0.05, 1], ['contrast', '대비', 0.2, 2, 0.05, 1], ['saturate', '채도', 0, 3, 0.05, 1], ['hue', '색조', -180, 180, 5, 0], ['grayscale', '흑백', 0, 1, 0.05, 0], ['sepia', '세피아', 0, 1, 0.05, 0], ['invert', '반전', 0, 1, 0.05, 0]];
    const fxOn = FXS.some(([k, , , , , d]) => fx[k] != null && +fx[k] !== d);
    const setFx = (k, v, d) => change((e) => { const o = Object.assign({}, e.fx || {}); if (v === d) delete o[k]; else o[k] = v; if (Object.keys(o).length) e.fx = o; else delete e.fx; });
    kids.push(group('color', '흐림 · 색 보정', fxOn || +el.fxBlur > 0,
      row('흐림', slider(+el.fxBlur || 0, 0, 40, 0.5, (v) => change((e) => { if (v > 0) e.fxBlur = v; else delete e.fxBlur; }))),
      ...FXS.map(([k, label, min, max, step, d]) => row(label, slider(fx[k] == null ? d : +fx[k], min, max, step, (v) => setFx(k, v, d)))),
      h('div', { class: 'p-btns wrap' }, h('button', { class: 'p-btn', onclick: () => change((e) => { delete e.fx; delete e.fxBlur; }, true) }, '↺ 처음 값으로'))));
    kids.push(group('blend', '겹침 방식', !!el.blend && el.blend !== 'normal',
      row('방식', h('select', { class: 'p-sel', onchange: (e) => change((x) => { if (e.target.value) x.blend = e.target.value; else delete x.blend; }, true) },
        BLENDS.map(([v, l]) => h('option', { value: v, selected: (el.blend && el.blend !== 'normal' ? el.blend : '') === v }, l)))),
      h('p', { class: 'p-hint' }, '아래에 있는 그림·배경과 색이 섞이는 방식입니다.')));

    return h('div', { class: 'p-sec' }, h('div', { class: 'p-sec-title' }, '효과',
      h('button', { class: 'p-mini', title: '그림자·빛 번짐·흐림·색 보정·겹침을 모두 지웁니다', onclick: () => S.apply(BUILTIN[0]) }, '효과 지우기')), ...kids);
  }

  // 속성 패널에 넣을 칸들
  S.presetSection = presetSection;
  S.effectSection = effectSection;
  S.parseColor = parseColor;
  S.BUILTIN = BUILTIN;
  return S;
})();
