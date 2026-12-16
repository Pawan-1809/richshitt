/* richShitt — client. Talks to /api/demands. No data is stored in the browser
   except the poster's own owner token, so they can confirm what arrived. */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const esc = (v) =>
  String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function inr(n) {
  const s = String(Math.round(Number(n) || 0));
  const last = s.slice(-3);
  const rest = s.slice(0, -3);
  return '₹' + (rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' : '') + last;
}

function timeAgo(iso) {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return mins + ' min ago';
  const h = Math.round(mins / 60);
  if (h < 24) return h + (h === 1 ? ' hour ago' : ' hours ago');
  const d = Math.round(h / 24);
  return d + (d === 1 ? ' day ago' : ' days ago');
}

/* The board list may be up to 30 seconds old on the server. Any write by this
   visitor marks it dirty, so the next board page they open asks for a fresh read. */
const boardDirty = (() => {
  try {
    const v = sessionStorage.getItem('richshitt:boardDirty') === '1';
    if (v) sessionStorage.removeItem('richshitt:boardDirty');
    return v;
  } catch { return false; }
})();

function boardPath(status) {
  const q = [];
  if (status) q.push('status=' + encodeURIComponent(status));
  if (boardDirty) q.push('fresh=1');
  return 'demands' + (q.length ? '?' + q.join('&') : '');
}

async function api(path, opts = {}) {
  const res = await fetch('/api/' + path, {
    headers: opts.body ? { 'content-type': 'application/json' } : undefined,
    ...opts,
  });
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  if (!res.ok) throw new Error((body && body.error) || 'Request failed (' + res.status + ')');
  if (opts.method && opts.method !== 'GET') {
    try { sessionStorage.setItem('richshitt:boardDirty', '1'); } catch {}
  }
  return body;
}

function toast(msg, bad) {
  let t = $('#toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.className = 'toast on' + (bad ? ' bad' : '');
  clearTimeout(t._h);
  t._h = setTimeout(() => { t.className = 'toast'; }, 4200);
}

const ownerKey = (id) => 'richshitt:owner:' + id;
const getOwner = (id) => { try { return localStorage.getItem(ownerKey(id)) || ''; } catch { return ''; } };
const setOwner = (id, tok) => { try { localStorage.setItem(ownerKey(id), tok); } catch {} };

function progress(d) {
  const pct = Math.min(100, Math.round((d.raised / d.amount) * 100));
  return `<div class="bar"><i style="width:${pct}%"></i></div>`;
}

function creditLabel(c) {
  if (!c || c.mode === 'anon') return 'Anonymous';
  return esc(c.name || 'Someone');
}

function creditAvatar(c) {
  if (c && c.photoUrl) return `<img class="avatar" src="${esc(c.photoUrl)}" alt="">`;
  const ch = (c && c.name ? c.name : 'A').trim().charAt(0).toUpperCase();
  return `<span class="avatar letter">${esc(ch)}</span>`;
}

/* ---------- card ---------- */
function demandCard(d, opts = {}) {
  const open = d.status === 'open';
  const pct = Math.min(100, Math.round((d.raised / d.amount) * 100));
  const confirmed = (d.contributions || []).filter((c) => c.status === 'confirmed');
  const pending = (d.contributions || []).filter((c) => c.status === 'pending');
  const payeeLine =
    d.payee.type === 'qr'
      ? `<span class="mono">Payment QR</span>`
      : `<span class="mono">UPI · ${esc(d.payee.upiId)}</span>`;

  return `
  <article class="card demand${open ? '' : ' closed'}" data-id="${esc(d.id)}">
    <div class="card-b">
      <div class="dhead">
        <div>
          <p class="card-who">${esc(d.name)}${d.city ? ' · ' + esc(d.city) : ''}</p>
          <p class="card-t">${esc(d.purpose)}</p>
        </div>
        ${d.status === 'satisfied' ? '<span class="stick mint tilt-s">Satisfied</span>' : ''}
      </div>
      ${d.reason ? `<p class="dreason">${esc(d.reason)}</p>` : ''}
      <div class="damounts">
        <b>${inr(d.amount - d.raised > 0 ? d.amount - d.raised : 0)}</b>
        <span>left of ${inr(d.amount)}</span>
      </div>
      ${progress(d)}
      <p class="dmeta">${pct}% raised · ${confirmed.length} ${confirmed.length === 1 ? 'payer' : 'payers'}${pending.length ? ' · ' + pending.length + ' waiting on the poster' : ''} · ${timeAgo(d.createdAt)}</p>
      ${payeeLine}
      ${opts.link === false ? '' : `<a class="more" href="demand.html?id=${encodeURIComponent(d.id)}">Open the card</a>`}
    </div>
  </article>`;
}

/* ---------- list pages ---------- */
async function renderList(el, status, emptyHtml) {
  el.innerHTML = '<p class="note">Loading…</p>';
  try {
    const { demands } = await api(boardPath(status));
    if (!demands.length) { el.innerHTML = emptyHtml; return; }
    el.innerHTML = demands.map((d) => demandCard(d)).join('');
  } catch (err) {
    el.innerHTML = `<p class="note">Could not load: ${esc(err.message)}</p>`;
  }
}

/* ---------- detail page ---------- */
async function initDemandPage() {
  const root = $('#detail');
  if (!root) return;
  const id = new URLSearchParams(location.search).get('id');
  if (!id) { root.innerHTML = '<p class="note">No card chosen. <a class="more" href="bills.html">See all bills</a></p>'; return; }

  let d;
  try { d = (await api('demands/' + encodeURIComponent(id))).demand; }
  catch (err) { root.innerHTML = `<p class="note">${esc(err.message)}</p>`; return; }

  function paint(next) {
  d = next;
  const owner = !!getOwner(d.id);
  const open = d.status === 'open';
  const hidden = d.status === 'hidden';
  const left = Math.max(0, d.amount - d.raised);
  const confirmed = (d.contributions || []).filter((c) => c.status === 'confirmed');
  const pending = (d.contributions || []).filter((c) => c.status === 'pending');
  const accepted = (d.dares || []).some((x) => x.status === 'accepted');

  const upiLink = d.payee.type === 'upi'
    ? `upi://pay?pa=${encodeURIComponent(d.payee.upiId)}&pn=${encodeURIComponent(d.name)}&am=${left}&cu=INR&tn=${encodeURIComponent('richShitt: ' + d.purpose)}`
    : '';

  root.innerHTML = `
    <div class="detail-grid">
      <div>
        <article class="card demand${open ? '' : ' closed'}">
          <div class="card-b">
            <div class="dhead">
              <div>
                <p class="card-who">${esc(d.name)}${d.city ? ' · ' + esc(d.city) : ''}</p>
                <p class="card-t big">${esc(d.purpose)}</p>
              </div>
              ${open ? '' : '<span class="stick mint tilt-s">Satisfied</span>'}
            </div>
            ${d.reason ? `<p class="dreason">${esc(d.reason)}</p>` : ''}
            <div class="damounts"><b>${inr(left)}</b><span>left of ${inr(d.amount)}</span></div>
            ${progress(d)}
            <p class="dmeta">${Math.min(100, Math.round((d.raised / d.amount) * 100))}% raised · ${confirmed.length} ${confirmed.length === 1 ? 'payer' : 'payers'} · ${timeAgo(d.createdAt)}</p>
            ${open ? `<p class="rule-note"><b>How a contribution counts:</b> attach a screenshot of the payment. It shows as pending and the bar does not move until ${esc(d.name)} confirms the money arrived. Only the poster can confirm, so nobody can fake a paid card.</p>` : `<p class="rule-note">Satisfied ${d.closedAt ? timeAgo(d.closedAt) : ''}. Closed as proof, no more paying and no more dares.</p>`}
          </div>
        </article>

        <h2 class="dsec">Contributors</h2>
        ${confirmed.length || pending.length ? `<ul class="contribs">${[...confirmed, ...pending].map((c) => `
          <li class="${c.status}">
            ${creditAvatar(c.credit)}
            <div class="cbody">
              <b>${inr(c.amount)}</b> <span class="cname">${creditLabel(c.credit)}</span>
              <span class="cstate">${c.status === 'confirmed' ? 'confirmed by the poster' : 'waiting on the poster'} · ${timeAgo(c.createdAt)}</span>
              ${c.proofUrl ? `<a class="proof" href="${esc(c.proofUrl)}" target="_blank" rel="noopener"><img src="${esc(c.proofUrl)}" alt="Payment screenshot"></a>` : ''}
              ${owner && c.status === 'pending' && open ? `<div class="rowbtns"><button class="btn sm" data-confirm="${esc(c.id)}">Confirm received</button><button class="btn sm ghost" data-reject="${esc(c.id)}">Not received</button></div>` : ''}
            </div>
          </li>`).join('')}</ul>` : '<p class="note">No one has chipped in yet. Be the first rich person.</p>'}

        <h2 class="dsec">Dares</h2>
        ${(d.dares || []).length ? `<ul class="dares">${d.dares.map((x) => `
          <li class="${esc(x.status)}">
            <span class="tagpill">${esc(x.status)}</span>
            <p>${esc(x.text)}</p>
            <span class="cstate">${timeAgo(x.createdAt)}</span>
            ${owner && x.status === 'pending' && open ? `<div class="rowbtns"><button class="btn sm" data-accept="${esc(x.id)}">Accept dare</button><button class="btn sm ghost" data-decline="${esc(x.id)}">Decline</button></div>` : ''}
          </li>`).join('')}</ul>` : '<p class="note">No dares yet. Ask for one below.</p>'}
      </div>

      <aside class="paypanel">
        ${open ? `
        <div class="card pad">
          <p class="eyebrow">Pay ${esc(d.name)}</p>
          ${d.payee.type === 'upi' ? `
            <p class="upid">${esc(d.payee.upiId)}</p>
            <button class="btn ghost sm" data-copy="${esc(d.payee.upiId)}">Copy UPI ID</button>
            <a class="btn sm mt8" href="${esc(upiLink)}">Open UPI app</a>
            <p class="note sm">Pay ${inr(left)} or any part of it. Money goes straight to them, never through us.</p>
          ` : `
            <img class="qr" src="${esc(d.payee.qrUrl)}" alt="Payment QR for ${esc(d.name)}">
            <p class="note sm">Scan with any UPI app. Pay ${inr(left)} or any part of it.</p>
          `}
        </div>

        <form class="card pad" id="contribForm">
          <p class="eyebrow">I paid, add it to the card</p>
          <div class="field"><label for="camount">How much did you send</label><input id="camount" type="number" min="1" max="${left}" value="${left}" required></div>
          <div class="field"><label>Credit me as</label>
            <div class="seg3">
              <button type="button" data-credit="anon" aria-pressed="true">Anonymous</button>
              <button type="button" data-credit="name" aria-pressed="false">My name</button>
              <button type="button" data-credit="photo" aria-pressed="false">Name + photo</button>
            </div>
          </div>
          <div class="field" id="cnameField" hidden><label for="ccredit">Name shown on the card</label><input id="ccredit" maxlength="40" placeholder="Your name"></div>
          <div class="field" id="cphotoField" hidden><label for="cphoto">Photo shown on the card</label><input id="cphoto" type="file" accept="image/png,image/jpeg,image/webp"></div>
          <div class="field"><label for="cproof">Screenshot of the payment (required)</label><input id="cproof" type="file" accept="image/png,image/jpeg,image/webp" required>
            <p class="note sm">PNG, JPG or WebP, up to 2 MB. This screenshot is public on the card.</p></div>
          <button class="btn" type="submit">Send for confirmation</button>
          <p class="note sm">Your name and photo and this screenshot are public on the card. Nothing else about you is.</p>
        </form>

        <form class="card pad" id="dareForm">
          <p class="eyebrow">Ask for a dare first</p>
          <div class="field"><label for="dtext">Your dare, in one line</label><input id="dtext" maxlength="280" placeholder="Dance in a kurta on a scooter and I'll pay"></div>
          <button class="btn ghost" type="submit">Send the dare</button>
          <p class="note sm">It goes on the card, public. They accept, then you pay. They decline, you are free.</p>
        </form>
        ` : hidden ? `
        <div class="card pad">
          <p class="eyebrow">Hidden</p>
          <p class="note">Visitors reported this card, so it is off the board and cannot take money. The person who posted it can put it back with their own link.</p>
          ${owner ? '<button class="btn" id="restoreCard">Put this card back</button>' : ''}
        </div>` : `
        <div class="card pad">
          <p class="eyebrow">Satisfied</p>
          <p class="note">This one is done. The card stays up as proof.</p>
          <a class="btn" href="satisfied.html">See satisfied gareebs</a>
        </div>`}
      </aside>
    </div>`;

  if (owner) root.insertAdjacentHTML('afterbegin', '<p class="ownerbar">You posted this card, so this browser can confirm contributions and answer dares. Keep this link to yourself. This page checks for new activity every 20 seconds. <button class="more" id="takeDown" style="margin-left:8px">Take this card down</button></p>');
  wireDetail(root, d, paint);

  if (!owner && (open || hidden)) {
    root.insertAdjacentHTML('beforeend', '<p class="note sm" style="margin-top:20px">Something wrong with this card? <button class="more" id="reportCard">Report it</button></p>');
    const rb = $('#reportCard', root);
    rb.addEventListener('click', async () => {
      rb.disabled = true;
      try {
        const out = await api('demands/' + encodeURIComponent(d.id) + '/report', { method: 'POST', body: JSON.stringify({}) });
        toast(out.status === 'hidden' ? 'Reported. Enough separate reports have hidden this card.' : 'Reported. Three separate reports hide a card.');
        paint(out.demand);
      } catch (err) { toast(err.message, true); rb.disabled = false; }
    });
  }

  const restoreBtn = $('#restoreCard', root);
  if (restoreBtn) restoreBtn.addEventListener('click', async () => {
    restoreBtn.disabled = true;
    try {
      const out = await api('demands/' + encodeURIComponent(d.id) + '/restore', { method: 'POST', body: JSON.stringify({ ownerToken: getOwner(d.id) }) });
      toast('Back on the board.');
      paint(out.demand);
    } catch (err) { toast(err.message, true); restoreBtn.disabled = false; }
  });

  const takeDown = $('#takeDown');
  if (takeDown) takeDown.addEventListener('click', async () => {
    if (!confirm('Take this card down? It disappears from the board for good.')) return;
    takeDown.disabled = true;
    try {
      await api('demands/' + encodeURIComponent(d.id), { method: 'DELETE', body: JSON.stringify({ ownerToken: getOwner(d.id) }) });
      toast('Card taken down.');
      setTimeout(() => { location.href = 'bills.html'; }, 800);
    } catch (err) { toast(err.message, true); takeDown.disabled = false; }
  });
  }

  const sigOf = (x) => [x.status, x.raised,
    (x.contributions || []).map((c) => c.id + ':' + c.status).join(','),
    (x.dares || []).map((y) => y.id + ':' + y.status).join(',')].join('|');
  const pendingCount = (x) => (x.contributions || []).filter((c) => c.status === 'pending').length;

  paint(d);

  /* The poster's own page checks for new activity. There is no push, email or SMS. */
  if (getOwner(id)) {
    let busy = false;
    const tick = async () => {
      if (busy || document.visibilityState !== 'visible') return;
      const ae = document.activeElement;
      if (ae && root.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;
      if ($$('input[type=file]', root).some((i) => i.files && i.files.length)) return;
      const dt = $('#dtext', root); if (dt && dt.value.trim()) return;
      const cn = $('#ccredit', root); if (cn && cn.value.trim()) return;
      busy = true;
      try {
        const nd = (await api('demands/' + encodeURIComponent(id))).demand;
        if (sigOf(nd) === sigOf(d)) return;
        const fresh = pendingCount(nd) - pendingCount(d);
        paint(nd);
        toast(fresh > 0 ? 'A new contribution is waiting for your yes.' : 'This card just changed.');
      } catch { /* stay quiet, the next tick tries again */ }
      finally { busy = false; }
    };
    setInterval(tick, 20000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') tick(); });
  }
}

function fileToDataUrl(file, maxBytes) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('Pick a file first.'));
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return reject(new Error('Use a PNG, JPG or WebP image.'));
    if (file.size > maxBytes) return reject(new Error('That image is too big. Keep it under ' + Math.round(maxBytes / 1048576 * 10) / 10 + ' MB.'));
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(new Error('Could not read that file.'));
    fr.readAsDataURL(file);
  });
}

