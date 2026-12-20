/* 이 창이 편집하는 문서 — 편집기 창마다 다른 발표를 열 수 있게 한다
 *  주소의 ?doc=<id> 가 문서를 가리킨다. 없으면 기본 문서(main, decks/live.hppt.json).
 *  - 기본 문서는 예전처럼 localStorage 에도 자동 저장한다. 다른 문서는 로컬 서버(decks/live/<id>.hppt.json)에만 저장한다.
 *  - 이어진 발표 파일(libPath)과 저장한 시점의 지문(savedSig)은 문서마다 따로 두고, 서버에도 알려 준다. */
const Doc = (() => {
  const MAIN = 'main';
  const params = new URLSearchParams(location.search);
  const raw = params.get('doc') || MAIN;
  const id = /^[a-z0-9][a-z0-9-]{2,40}$/.test(raw) ? raw : MAIN;
  const isMain = id === MAIN;
  const key = (k) => (isMain ? k : k + '.' + id);
  const online = () => typeof Live !== 'undefined' && Live.on;
  const D = { id, isMain, wantsNew: !isMain && params.has('new') };
  const winName = (x) => 'hppt-' + x;
  try { window.name = winName(id); } catch (e) { /* ignore */ }

  // 서버 주소에 이 문서를 붙인다
  D.q = (url, of) => ((of || id) === MAIN ? url : url + (url.includes('?') ? '&' : '?') + 'doc=' + (of || id));
  D.get = (k) => { try { return localStorage.getItem(key(k)) || ''; } catch (e) { return ''; } };
  D.set = (k, v) => { try { if (v) localStorage.setItem(key(k), v); else localStorage.removeItem(key(k)); } catch (e) { /* 저장소 막힘 */ } };
  D.sendMeta = function () {
    if (!online()) return;
    fetch(D.q('/api/docs/meta'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: D.get('hppt.libPath'), sig: D.get('hppt.savedSig') }) }).catch(() => { /* 다음 저장 때 다시 */ });
  };

  D.list = async function () {
    const r = await fetch('/api/docs', { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status === 404 ? '로컬 서버가 예전 버전입니다 — 서버 창을 닫고 start.bat 을 다시 실행하세요' : 'HTTP ' + r.status);
    return (await r.json()).docs;
  };
  // 문서를 별도 창으로 연다. 이미 열린 창이면 앞으로 가져온다.
  D.openWindow = function (of, extra) {
    const url = location.pathname + (of === MAIN ? '' : '?doc=' + of + (extra || ''));
    const w = Math.max(900, Math.round(window.outerWidth * 0.95)), hgt = Math.max(640, Math.round(window.outerHeight * 0.95));
    const win = window.open('', winName(of), `popup,width=${w},height=${hgt},left=${window.screenX + 48},top=${window.screenY + 32}`);
    if (!win) {
      UI.notify('브라우저가 새 창을 막았습니다. 주소창에서 이 사이트의 팝업을 허용하거나 버튼을 눌러 여세요.', [['🪟 창 열기', () => D.openWindow(of, extra)]], 'warn');
      return null;
    }
    let blank = true;
    try { blank = win.location.href === 'about:blank'; } catch (e) { /* 다른 사이트 */ }
    if (blank) win.location.href = url;
    win.focus();
    return win;
  };
  const create = async (body) => {
    const r = await fetch('/api/docs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(r.status === 404 && !data.error ? '로컬 서버가 예전 버전입니다' : data.error === 'not found' ? '로컬 서버가 예전 버전입니다 — 서버 창을 닫고 start.bat 을 다시 실행하세요' : data.error || 'HTTP ' + r.status);
    return data;
  };
  // decks 폴더의 발표 파일을 새 창에서 연다
  D.openFile = async function (path) {
    const d = await create({ path });
    if (d.id === id) { UI.toast('지금 이 창에서 편집 중인 발표입니다'); return; }
    if (d.resumed) UI.toast('저장하지 않고 닫았던 작업을 이어서 엽니다');
    D.openWindow(d.id);
  };
  D.openNew = async function () {
    if (!online()) { UI.toast('새 창 편집은 start.bat(로컬 서버)로 실행했을 때 쓸 수 있습니다', 'warn'); return; }
    try { D.openWindow((await create()).id, '&new=1'); } catch (e) { UI.toast(e.message, 'error'); }
  };
  return D;
})();
