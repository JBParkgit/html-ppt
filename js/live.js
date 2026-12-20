/* 실시간 연동: server.js 로 실행하면 편집기와 Claude(스킬 CLI)가 같은 덱을 공유한다 */
const Live = (() => {
  const L = { on: false, rev: 0, cmdSeq: 0, id: 'editor-' + Math.random().toString(36).slice(2, 8), lastJson: '', deferred: false };
  let pushT = null, polling = false;

  function indicator(text, ok) {
    const el = document.getElementById('live-state');
    if (!el) return;
    el.hidden = false;
    el.textContent = text;
    el.classList.toggle('ok', !!ok);
  }

  L.init = async function () {
    if (!/^https?:$/.test(location.protocol)) return;
    let st;
    try {
      const r = await fetch(Doc.q('/api/state'), { cache: 'no-store' });
      if (!r.ok) { if (!Doc.isMain) lost(); return; }
      st = await r.json();
    } catch (e) { if (!Doc.isMain) lost(); return; }
    L.on = true;
    L.cmdSeq = st.cmdSeq || 0;
    const fresh = !(st.rev > 0 && st.slides > 0);
    L.linkSeq = st.linkSeq || 0;
    if (!Doc.isMain || st.path || st.sig) adoptLink(st); // 이어진 파일과 저장 지문은 서버에 있는 것이 기준이다
    else Doc.sendMeta();
    if (!fresh) { await L.pull(true); restoreUnsent(); }
    else { L.rev = st.rev; if (Doc.isMain) L.push(true); }
    const orig = Store.saveNow.bind(Store);
    Store.saveNow = function () { const ok = orig(); L.push(); return ok; };
    Store.on(scheduleSelection);
    document.addEventListener('selectionchange', () => { if (Editor.editing) scheduleSelection(); });
    L.sendSelection(true);
    setInterval(poll, 1200);
    poll();
    window.addEventListener('focus', poll);
    window.addEventListener('pagehide', leave);
    indicator('🔗 Claude 연동', true);
    setTimeout(() => L.backupMedia(), 1500);
    document.getElementById('live-state').title = '로컬 서버(server.js)와 실시간 연동 중입니다. Claude 스킬이 슬라이드를 바꾸면 자동으로 반영됩니다. (덱 파일: decks/' + (Doc.isMain ? 'live.hppt.json' : 'live/' + Doc.id + '.hppt.json') + ')';
    if (fresh && !Doc.isMain) await firstOpen(st.path);
  };

  function adoptLink(st) {
    Doc.set('hppt.libPath', st.path);
    Doc.set('hppt.savedSig', st.sig);
  }

  // 새 창이 처음 열렸을 때: 정해 둔 발표 파일을 열거나, 새 프레젠테이션 창을 띄운다
  async function firstOpen(path) {
    if (Doc.wantsNew) {
      history.replaceState(null, '', location.pathname + '?doc=' + Doc.id);
      Library.markSaved();
      App.themeGallery('new');
      return;
    }
    if (!path) { Library.markSaved(); return; }
    const url = '/decks/' + path.split('/').map(encodeURIComponent).join('/');
    try {
      const r = await fetch(url, { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      await IO.openProject(new File([await r.blob()], path.slice(path.lastIndexOf('/') + 1), { type: 'application/json' }), { url, asked: true });
      Store.resetHistory(); // 불러오기 전의 빈 슬라이드로 되돌아가지 않게
      Store.emit({ structure: true });
    } catch (e) { UI.toast('파일을 열 수 없습니다: decks/' + path, 'error'); }
  }

  // 주소의 문서가 서버에 없다 (버렸거나, 서버가 꺼져 있음)
  function lost() {
    const path = Doc.get('hppt.libPath');
    UI.modal('이 창의 발표를 불러오지 못했습니다', Panels.h('p', null, '로컬 서버(start.bat)가 꺼져 있거나, 이 작업이 정리되었습니다. 이 화면에서 편집한 내용은 저장되지 않습니다.'), [
      ['새로고침', () => { location.reload(); return false; }],
      ['기본 편집기로 가기', () => { location.href = location.pathname; return false; }, path ? '' : 'primary'],
      ...(path ? [['발표 파일 다시 열기', () => { Doc.openFile(path).catch((e) => UI.toast(e.message, 'error')); return false; }, 'primary']] : []),
    ]);
  }

  /* 창을 닫을 때 아직 서버에 올리지 못한 마지막 수정은 이 브라우저에 남겨 두고, 다음에 열 때 올린다 */
  const UNSENT = 'hppt.unsent';
  function leave() {
    try { if (L.lastJson && JSON.stringify(Store.deck) !== L.lastJson) Doc.set(UNSENT, JSON.stringify({ rev: L.rev, deck: Store.deck })); } catch (e) { /* 저장소 막힘 */ }
    navigator.sendBeacon(Doc.q('/api/docs/bye'), JSON.stringify({ source: L.id }));
  }
  function restoreUnsent() {
    const raw = Doc.get(UNSENT);
    if (!raw) return;
    Doc.set(UNSENT, '');
    try {
      const u = JSON.parse(raw);
      if (u.rev !== L.rev) return; // 그 사이 다른 곳에서 바뀌었다
      Store.deck = u.deck;
      Store.cur = Math.min(Store.cur, u.deck.slides.length - 1);
      Store.emit({ structure: true });
      document.getElementById('doc-title').value = u.deck.title || '';
    } catch (e) { /* 무시 */ }
  }

  L.push = function (now) {
    if (!L.on) return;
    clearTimeout(pushT);
    pushT = setTimeout(async () => {
      const j = JSON.stringify(Store.deck);
      if (j === L.lastJson) return;
      try {
        const r = await fetch(Doc.q('/api/deck' + (L.gone ? '?create=1' : '')), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ deck: Store.deck, source: L.id, baseRev: L.rev }) });
        if (r.status === 409) { await L.pull(false, '다른 곳(Claude)에서 바뀐 내용으로 갱신했습니다'); return; }
        if (!r.ok) throw new Error(r.status);
        L.rev = (await r.json()).rev;
        L.lastJson = j;
        L.failed = false;
        if (L.gone) { L.gone = false; Doc.sendMeta(); L.sendSelection(true); }
        L.backupMedia();
        indicator('🔗 Claude 연동', true);
      } catch (e) {
        L.failed = true; // 서버가 다시 켜지면 poll 이 올린다
        indicator('⚠ 연동 끊김', false);
      }
    }, now ? 0 : 400);
  };

  // 지금 선택한 슬라이드·개체·글자를 서버에 알린다 → Claude 가 "선택한 거" 를 알 수 있다 (deck selection)
  const SELECTED_TEXT_MAX = 500;
  let selT = null, lastSel = '';
  function scheduleSelection() {
    clearTimeout(selT);
    selT = setTimeout(() => L.sendSelection(), 150);
  }
  function selectedText() {
    if (!Editor.editing) return '';
    const g = window.getSelection();
    const tc = document.querySelector(`#canvas .hp-el[data-id="${Editor.editing}"] .hp-tc`);
    if (!g || g.isCollapsed || !tc || !tc.contains(g.anchorNode)) return '';
    return g.toString().slice(0, SELECTED_TEXT_MAX);
  }
  L.sendSelection = async function (force) {
    if (!L.on) return;
    const s = Store.slide();
    if (!s) return;
    const body = JSON.stringify({ source: L.id, slideId: s.id, slide: Store.cur + 1, ids: Store.sel, text: selectedText() });
    if (!force && body === lastSel) return;
    lastSel = body;
    try {
      await fetch(Doc.q('/api/selection'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    } catch (e) { lastSel = ''; /* 다음 변경 때 다시 보냄 */ }
  };

  // 브라우저(IndexedDB)에만 있는 그림·동영상·3D 모델을 서버(decks/media)에 백업한다
  let backed = null, backing = false;
  L.backupMedia = async function () {
    if (!L.on || backing) return;
    backing = true;
    try {
      if (!backed) backed = new Set(((await (await fetch('/api/media', { cache: 'no-store' })).json()).ids) || []);
      const ids = [...new Set(Store.allMediaSrcs().filter((s) => s.startsWith('idb:')).map((s) => s.slice(4)))].filter((id) => !backed.has(id));
      let n = 0;
      for (const id of ids) {
        const b = await Media.getBlob(id);
        if (!b) continue;
        const r = await fetch('/api/media/' + encodeURIComponent(id), { method: 'PUT', headers: { 'Content-Type': b.type || 'application/octet-stream' }, body: b });
        if (r.ok) { backed.add(id); n++; }
      }
      if (n) {
        const st = document.getElementById('live-state');
        if (st) st.title = st.title.split(' · 미디어 백업')[0] + ` · 미디어 백업: decks/media (${backed.size}개)`;
      }
    } catch (e) { /* 다음 저장 때 다시 시도 */ }
    backing = false;
  };

  L.pull = async function (initial, msg) {
    try {
      const r = await fetch(Doc.q('/api/deck'), { cache: 'no-store' });
      const data = await r.json();
      if (!data.deck) return;
      apply(data.deck, data.rev, data.source, initial, msg);
    } catch (e) { indicator('⚠ 연동 끊김', false); }
  };

  function apply(deck, rev, source, initial, msg) {
    // 글자를 선택만 해 둔 상태(고친 것 없음)면 편집을 끝내고 바로 반영한다. 입력 중인 글이 있을 때만 미룬다.
    if (Editor.editing && !Editor.editDirty()) Editor.commitEdit();
    if (Editor.editing || document.querySelector('.modal-bg')) {
      if (!L.deferred && Editor.editing) UI.toast('🤖 Claude 가 바꾼 내용이 있습니다 — 글자 편집을 마치면(Esc) 반영됩니다');
      L.deferred = true;
      return;
    }
    L.deferred = false;
    deck.theme = deck.theme || { id: 'classic' };
    (deck.slides || []).forEach((s) => { s.elements = s.elements || []; s.anims = s.anims || []; s.bg = s.bg || { type: 'color', color: '#ffffff' }; s.transition = s.transition || { type: 'none', duration: 700 }; });
    L.rev = rev;
    L.lastJson = JSON.stringify(deck);
    if (document.body.classList.contains('presenting') && App.presenter) {
      Store.deck = deck;
      App.presenter.setDeck(deck);
      UI.toast('🤖 Claude 가 슬라이드를 업데이트했습니다');
      return;
    }
    if (!initial) Store.checkpoint();
    Store.deck = deck;
    if (initial && Store.wantCur) Store.cur = Store.wantCur;
    Store.cur = Math.max(0, Math.min(Store.cur, deck.slides.length - 1));
    Store.sel = Store.sel.filter((id) => Store.slide().elements.some((e) => e.id === id));
    Panels.invalidateThumbs();
    Media.preload(Store.allMediaSrcs());
    Store.emit({ structure: true });
    document.getElementById('doc-title').value = deck.title || '';
    if (!initial) UI.toast(msg || (String(source).startsWith('claude') ? '🤖 Claude 가 슬라이드를 업데이트했습니다' : '슬라이드가 외부에서 업데이트되었습니다'));
  }

  async function poll() {
    if (polling) return;
    polling = true;
    try {
      const r = await fetch(Doc.q('/api/state?editor=' + L.id + (document.hasFocus() ? '&focus=1' : '')), { cache: 'no-store' });
      if (r.status === 404 && !Doc.isMain) { // 서버에서 자리가 사라졌다(오래 잠든 창 등) → 지금 내용으로 다시 만든다
        if (L.lastJson || L.failed) { L.gone = true; L.rev = 0; L.lastJson = ''; L.push(true); }
        return;
      }
      const st = await r.json();
      indicator('🔗 Claude 연동', true);
      if ((st.linkSeq || 0) !== L.linkSeq) { if (st.linkSeq) adoptLink(st); L.linkSeq = st.linkSeq || 0; }
      if (st.hasSelection === false) L.sendSelection(true); // 서버가 다시 시작되면 선택 정보가 비어 있다
      if ((st.rev !== L.rev && st.source !== L.id) || L.deferred) await L.pull(false);
      else if (L.failed) L.push(true);
      if (st.cmdSeq > L.cmdSeq) { L.cmdSeq = st.cmdSeq; exec(st.cmd); }
    } catch (e) {
      indicator('⚠ 연동 끊김', false);
    } finally {
      polling = false;
    }
  }

  function exec(cmd) {
    if (!cmd) return;
    const p = document.body.classList.contains('presenting') ? App.presenter : null;
    const n = Math.max(0, (+cmd.slide || 1) - 1);
    switch (cmd.type) {
      case 'goto': if (p) p.go(Math.min(n, Store.deck.slides.length - 1), 0); else Store.goto(Math.min(n, Store.deck.slides.length - 1)); break;
      case 'present': if (!p) App.present(Math.min(n, Store.deck.slides.length - 1), { noFullscreen: true, autoplay: !!cmd.autoplay }); break;
      case 'stop': if (p) p.exit(); break;
      case 'next': if (p) p.next(); else Store.goto(Store.cur + 1); break;
      case 'prev': if (p) p.prev(); else Store.goto(Store.cur - 1); break;
      case 'select': Store.goto(Math.min(n, Store.deck.slides.length - 1)); if (cmd.el) Store.select([cmd.el]); break;
      case 'toast': UI.toast('🤖 ' + (cmd.text || '')); break;
      default: break;
    }
  }

  return L;
})();

window.addEventListener('DOMContentLoaded', () => setTimeout(() => Live.init(), 50));