function wireDetail(root, d, repaint) {
  let mode = 'anon';
  $$('[data-credit]', root).forEach((b) => b.addEventListener('click', () => {
    mode = b.dataset.credit;
    $$('[data-credit]', root).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    $('#cnameField').hidden = mode === 'anon';
    $('#cphotoField').hidden = mode !== 'photo';
  }));

  $$('[data-copy]', root).forEach((b) => b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); toast('UPI ID copied.'); }
    catch { toast('Copy failed. Select the ID and copy it.', true); }
  }));

  const cf = $('#contribForm');
  if (cf) cf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = cf.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const proof = await fileToDataUrl($('#cproof').files[0], 2 * 1024 * 1024);
      let photo = null;
      if (mode === 'photo') photo = await fileToDataUrl($('#cphoto').files[0], 1.5 * 1024 * 1024);
      const out = await api('demands/' + encodeURIComponent(d.id) + '/contribute', {
        method: 'POST',
        body: JSON.stringify({
          amount: Number($('#camount').value),
          mode,
          creditName: mode === 'anon' ? '' : $('#ccredit').value,
          proof, photo,
        }),
      });
      toast('Sent. It counts once the poster confirms it arrived.');
      repaint(out.demand);
    } catch (err) { toast(err.message, true); btn.disabled = false; }
  });

  const df = $('#dareForm');
  if (df) df.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = df.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const out = await api('demands/' + encodeURIComponent(d.id) + '/dare', {
        method: 'POST', body: JSON.stringify({ text: $('#dtext').value }),
      });
      toast('Dare posted on the card.');
      repaint(out.demand);
    } catch (err) { toast(err.message, true); btn.disabled = false; }
  });

  $$('[data-confirm],[data-reject]', root).forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      const out = await api(`demands/${encodeURIComponent(d.id)}/contrib/${b.dataset.confirm || b.dataset.reject}/respond`, {
        method: 'POST',
        body: JSON.stringify({ action: b.dataset.confirm ? 'confirm' : 'reject', ownerToken: getOwner(d.id) }),
      });
      toast('Updated.');
      repaint(out.demand);
    } catch (err) { toast(err.message, true); b.disabled = false; }
  }));

  $$('[data-accept],[data-decline]', root).forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      await api(`demands/${encodeURIComponent(d.id)}/dare/${b.dataset.accept || b.dataset.decline}/respond`, {
        method: 'POST',
        body: JSON.stringify({ action: b.dataset.accept ? 'accept' : 'decline', ownerToken: getOwner(d.id) }),
      });
      toast('Dare answered.');
      setTimeout(() => location.reload(), 700);
    } catch (err) { toast(err.message, true); b.disabled = false; }
  }));
}

