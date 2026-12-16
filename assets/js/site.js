/* richShitt — shared behaviour. No data leaves the browser. */

(function () {
  'use strict';

  /* ---- mobile nav ---- */
  var burger = document.getElementById('burger');
  var nav = document.getElementById('nav');
  if (burger && nav) {
    burger.addEventListener('click', function () {
      var open = nav.classList.toggle('open');
      burger.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    nav.addEventListener('click', function (e) {
      if (e.target.tagName === 'A') { nav.classList.remove('open'); burger.setAttribute('aria-expanded', 'false'); }
    });
  }

  /* ---- mark current page in nav ---- */
  var here = location.pathname.split('/').pop() || 'index.html';
  document.querySelectorAll('.nav a').forEach(function (a) {
    var href = a.getAttribute('href');
    if (href === here) a.setAttribute('aria-current', 'page');
  });

  /* ---- money ---- */
  function inr(n) {
    n = Math.round(n);
    var s = String(n), last = s.slice(-3), rest = s.slice(0, -3);
    if (rest) last = ',' + last;
    return '₹' + rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + last;
  }
  window.rsInr = inr;

  /* ---- amount slider ---- */
  var amt = document.getElementById('amt');
  var out = document.getElementById('amtOut');
  if (amt && out) {
    var paint = function () {
      var v = Number(amt.value);
      out.innerHTML = inr(v) + '<small>' + (v >= 5000 ? 'tu to billionaire nikla' : 'dena hai') + '</small>';
    };
    amt.addEventListener('input', paint);
    paint();
  }

  /* ---- swipe deck (bills.html) ---- */
  var stage = document.getElementById('stage');
  if (stage) {
    var cards = Array.prototype.slice.call(stage.querySelectorAll('.swipe-card'));
    var left = document.getElementById('left');
    var total = cards.length;
    var idx = 0;

    function refresh() {
      if (left) left.textContent = (total - idx) + ' bill bache';
      cards.forEach(function (c, i) {
        var d = i - idx;
        c.style.zIndex = String(50 - d);
        if (d < 0) { c.style.display = 'none'; return; }
        c.style.display = '';
        c.style.transform = 'translateY(' + (d * 8) + 'px) scale(' + (1 - d * 0.03) + ')';
        c.style.opacity = d > 3 ? '0' : '1';
      });
      var empty = document.getElementById('empty');
      if (empty) empty.style.display = idx >= total ? 'block' : 'none';
      if (idx >= total) { stage.style.display = 'none'; }
    }

    function fling(card, dir) {
      card.classList.add(dir > 0 ? 'gone-r' : 'gone-l');
      setTimeout(function () { idx++; refresh(); }, 260);
    }

    cards.forEach(function (card, i) {
      var startX = 0, dx = 0, dragging = false;
      card.addEventListener('pointerdown', function (e) {
        if (i !== idx) return;
        dragging = true; startX = e.clientX; dx = 0;
        card.classList.add('dragging');
        card.setPointerCapture(e.pointerId);
      });
      card.addEventListener('pointermove', function (e) {
        if (!dragging) return;
        dx = e.clientX - startX;
        card.style.transform = 'translateX(' + dx + 'px) rotate(' + (dx / 18) + 'deg)';
      });
      card.addEventListener('pointerup', function (e) {
        if (!dragging) return;
        dragging = false;
        card.classList.remove('dragging');
        if (Math.abs(dx) > 90) { fling(card, dx); }
        else { card.style.transform = ''; }
      });
      card.addEventListener('pointercancel', function () { dragging = false; card.classList.remove('dragging'); card.style.transform = ''; });
    });

    document.querySelectorAll('[data-swipe="left"]').forEach(function (b) {
      b.addEventListener('click', function () {
        var card = cards[idx];
        if (!card) return;
        fling(card, -1);
      });
    });
    window.rsAdvance = function () { var c = cards[idx]; if (c) fling(c, 1); };

    var giveBtn = document.querySelector('[data-swipe="right"]');
    if (giveBtn) giveBtn.addEventListener('click', function () {
      var c = cards[idx];
      if (!c) return;
      openSheet(c.dataset.name || 'Someone', c.dataset.title || 'Bill', Number(c.dataset.amt || 0));
    });

    var reset = document.getElementById('reset');
    if (reset) reset.addEventListener('click', function () {
      idx = 0;
      cards.forEach(function (c) { c.className = 'swipe-card'; c.style.transform = ''; });
      refresh();
    });

    refresh();
  }

  /* ---- give sheet ---- */
  var sheet = document.getElementById('sheet');
  function openSheet(name, bill, amount) {
    if (!sheet) return;
    var who = sheet.querySelector('[data-who]');
    var what = sheet.querySelector('[data-what]');
    if (who) who.textContent = name;
    sheet.querySelectorAll('[data-donewho],[data-donewho2]').forEach(function (el) { el.textContent = name; });
    if (what) what.textContent = bill + ' · ' + inr(amount) + ' bacha';
    sheet.classList.add('open');
    document.body.style.overflow = 'hidden';
  }
  function closeSheet() {
    if (!sheet) return;
    sheet.classList.remove('open');
    document.body.style.overflow = '';
  }
  window.rsOpenSheet = openSheet;
  if (sheet) {
    sheet.addEventListener('click', function (e) { if (e.target === sheet || e.target.closest('[data-close]')) closeSheet(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeSheet(); });

    var chosen = 500;
    sheet.querySelectorAll('.chip').forEach(function (c) {
      c.addEventListener('click', function () {
        sheet.querySelectorAll('.chip').forEach(function (x) { x.setAttribute('aria-pressed', 'false'); });
        c.setAttribute('aria-pressed', 'true');
        chosen = Number(c.dataset.amt);
      });
    });
    var go = sheet.querySelector('[data-pay]');
    if (go) go.addEventListener('click', function () {
      var done = sheet.querySelector('[data-done]');
      var pick = sheet.querySelector('[data-pick]');
      if (pick) pick.style.display = 'none';
      if (done) {
        done.style.display = 'block';
        done.querySelector('[data-sum]').textContent = inr(chosen);
      }
      if (window.rsAdvance) window.rsAdvance();
    });
    var again = sheet.querySelector('[data-again]');
    if (again) again.addEventListener('click', function () {
      var done = sheet.querySelector('[data-done]');
      var pick = sheet.querySelector('[data-pick]');
      if (done) done.style.display = 'none';
      if (pick) pick.style.display = '';
    });
  }

  /* ---- post form ---- */
  var postForm = document.getElementById('postForm');
  if (postForm) {
    var kind = 'bill';
    postForm.querySelectorAll('[data-kind]').forEach(function (b) {
      b.addEventListener('click', function () {
        kind = b.dataset.kind;
        postForm.querySelectorAll('[data-kind]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        var docField = document.getElementById('docField');
        if (docField) docField.style.display = kind === 'bill' ? '' : 'none';
      });
    });
    postForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = (document.getElementById('pname').value || 'someone').trim();
      var amount = Number(document.getElementById('pamount').value || 0);
      var review = document.getElementById('review');
      var form = document.getElementById('formFields');
      if (review && form) {
        form.style.display = 'none';
        review.classList.add('on');
        review.querySelector('[data-name]').textContent = name.split(' ')[0];
        review.querySelector('[data-amt]').textContent = amount ? inr(amount) : '₹—';
        review.querySelector('[data-kind]').textContent = kind === 'bill' ? 'Bill' : 'Wish';
        review.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
    var back = document.getElementById('backToForm');
    if (back) back.addEventListener('click', function () {
      document.getElementById('formFields').style.display = '';
      document.getElementById('review').classList.remove('on');
    });
  }

  /* ---- count-up on the big number ---- */
  var big = document.querySelector('[data-count]');
  if (big && 'IntersectionObserver' in window) {
    var target = Number(big.dataset.count);
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        io.disconnect();
        var t0 = performance.now();
        var step = function (t) {
          var p = Math.min(1, (t - t0) / 1100);
          var eased = 1 - Math.pow(1 - p, 3);
          big.textContent = inr(target * eased);
          if (p < 1) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
    }, { threshold: 0.4 });
    io.observe(big);
  }
})();
