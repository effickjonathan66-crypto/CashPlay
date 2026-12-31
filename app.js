(() => {
  const cfg = window.CASHPLAY_CONFIG || {};
  const configured = cfg.SUPABASE_URL && !cfg.SUPABASE_URL.includes('YOUR_PROJECT') && cfg.SUPABASE_ANON_KEY && !cfg.SUPABASE_ANON_KEY.includes('YOUR_');
  const sb = configured && window.supabase ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY) : null;
  const $ = (s) => document.querySelector(s);
  const money = (n) => `GH₵${Number(n || 0).toFixed(2)}`;
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const page = document.body.dataset.page || 'home';
  function notice(message, type='info') { const el = $('#notice'); if (el) { el.textContent = message; el.className = `notice ${type}`; el.hidden = false; } }
  async function session() { if (!sb) return null; const { data } = await sb.auth.getSession(); return data.session; }
  async function api(url, options={}) {
    const s = await session();
    const res = await fetch(url, { ...options, headers: { 'Content-Type':'application/json', ...(s ? { Authorization:`Bearer ${s.access_token}` } : {}), ...(options.headers || {}) } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Something went wrong.');
    return data;
  }
  async function requireSetup() { if (!sb) { notice('Setup required: add your Supabase URL and anon key in public/config.js.', 'warning'); return false; } return true; }
  async function requireLogin() { if (!await requireSetup()) return false; const s = await session(); if (!s) { location.href='login.html'; return false; } return true; }
  async function logout() { if (sb) await sb.auth.signOut(); location.href='index.html'; }
  document.querySelectorAll('[data-logout]').forEach(b => b.addEventListener('click', logout));

  async function authPage() {
    if (!await requireSetup()) return;
    const form = $('#auth-form'); if (!form) return;
    form.addEventListener('submit', async e => {
      e.preventDefault(); const fd = new FormData(form), email = String(fd.get('email')||'').trim(), password = String(fd.get('password')||'');
      try {
        if (page === 'register') {
          const display_name = String(fd.get('display_name')||'').trim();
          const { data, error } = await sb.auth.signUp({ email, password, options:{ data:{ display_name } } });
          if (error) throw error;
          if (data.session) location.href='dashboard.html'; else notice('Account created. Check your email to confirm your address, then sign in.', 'success');
        } else {
          const { error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw error; location.href='dashboard.html';
        }
      } catch(err) { notice(err.message, 'error'); }
    });
  }
  async function loadDashboard() {
    if (!await requireLogin()) return;
    try {
      const d = await api('/api/summary');
      $('#points-value').textContent = Number(d.points).toLocaleString();
      $('#cash-value').textContent = money(d.wallet.available_balance);
      $('#pending-value').textContent = money(d.wallet.pending_balance);
      $('#activity-list').innerHTML = d.activities.length ? d.activities.map(a=>`<li><span>${esc(a.activity_type.replaceAll('_',' '))}</span><b>+${a.points_earned} pts</b></li>`).join('') : '<li>No activity yet. Claim your daily bonus to begin.</li>';
    } catch(e) { notice(e.message,'error'); }
  }
  async function checkin() { try { const d=await api('/api/check-in',{method:'POST',body:'{}'}); notice(`Daily bonus claimed: ${d.result.points_earned} points!`,'success'); await loadDashboard(); } catch(e){notice(e.message,'error');} }
  async function loadOffers() {
    if (!await requireLogin()) return;
    try { const {offers}=await api('/api/offers'); $('#offers-list').innerHTML=offers.length?offers.map(o=>`<article class="card offer"><div><span class="tag">${esc(o.offer_type==='cash'?'Real reward':'Points')}</span><h3>${esc(o.title)}</h3><p>${esc(o.description)}</p><small>${esc(o.terms||'Check the offer instructions before submitting.')}</small></div><div class="offer-bottom"><strong>${o.offer_type==='cash'?money(o.real_reward_amount):`${o.points_reward} points`}</strong><button class="button small" data-submit-offer="${o.id}">Submit completion</button></div></article>`).join(''):'<div class="card">No active offers yet. Please check back later.</div>'; document.querySelectorAll('[data-submit-offer]').forEach(b=>b.onclick=async()=>{const proof=prompt('Enter the completion details or proof requested by the offer:');if(!proof)return;try{await api(`/api/offers/${b.dataset.submitOffer}/submit`,{method:'POST',body:JSON.stringify({proof})});notice('Submitted for admin review.','success');}catch(e){notice(e.message,'error');}}); }
    catch(e){notice(e.message,'error');}
  }
  async function loadLeaderboard(){if(!await requireLogin())return;try{const {leaderboard}=await api('/api/leaderboard');$('#leaderboard-list').innerHTML=leaderboard.map((u,i)=>`<li><span><b>#${i+1}</b> ${esc(u.display_name)}</span><strong>${Number(u.points).toLocaleString()} pts</strong></li>`).join('')||'<li>No players yet.</li>';}catch(e){notice(e.message,'error');}}
  async function loadTransactions(){if(!await requireLogin())return;try{const summary=await api('/api/summary');const balance=$('#wallet-balance');if(balance)balance.textContent=money(summary.wallet.available_balance);const {transactions}=await api('/api/transactions');$('#transactions-list').innerHTML=transactions.length?transactions.map(t=>`<li><span><b>${esc(t.kind)}</b><small>${new Date(t.created_at).toLocaleString()} · ${esc(t.note)}</small></span><span>${money(t.amount)}<small>${esc(t.status)}</small></span></li>`).join(''):'<li>No wallet transactions yet.</li>';}catch(e){notice(e.message,'error');}}
  async function withdrawalPage(){if(!await requireLogin())return;$('#withdraw-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget);try{const d=await api('/api/withdrawals',{method:'POST',body:JSON.stringify({amount:Number(fd.get('amount')),network:fd.get('network'),momo_number:fd.get('momo_number'),account_name:fd.get('account_name')})});notice(d.message,'success');e.currentTarget.reset();}catch(err){notice(err.message,'error');}});}
  async function adminPage(){if(!await requireLogin())return;try{const d=await api('/api/admin/overview');$('#admin-users').innerHTML=d.users.map(u=>`<li>${esc(u.display_name)} <small>${u.points} pts</small></li>`).join('')||'<li>No users</li>';
    $('#admin-offers').innerHTML=d.offers.map(o=>`<li><span>${esc(o.title)} <small>${o.active?'Active':'Paused'}</small></span><button class="button small secondary" data-toggle-offer="${o.id}" data-active="${o.active}">${o.active?'Pause':'Activate'}</button></li>`).join('')||'<li>No offers created</li>';
    $('#admin-submissions').innerHTML=d.submissions.map(s=>`<li><span>Submission ${s.id.slice(0,8)}<small>User ${s.user_id.slice(0,8)} · offer ${s.offer_id.slice(0,8)}<br>${esc(s.proof)}</small></span><span><button class="button small" data-review-sub="${s.id}" data-approve="true">Approve</button> <button class="button small danger" data-review-sub="${s.id}" data-approve="false">Reject</button></span></li>`).join('')||'<li>No pending submissions</li>';
    $('#admin-withdrawals').innerHTML=d.withdrawals.map(w=>`<li><span>${money(w.amount)} · ${esc(w.network)} · ${esc(w.status)}<small>${esc(w.account_name)} · ${esc(w.momo_number)} · ${w.id.slice(0,8)}</small></span><span>${w.status==='pending'?`<button class="button small" data-review-w="${w.id}" data-decision="approved">Approve</button> <button class="button small danger" data-review-w="${w.id}" data-decision="rejected">Reject</button>`:`<button class="button small" data-review-w="${w.id}" data-decision="paid">Mark paid</button>`}</span></li>`).join('')||'<li>No pending withdrawals</li>';
    document.querySelectorAll('[data-toggle-offer]').forEach(b=>b.onclick=async()=>{try{await api(`/api/admin/offers/${b.dataset.toggleOffer}`,{method:'PATCH',body:JSON.stringify({active:b.dataset.active!=='true'})});adminPage();}catch(e){notice(e.message,'error');}});
    document.querySelectorAll('[data-review-sub]').forEach(b=>b.onclick=async()=>{try{await api(`/api/admin/submissions/${b.dataset.reviewSub}/review`,{method:'POST',body:JSON.stringify({approve:b.dataset.approve==='true'})});notice('Submission reviewed.','success');adminPage();}catch(e){notice(e.message,'error');}});
    document.querySelectorAll('[data-review-w]').forEach(b=>b.onclick=async()=>{try{const note=b.dataset.decision==='approved'?'Approved; arrange manual Mobile Money payment.':'Rejected; funds returned to wallet.';await api(`/api/admin/withdrawals/${b.dataset.reviewW}/review`,{method:'POST',body:JSON.stringify({decision:b.dataset.decision,note})});notice('Withdrawal updated.','success');adminPage();}catch(e){notice(e.message,'error');}});
  }catch(e){notice(e.message,'error');}}
  async function adminForm(){if(!await requireLogin())return;$('#offer-form')?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget);try{await api('/api/admin/offers',{method:'POST',body:JSON.stringify(Object.fromEntries(fd))});notice('Offer created.','success');e.currentTarget.reset();adminPage();}catch(err){notice(err.message,'error');}});}
  async function accountPage(){if(!await requireLogin())return;try{const d=await api('/api/me');$('#account-email').textContent=d.user.email;$('#account-name').textContent=d.profile.display_name;$('#delete-account')?.addEventListener('click',async()=>{if(!confirm('Permanently delete your CashPlay account? This cannot be undone.'))return;try{await api('/api/account',{method:'DELETE'});await sb.auth.signOut();location.href='index.html';}catch(e){notice(e.message,'error');}});}catch(e){notice(e.message,'error');}}
  if(page==='login'||page==='register')authPage();
  if(page==='dashboard')loadDashboard();
  if(page==='offers')loadOffers();
  if(page==='leaderboard')loadLeaderboard();
  if(page==='transactions')loadTransactions();
  if(page==='withdraw')withdrawalPage();
  if(page==='admin'){adminForm();adminPage();}
  if(page==='account')accountPage();
  $('#daily-checkin')?.addEventListener('click',checkin);
  if('serviceWorker' in navigator) window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}));
})();