/* ---------- post page ---------- */
function initPostPage() {
  const form = $('#postForm');
  if (!form) return;
  let payee = 'upi';
  $$('[data-payee]', form).forEach((b) => b.addEventListener('click', () => {
    payee = b.dataset.payee;
    $$('[data-payee]', form).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    $('#upiField').hidden = payee !== 'upi';
    $('#qrField').hidden = payee !== 'qr';
  }));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const body = {
        name: $('#pname').value,
        city: $('#pcity').value,
        amount: Number($('#pamount').value),
        purpose: $('#ppurpose').value,
        reason: $('#preason').value,
        payeeType: payee,
        upiId: payee === 'upi' ? $('#pupi').value : '',
      };
      if (payee === 'qr') body.qrImage = await fileToDataUrl($('#pqr').files[0], 2 * 1024 * 1024);
      const out = await api('demands', { method: 'POST', body: JSON.stringify(body) });
      setOwner(out.demand.id, out.ownerToken);
      $('#formFields').hidden = true;
      $('#posted').hidden = false;
      $('#postedLink').href = 'demand.html?id=' + encodeURIComponent(out.demand.id);
      if ($('#postedGo')) $('#postedGo').href = 'demand.html?id=' + encodeURIComponent(out.demand.id);
      $('#postedLink').textContent = location.origin + '/demand.html?id=' + out.demand.id;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      toast(err.message, true);
      btn.disabled = false;
    }
  });
}

