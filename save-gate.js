/* save-gate.js — 回が終わったときの保存（3つのアプリで同じ中身。cva-camera / posture-lab / posture-vection-lab）
 * 2026-12-16（P06 の事故のあと）：iPhone の Safari は、押していないのに続けてダウンロードすると最後の 1 つしか残らない。
 * そこで、回が終わったら画面を覆う「記録を保存する」を実験者が 1 回押し、その操作の中で JSON 1 つだけを保存する。
 * iPhone・iPad では Web Share（ファイル付き）が使えればそれを使う（共有の画面で「"ファイル"に保存」）。使えなければダウンロード。
 * 「保存できた」を押すまで、その回は未保存として扱う（record.meta.saveConfirm.confirmedAt が null）。
 */
(function (global) {
  'use strict';
  const VERSION = 'SG-20261216';
  const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  function downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  // 押した操作の中で呼ぶこと。戻り値：'shared' | 'downloaded' | 'cancelled'
  async function saveText(name, text, type = 'application/json') {
    const blob = new Blob([text], { type });
    if (isIOS && navigator.share && navigator.canShare) {
      let file = null;
      try { file = new File([blob], name, { type }); } catch (e) { file = null; }
      if (file && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file] }); return 'shared'; }
        catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; /* ほかの失敗はダウンロードに切り替える */ }
      }
    }
    downloadBlob(blob, name); return 'downloaded';
  }

  // ---- 画面（DOM と CSS をここで足す）----
  const CSS = `
.sg-overlay{position:fixed;inset:0;z-index:300;background:rgba(16,21,29,.97);color:#fff;display:flex;align-items:center;justify-content:center;padding:calc(20px + env(safe-area-inset-top)) 18px calc(20px + env(safe-area-inset-bottom));overflow:auto;font-size:16px;line-height:1.6}
.sg-overlay[hidden]{display:none}
.sg-box{max-width:560px;width:100%;text-align:center;display:flex;flex-direction:column;gap:14px}
.sg-box h2{margin:0;font-size:24px;line-height:1.4}
.sg-name{margin:0;font-size:13px;color:#c9d2de;word-break:break-all}
.sg-msg{margin:0;font-size:17px;font-weight:700;color:#ffe08a}
.sg-big{display:block;width:100%;min-height:84px;font-size:26px;font-weight:800;border-radius:16px;border:0;background:#1f8f86;color:#fff;cursor:pointer}
.sg-big.sg-ok{background:#2f6fd6}
.sg-big.sg-warn{background:#b3261e}
.sg-small{display:block;width:100%;min-height:48px;font-size:16px;border-radius:12px;border:1px solid #6b7686;background:transparent;color:#e6ebf2;cursor:pointer}
.sg-list{display:flex;flex-direction:column;gap:10px;text-align:left}
.sg-item{display:flex;gap:10px;align-items:center;background:#ffffff14;border-radius:12px;padding:10px}
.sg-item span{flex:1;font-size:13px;word-break:break-all}
.sg-item button{min-height:48px;font-size:16px;font-weight:700;border-radius:10px;border:0;background:#1f8f86;color:#fff;padding:0 14px}
.sg-unsaved-mark{color:#b3261e;font-weight:800}`;
  let ov = null;
  function ensure() {
    if (ov) return ov;
    const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
    ov = document.createElement('div'); ov.className = 'sg-overlay'; ov.hidden = true; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
    ov.innerHTML = '<div class="sg-box"></div>';
    document.body.append(ov);
    return ov;
  }
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function show(children) { const o = ensure(), box = o.firstChild; box.replaceChildren(...children); o.hidden = false; return o; }
  function hide() { if (ov) ov.hidden = true; }

  // 保存の画面。item = { name: ファイル名, label: 表示する名前, getText: () => JSON の文字列, onRequested(result), onConfirmed() }
  // 戻り値の Promise：'confirmed'（保存できた）| 'later'（未保存のまま閉じた）
  function offer(item, opts = {}) {
    return new Promise(resolve => {
      const h = el('h2', null, opts.title || 'この回の記録を保存してください');
      const nm = el('p', 'sg-name', item.label || item.name);
      const msg = el('p', 'sg-msg', isIOS ? '押すと共有の画面が出ます。「"ファイル"に保存」を選んで保存してください。' : '押すと JSON ファイルを 1 つ保存します。');
      const save = el('button', 'sg-big', '記録を保存する');
      const done = el('button', 'sg-big sg-ok', '保存できた'); done.hidden = true;
      const later = el('button', 'sg-small', 'あとで保存する（未保存のまま閉じる）');
      let busy = false;
      save.onclick = async () => {
        if (busy) return; busy = true;
        let text;
        try { text = item.getText(); } catch (e) { msg.textContent = `記録を書き出せませんでした：${e.message}`; busy = false; return; }
        let result;
        try { result = await saveText(item.name, text, 'application/json'); } catch (e) { result = 'error'; }
        busy = false;
        try { item.onRequested && item.onRequested(result); } catch (e) { /* 記録の印だけなので続ける */ }
        if (result === 'cancelled') { msg.textContent = '保存が取り消されました。もう一度「記録を保存する」を押してください。'; return; }
        if (result === 'error') { msg.textContent = '保存を始められませんでした。もう一度押してください。'; return; }
        save.textContent = 'もう一度保存する'; save.classList.add('sg-small'); save.classList.remove('sg-big');
        msg.textContent = 'ファイルが保存されたら「保存できた」を押してください。';
        done.hidden = false;
      };
      done.onclick = () => { try { item.onConfirmed && item.onConfirmed(); } catch (e) { /* 続ける */ } hide(); resolve('confirmed'); };
      later.onclick = () => { hide(); resolve('later'); };
      show([h, nm, msg, save, done, later]);
    });
  }

  // 次の回へ進む前の確かめ。unsaved = 未保存の item（なければ null）。戻り値：true なら進んでよい
  function guard(unsaved) {
    if (!unsaved) return Promise.resolve(true);
    return new Promise(resolve => {
      const h = el('h2', null, '前の回がまだ保存されていません');
      const nm = el('p', 'sg-name', unsaved.label || unsaved.name);
      const save = el('button', 'sg-big', '保存する');
      const go = el('button', 'sg-big sg-warn', 'このまま進む');
      const back = el('button', 'sg-small', 'やめる（戻る）');
      save.onclick = async () => { hide(); await offer(unsaved); resolve(false); };
      go.onclick = () => { hide(); resolve(true); };
      back.onclick = () => { hide(); resolve(false); };
      show([h, nm, save, go, back]);
    });
  }

  // アプリを開いたときの知らせ。items = [item, ...]（未保存の回）
  function notice(items) {
    if (!items || !items.length) return;
    const h = el('h2', null, `保存されていない回が ${items.length} つあります`);
    const p = el('p', 'sg-msg', '1 つずつ「保存する」を押して、JSON を保存してください。記録は端末の中に残っています。');
    const list = el('div', 'sg-list');
    const render = () => {
      list.replaceChildren(...items.filter(x => !x._done).map(item => {
        const row = el('div', 'sg-item'), sp = el('span', null, item.label || item.name), b = el('button', null, '保存する');
        b.onclick = async () => { const r = await offer(item); if (r === 'confirmed') item._done = true; const left = items.filter(x => !x._done); if (left.length) { h.textContent = `保存されていない回が ${left.length} つあります`; show([h, p, list, close]); render(); } };
        row.append(sp, b); return row;
      }));
    };
    const close = el('button', 'sg-small', '閉じる（あとで保存する）'); close.onclick = hide;
    render(); show([h, p, list, close]);
  }

  // 記録の meta に付ける印（足すだけのキー）
  function mark(meta) { meta.saveConfirm = meta.saveConfirm || { rule: VERSION, requestedAt: null, method: null, confirmedAt: null }; return meta.saveConfirm; }
  function isUnsaved(meta) { return !!(meta && meta.saveConfirm && !meta.saveConfirm.confirmedAt); }

  global.SAVE_GATE = { VERSION, isIOS, saveText, offer, guard, notice, mark, isUnsaved };
})(typeof window !== 'undefined' ? window : this);
