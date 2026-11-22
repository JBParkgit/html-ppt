/* 파일 저장/열기, 단독 HTML 내보내기, PDF 인쇄 */
const IO = (() => {
  const FONT_LINK = 'https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;700;900&family=Nanum+Gothic:wght@400;700;800&family=Nanum+Myeongjo:wght@400;700&family=Gowun+Dodum&family=Black+Han+Sans&family=Do+Hyeon&family=Jua&family=Nanum+Pen+Script&family=Montserrat:wght@400;700;900&family=Playfair+Display:wght@400;700&family=Roboto+Mono&display=swap';

  function download(name, blob) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  function safeName(s) { return (String(s || 'presentation').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'presentation').slice(0, 80); }

  // 미디어 참조를 data URL 로 바꾼 사본 — 내보낸 HTML 하나만 있으면(서버·assets 폴더 없이) 다 보이게 한다
  //  - idb:<id>      이 브라우저(없으면 서버 백업)에 있는 파일
  //  - assets/<파일> 처럼 앱 폴더 기준 경로로 적힌 파일 (Claude 가 넣은 이미지·영상·3D)
  //  웹 주소(https:)와 이미 data: 인 것은 그대로 둔다.
  async function inlineDeck(deck) {
    const d = JSON.parse(JSON.stringify(deck));
    const cache = new Map();
    let mediaMissing = 0;
    const read = async (src) => {
      try {
        if (src.startsWith('idb:')) { const b = await Media.blobOf(src.slice(4)); return b ? await Media.blobToDataURL(b) : ''; }
        const r = await fetch(src);
        if (!r.ok) throw new Error(r.status);
        return await Media.blobToDataURL(await r.blob());
      } catch (e) { return null; }
    };
    const conv = async (src) => {
      if (!src || /^(https?:|data:|blob:|\/\/)/i.test(src) || /^music\//.test(src)) return src;
      if (!cache.has(src)) {
        const v = await read(src);
        if (!v) mediaMissing++;
        // 읽지 못했으면: idb 는 비우고, 파일 경로는 그대로 둔다(HTML 옆에 그 파일이 있으면 보인다)
        cache.set(src, v || (src.startsWith('idb:') ? '' : src));
      }
      return cache.get(src);
    };
    for (const s of d.slides) {
      if (s.bg && s.bg.src) s.bg.src = await conv(s.bg.src);
      for (const e of s.elements) if (e.src) e.src = await conv(e.src);
    }
    // 배경음악: 내장 곡(music/…)은 파일을 읽어 HTML 안에 포함
    let musicMissing = 0;
    for (const t of ((d.bgm && d.bgm.tracks) || [])) {
      if (!t.src) continue;
      if (!/^music\//.test(t.src)) t.src = await conv(t.src);
      else {
        try { t.src = await Media.blobToDataURL(await (await fetch(t.src)).blob()); } catch (e) { musicMissing++; }
      }
    }
    if (mediaMissing) UI.toast(`이미지·영상 등 미디어 ${mediaMissing}개를 HTML 에 넣지 못했습니다 — start.bat(로컬 서버)로 실행한 뒤 다시 내보내세요`, 'warn');
    if (musicMissing) UI.toast('내장 배경음악을 HTML 에 넣지 못했습니다 — start.bat(로컬 서버)로 실행한 뒤 다시 내보내세요', 'warn');
    return d;
  }

  async function saveProject() {
    UI.toast('저장 파일을 만드는 중…');
    const deck = Store.deck;
    const media = {};
    for (const src of new Set(Store.allMediaSrcs())) {
      if (src.startsWith('idb:')) media[src] = await Media.toDataURL(src);
    }
    const data = { format: 'html-presentation-studio', version: 1, savedAt: new Date().toISOString(), deck, media };
    download(safeName(deck.title) + '.hppt.json', new Blob([JSON.stringify(data)], { type: 'application/json' }));
    Library.markSaved();
    UI.toast('프로젝트 파일을 저장했습니다');
  }

  // opts.url: 발표 파일의 주소(/decks/<폴더>/<파일>). 미디어를 그 폴더의 media/ 에 따로 둔 발표를 열 때 필요하다.
  async function openProject(file, opts) {
    let data;
    try { data = JSON.parse(await file.text()); } catch (e) { UI.toast('파일을 읽을 수 없습니다', 'error'); return; }
    const deck = data.deck || data;
    if (!deck || !Array.isArray(deck.slides)) { UI.toast('올바른 프레젠테이션 파일이 아닙니다', 'error'); return; }
    // 지금 발표에 저장하지 않은 수정 내용이 있으면 저장할지 먼저 묻는다 (opts.asked: 부른 쪽에서 이미 물었음)
    if (!(opts && opts.asked) && !(await Library.confirmLeave())) return;
    const map = new Map();
    const media = data.media || {};
    const url = (opts && opts.url) || '';
    const base = url ? url.slice(0, url.lastIndexOf('/') + 1) : '';
    const online = /^https?:$/.test(location.protocol);
    let lost = 0;
    for (const [old, val] of Object.entries(media)) {
      if (!val || typeof val !== 'string') continue;
      if (val.startsWith('data:')) { map.set(old, await Media.fromDataURL(val)); continue; }
      // 발표 폴더의 media/<파일> 로 따로 저장된 미디어 (내 발표 ▸ 지금 발표 저장)
      const isIdb = old.startsWith('idb:');
      // 이 브라우저에 그대로 있거나(idb:), 원래 자리에 파일이 있으면(assets/…) 참조를 그대로 둔다
      if (isIdb) { if (await Media.blobOf(old.slice(4))) continue; }
      else if (!online) continue;
      else { try { if ((await fetch(old, { method: 'HEAD', cache: 'no-store' })).ok) continue; } catch (e) { /* 아래에서 폴더의 사본을 쓴다 */ } }
      let blob = null;
      if (base) { try { const r = await fetch(base + val.split('/').map(encodeURIComponent).join('/'), { cache: 'no-store' }); if (r.ok) blob = await r.blob(); } catch (e) { /* 없음 */ } }
      if (!blob) { lost++; continue; }
      if (isIdb) await Media.putAs(old.slice(4), blob); else map.set(old, await Media.put(blob));
    }
    // data URL 로 직접 들어있는 미디어도 IndexedDB 로 옮김
    const fix = async (src) => {
      if (!src) return src;
      if (map.has(src)) return map.get(src);
      if (src.startsWith('data:') && src.length > 2000) { const n = await Media.fromDataURL(src); map.set(src, n); return n; }
      return src;
    };
    for (const t of ((deck.bgm && deck.bgm.tracks) || [])) if (t.src) t.src = await fix(t.src);
    for (const s of deck.slides) {
      s.elements = s.elements || [];
      s.anims = s.anims || [];
      if (s.bg && s.bg.src) s.bg.src = await fix(s.bg.src);
      for (const e of s.elements) if (e.src) e.src = await fix(e.src);
    }
    deck.theme = deck.theme || { id: 'classic' };
    Panels.invalidateThumbs();
    Store.setDeck(deck);
    // 방금 연 내용이 "저장된 상태"다. decks 폴더의 파일이면 그 파일과 이어 두고(내 발표에 저장 = 덮어쓰기), 아니면 끊는다.
    const m = /^\/decks\/(.+)$/.exec(url);
    if (m) Library.linkTo(m[1].split('/').map(decodeURIComponent).join('/')); else Library.unlink();
    Library.markSaved();
    document.getElementById('doc-title').value = deck.title || '';
    if (lost) UI.toast(`“${deck.title || file.name}” 을(를) 열었지만 미디어 ${lost}개를 찾지 못했습니다 — 발표 파일과 같은 폴더의 media 폴더가 있어야 합니다 (📚 내 발표에서 여세요)`, 'warn');
    else UI.toast('“' + (deck.title || file.name) + '” 을(를) 열었습니다');
  }

  async function exportHTML() {
    UI.toast('HTML 파일을 만드는 중…');
    const deck = await inlineDeck(Store.deck);
    const BS = String.fromCharCode(92);
    const json = JSON.stringify(deck).replace(/</g, BS + 'u003c').split(String.fromCharCode(0x2028)).join(BS + 'u2028').split(String.fromCharCode(0x2029)).join(BS + 'u2029');
    // 3D 모델이 있으면 표시 라이브러리를 HTML 안에 넣어 인터넷 없이도 보이게 한다
    let mvScript = '';
    if (deck.slides.some((s) => s.elements.some((e) => e.type === 'model'))) {
      try {
        const r = await fetch('vendor/model-viewer.min.js');
        if (!r.ok) throw new Error(r.status);
        mvScript = `<script type="module" data-hp-mv="1">${(await r.text()).replace(/<\/script/gi, '<' + BS + '/script')}</script>\n`;
      } catch (e) { UI.toast('3D 표시 프로그램을 HTML 에 넣지 못했습니다 — 3D 는 인터넷이 연결된 곳에서만 보입니다 (start.bat 로 실행한 뒤 다시 내보내면 포함됩니다)', 'warn'); }
    }
    const html = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${Core.esc(deck.title || '프레젠테이션')}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="${FONT_LINK}">
<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}
.start{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:rgba(0,0,0,.55);color:#fff;font-family:'Noto Sans KR',sans-serif;z-index:9999;cursor:pointer}
.start b{font-size:28px}.start span{opacity:.8;font-size:15px}.start button{font:inherit;font-size:18px;padding:12px 28px;border-radius:12px;border:0;background:#4dabf7;color:#fff;cursor:pointer}</style>
</head>
<body>
${mvScript}<script>
${PlayerCore.toString()}
(function(){
  var C = PlayerCore(); C.injectCSS();
  var deck = ${json};
  var p = new C.Presenter(document.body, deck, { standalone: true });
  var s = document.createElement('div'); s.className = 'start';
  s.innerHTML = '<b>' + C.esc(deck.title || '') + '</b><button>▶ 발표 시작</button>' + (deck.loop ? '<button data-loop style="background:#495057">🔁 반복 재생 (' + C.esc(deck.loop.range) + ')</button>' : '') + '<span>→/Space 다음 · ← 이전 · F 전체화면 · A 자동재생 · G 전체 보기 · Z 돋보기 · N 노트</span>';
  s.onclick = function(e){ var lp = e.target.closest && e.target.closest('[data-loop]'); s.remove(); p.enterFullscreen(lp ? { presenterView: false } : undefined); if (lp) p.startLoop(deck.loop); else p.go(p.o.start || 0, 0, true); };
  document.body.appendChild(s);
  if (/[#&]loop(?![a-z])/.test(location.hash) && deck.loop) { s.remove(); p.startLoop(deck.loop); }
})();
</script>
</body>
</html>`;
    download(safeName(deck.title) + '.html', new Blob([html], { type: 'text/html' }));
    UI.toast('HTML 파일로 내보냈습니다 — 브라우저에서 바로 발표할 수 있습니다');
  }

  function printPDF() {
    const deck = Store.deck;
    const root = document.createElement('div');
    root.id = 'print-root';
    const st = document.createElement('style');
    st.id = 'print-style';
    st.textContent = `@page{size:${deck.width}px ${deck.height}px;margin:0}
@media print{body>*:not(#print-root){display:none!important}#print-root{display:block!important}
.print-page{width:${deck.width}px;height:${deck.height}px;break-after:page;page-break-after:always;overflow:hidden;position:relative}
.print-page:last-child{break-after:auto;page-break-after:auto}
*{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}}
#print-root{display:none}`;
    deck.slides.forEach((s) => {
      const pg = document.createElement('div');
      pg.className = 'print-page';
      pg.appendChild(Core.renderSlide(deck, s, { mode: 'thumb', resolve: Media.resolve }));
      root.appendChild(pg);
    });
    document.head.appendChild(st);
    document.body.appendChild(root);
    const cleanup = () => { root.remove(); st.remove(); window.removeEventListener('afterprint', cleanup); };
    window.addEventListener('afterprint', cleanup);
    UI.toast('인쇄 창에서 "PDF로 저장"을 선택하세요');
    setTimeout(() => window.print(), 400);
  }

  return { saveProject, openProject, exportHTML, printPDF, inlineDeck, download, FONT_LINK };
})();
