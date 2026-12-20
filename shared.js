/* shared.js -- 華語教學工具箱共用：設定（localStorage）、複製/下載、Gemini（可選）、語音合成、列印分版 */
'use strict';
window.TC = (function () {
  var SKEY = 'tc-toolbox-settings', OLDKEY = 'tbcl-settings';
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function store(k, d) { try { var v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }
  function saveStore(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function settings() {
    var s = store(SKEY, null) || store(OLDKEY, null) || {};
    return { key: s.key || '', model: s.model || 'gemini-2.0-flash', imgModel: s.imgModel || 'gemini-2.5-flash-image' };
  }
  function saveSettings(s) { saveStore(SKEY, s); }
  function msg(box, kind, text) { var el = $(box); if (!el) return; el.className = 'msg ' + kind; el.innerHTML = text; el.style.display = ''; }
  function clearMsg(box) { var el = $(box); if (el) { el.style.display = 'none'; el.innerHTML = ''; } }
  function stripFences(t) { return String(t).replace(/^```[a-zA-Z]*\n?/, '').replace(/```\s*$/, '').trim(); }

  function copyText(text, doneMsg, box) {
    function ok() { if (box) msg(box, 'ok', doneMsg || '已複製到剪貼簿。'); }
    function fallback() {
      var ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy') ? ok() : (box && msg(box, 'info', '瀏覽器拒絕複製，請點選文字後按 Ctrl+C。')); }
      catch (e) { if (box) msg(box, 'info', '自動複製失敗，請點選下方文字後按 Ctrl+C。'); }
      document.body.removeChild(ta);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(ok, fallback);
    } else fallback();
  }
  function download(filename, text, mime) {
    var blob = new Blob([text], { type: (mime || 'text/plain') + ';charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  function dlName(prefix, ext) {
    var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return prefix + '-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + '.' + ext;
  }

  /* ---- Gemini（選配；不用金鑰時各工具的提示詞/模板功能照常運作） ---- */
  function needKey(box) {
    var s = settings();
    if (!s.key) { msg(box, 'err', '尚未設定 Gemini API Key。若只想要提示詞，請用上面「產生提示詞」再複製貼上即可，本功能可跳過。設定方式：到 Google AI Studio 申請免費 Key，填在頁面頂端設定區。'); return null; }
    return s;
  }
  function geminiRaw(prompt, model, key, extra) {
    var body = { contents: [{ parts: [{ text: prompt }] }] };
    if (extra && extra.json) body.generationConfig = { responseMimeType: 'application/json', temperature: 0.7 };
    if (extra && extra.responseModalities) body.generationConfig = Object.assign({ responseModalities: extra.responseModalities }, extra.generationConfig || {});
    if (extra && extra.speechConfig) body.generationConfig = Object.assign({}, body.generationConfig || {}, { speechConfig: extra.speechConfig });
    return fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error('Gemini 回應 ' + r.status + '：' + t.slice(0, 300) + '（模型名可能已變動，請至 AI Studio 查最新可用模型後改設定區）'); });
      return r.json();
    });
  }
  function geminiText(prompt, box) {
    var s = needKey(box); if (!s) return Promise.reject(new Error('nokey'));
    return geminiRaw(prompt, s.model, s.key).then(function (j) {
      var parts = ((((j.candidates || [])[0] || {}).content || {}).parts || []);
      return parts.map(function (p) { return p.text || ''; }).join('');
    });
  }
  function geminiJSON(prompt, box) {
    var s = needKey(box); if (!s) return Promise.reject(new Error('nokey'));
    return geminiRaw(prompt, s.model, s.key, { json: true }).then(function (j) {
      var parts = ((((j.candidates || [])[0] || {}).content || {}).parts || []);
      var t = parts.map(function (p) { return p.text || ''; }).join('');
      if (!t) throw new Error('Gemini 沒有回傳文字，請重試。');
      return JSON.parse(stripFences(t));
    });
  }
  function geminiImage(prompt, box) {
    var s = needKey(box); if (!s) return Promise.reject(new Error('nokey'));
    return geminiRaw(prompt, s.imgModel, s.key, { responseModalities: ['IMAGE'], generationConfig: { temperature: 0.9 } }).then(function (j) {
      var parts = ((((j.candidates || [])[0] || {}).content || {}).parts || []), data = null, mime = 'image/png';
      parts.forEach(function (p) { if (p.inlineData && p.inlineData.data) { data = p.inlineData.data; mime = p.inlineData.mimeType || mime; } });
      if (!data) throw new Error('沒有取得圖片（此模型可能不支援生圖，請換模型或改用提示詞到其他生圖工具）。');
      return 'data:' + mime + ';base64,' + data;
    });
  }

  /* ---- 瀏覽器語音合成（工具 6 聽辨/跟讀；無伺服器、免金鑰） ---- */
  function zhVoice() {
    try {
      var vs = window.speechSynthesis ? speechSynthesis.getVoices() : [];
      var zh = vs.filter(function (v) { return /^zh[-_]/i.test(v.lang) || /Chinese|中文|國語|普通话/i.test(v.name); });
      return zh.filter(function (v) { return /TW|台灣|臺灣/i.test(v.lang + v.name); })[0] || zh[0] || null;
    } catch (e) { return null; }
  }
  function speak(text, opts) {
    opts = opts || {};
    return new Promise(function (resolve, reject) {
      if (!('speechSynthesis' in window)) { reject(new Error('此瀏覽器不支援語音合成，請改用 Chrome/Edge。')); return; }
      try { speechSynthesis.cancel(); } catch (e) {}
      var u = new SpeechSynthesisUtterance(text);
      u.lang = 'zh-TW'; u.rate = opts.rate || 0.9; u.pitch = opts.pitch || 1;
      var v = zhVoice(); if (v) u.voice = v;
      var done = false;
      u.onend = function () { if (!done) { done = true; resolve(); } };
      u.onerror = function (e) { if (!done) { done = true; reject(new Error('語音播放失敗：' + (e && e.error || '未知'))); } };
      speechSynthesis.speak(u);
      /* 部分瀏覽器長句不會觸發 onend，逾時自動完成 */
      setTimeout(function () { if (!done) { done = true; resolve(); } }, Math.max(4000, text.length * 350));
    });
  }
  function stopSpeak() { try { speechSynthesis.cancel(); } catch (e) {} }
  function shuffle(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  /* ---- 列印分版（資訊差 A/B 工作單） ---- */
  function printWhich(which) {
    document.body.setAttribute('data-print', which || '');
    setTimeout(function () { window.print(); }, 30);
  }
  window.addEventListener('afterprint', function () { document.body.removeAttribute('data-print'); });

  /* ---- 設定區注入（每個頁面放 <div id="tc-settings-slot"></div> 即可） ---- */
  function mountSettings() {
    var slot = $('tc-settings-slot'); if (!slot) return;
    var s = settings();
    slot.innerHTML =
      '<section class="card noprint" id="tc-settings"><h2>設定（選配・第一次用才填）</h2>' +
      '<p class="hint">這些工具<b>不填金鑰也能用</b>：提示詞產生、等級比對、資訊差工作單、聽辨語音、描紅習單都在本機瀏覽器運作。只有「直接用 Gemini 生成」按鈕需要 Key。Key 只存本機 localStorage，不上傳。</p>' +
      '<label>Gemini API Key（Google AI Studio 免費申請）</label>' +
      '<input type="password" id="tc-apiKey" autocomplete="off" placeholder="貼上你的 Key（可空白）">' +
      '<div class="row"><div><label>文字模型</label><input type="text" id="tc-model"></div>' +
      '<div><label>生圖模型（工具 3 用）</label><input type="text" id="tc-imgModel"></div></div>' +
      '<button id="tc-btnSaveSet" type="button">儲存設定</button> <span id="tc-setMsg" class="hint"></span></section>';
    $('tc-apiKey').value = s.key; $('tc-model').value = s.model; $('tc-imgModel').value = s.imgModel;
    $('tc-btnSaveSet').addEventListener('click', function () {
      saveSettings({ key: $('tc-apiKey').value.trim(), model: $('tc-model').value.trim() || 'gemini-2.0-flash', imgModel: $('tc-imgModel').value.trim() || 'gemini-2.5-flash-image' });
      $('tc-setMsg').textContent = '已存到這台電腦的瀏覽器。';
    });
  }
  document.addEventListener('DOMContentLoaded', mountSettings);

  return { $, esc: esc, store: store, saveStore: saveStore, settings: settings, saveSettings: saveSettings,
    msg: msg, clearMsg: clearMsg, copyText: copyText, download: download, dlName: dlName,
    geminiText: geminiText, geminiJSON: geminiJSON, geminiImage: geminiImage, stripFences: stripFences,
    speak: speak, stopSpeak: stopSpeak, zhVoice: zhVoice, shuffle: shuffle, wait: wait, printWhich: printWhich };
})();
