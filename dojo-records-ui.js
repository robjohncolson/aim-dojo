/* Parcel 4B. Chorus records and the share card. Loaded only after a person opens one of them. */
(function (root) {
  'use strict';
  if (root.AimDojoRecords) return;

  var MARKUP = ''
    + '<div id="recordsWrap" style="display:none;margin-top:16px">'
    + '<div id="dojoBox" class="boardbox">'
    + '<div class="histhead"><span><span aria-hidden="true">✦</span> <span id="recordsHeader">CHORUS RECORDS</span></span><span class="histsub"><input id="nameInput" maxlength="20" placeholder="your name" autocomplete="off" spellcheck="false"></span></div>'
    + '<div id="dojoTabs" class="dojo-tabs">'
    + '<span class="dt" data-sort="peak_bpm">BPM</span><span class="dt" data-sort="runtime">TIME</span>'
    + '</div>'
    + '<div id="dojoBests" class="histsub" style="margin:0 0 3px;text-align:left;white-space:normal"></div>'
    + '<div id="dojoList" class="boardlist"><div class="board-empty" id="boardLoading">loading…</div></div>'
    + '<button type="button" class="ghost" id="clearLocalBests" style="width:100%;margin-top:8px;font-size:10px;letter-spacing:.1em;padding:8px"><span aria-hidden="true">↺</span> <span id="clearLocalLabel">CLEAR MY LOCAL BESTS</span></button>'
    + '</div></div>'
    + '<div id="shareOverlay" class="hidden">'
    + '<div class="card share-card">'
    + '<p class="eyebrow" id="shareEyebrow">SHARE&nbsp;·&nbsp;RUNS&nbsp;IN&nbsp;ANY&nbsp;BROWSER</p>'
    + '<h1 id="shareTitle">SHARE THE <span class="acc">NIGHT</span></h1>'
    + '<p class="lede" id="shareLede">Send this link to anyone — the night opens instantly in the browser, nothing to install. <b>Scan the code</b> or <b>copy the link</b>.</p>'
    + '<div class="qr" id="qrcode" aria-label="QR code linking to this page"></div>'
    + '<div class="share-url">'
    + '<input id="shareUrl" type="text" readonly aria-label="Shareable link">'
    + '<button class="ghost" id="copyBtn">COPY</button>'
    + '</div>'
    + '<div class="copy-msg" id="copyMsg" role="status" aria-live="polite"></div>'
    + '<div class="dualcols"><button class="ghost" id="shareClose"><span aria-hidden="true">←</span> <span id="backLabel">BACK</span></button></div>'
    + '</div></div>';

  function applyJa(node) {
    var doc = root.document;
    if (!doc || doc.documentElement.lang !== 'ja' || !root.JA) return;
    var J = root.JA;
    function byId(id) { return node.querySelector('#' + id); }
    function txt(id, key) { var e = byId(id); if (e && J[key] != null) e.textContent = J[key]; }
    function html(id, key) { var e = byId(id); if (e && J[key] != null) e.innerHTML = J[key]; }
    function attr(id, name, key) { var e = byId(id); if (e && J[key] != null) e.setAttribute(name, J[key]); }
    txt('recordsHeader', 'recordsHeader');
    attr('nameInput', 'placeholder', 'namePlaceholder');
    txt('boardLoading', 'loading');
    txt('clearLocalLabel', 'clearLocal');
    txt('shareEyebrow', 'shareEyebrow');
    html('shareTitle', 'shareTitleHtml');
    html('shareLede', 'shareLedeHtml');
    attr('qrcode', 'aria-label', 'qrAria');
    attr('shareUrl', 'aria-label', 'shareUrlAria');
    txt('copyBtn', 'copy');
    txt('backLabel', 'back');
  }

  function mount(deps) {
    deps = deps || {};
    if (typeof deps.netEnabled === 'function' && !deps.netEnabled()) return null;
    var doc = root.document;
    if (!doc) return null;
    if (!doc.getElementById('recordsWrap') || !doc.getElementById('shareOverlay')) {
      var holder = doc.createElement('div');
      holder.innerHTML = MARKUP;
      applyJa(holder);
      var wrap = holder.querySelector('#recordsWrap');
      var share = holder.querySelector('#shareOverlay');
      var night = doc.getElementById('nightCardWrap');
      if (wrap && night && night.parentNode) night.parentNode.insertBefore(wrap, night);
      else if (wrap) {
        var btn = doc.getElementById('recordsBtn');
        var row = btn && btn.parentNode;
        if (row && row.parentNode) row.parentNode.insertBefore(wrap, row.nextSibling);
        else doc.body.appendChild(wrap);
      }
      if (share) doc.body.appendChild(share);
    }
    if (typeof deps.bindName === 'function') deps.bindName();
    if (typeof deps.bindTabs === 'function') deps.bindTabs();
    if (typeof deps.bindClear === 'function') deps.bindClear();
    if (typeof deps.bindShare === 'function') deps.bindShare();
    return api;
  }

  var api = { mount: mount };
  root.AimDojoRecords = api;
})(typeof window !== 'undefined' ? window : globalThis);