/* ---------- boot ---------- */
document.addEventListener('DOMContentLoaded', () => {
  const burger = $('#burger');
  const nav = $('#nav');
  if (burger && nav) burger.addEventListener('click', () => {
    const open = nav.classList.toggle('open');
    burger.setAttribute('aria-expanded', String(open));
  });

  const here = location.pathname.split('/').pop() || 'index.html';
  $$('.nav a').forEach((a) => { if (a.getAttribute('href') === here) a.setAttribute('aria-current', 'page'); });

  const home = $('#homeDemands');
  if (home) renderList(home, 'open', `<div class="empty"><h3>No bills yet.</h3><p class="note">The board is empty because nothing is invented here. Post the first bill and let a bored rich person find it.</p><a class="btn" href="post.html">Post a bill</a></div>`);

  const all = $('#allDemands');
  if (all) renderList(all, 'open', `<div class="empty"><h3>Nothing open right now.</h3><p class="note">Every bill posted so far has been satisfied, or nobody has posted yet. Either way the board is honest.</p><a class="btn" href="post.html">Post a bill</a></div>`);

  const sat = $('#satisfiedList');
  if (sat) renderList(sat, 'satisfied', `<div class="empty"><h3>No satisfied gareebs yet.</h3><p class="note">This list fills up when a poster confirms that money actually arrived. No confirmation, no entry.</p><a class="btn" href="bills.html">See what is open</a></div>`);

  const prev = $('#satisfiedPreview');
  if (prev) renderList(prev, 'satisfied', `<p class="note">Nothing satisfied yet. The first confirmed bill lands here.</p>`);

  const stats = $('#stats');
  if (stats) api(boardPath()).then(({ demands }) => {
    const raised = demands.reduce((n, d) => n + d.raised, 0);
    const payers = demands.reduce((n, d) => n + d.contributions.filter((c) => c.status === 'confirmed').length, 0);
    $('#statRaised').textContent = inr(raised);
    $('#statOpen').textContent = demands.filter((d) => d.status === 'open').length;
    $('#statPayers').textContent = payers;
    $('#statNote').hidden = false;
  }).catch(() => {});

  initDemandPage();
  initPostPage();
});
