// ===== Supabase (your project, your "bright-task" edge function, your "plans" table) =====
const SUPABASE_URL = 'https://dqcuhmuizrubbwwknuqj.supabase.co';
const SUPABASE_KEY = 'sb_publishable_jZdUZunU2wgPmfHParVx_w_M_i--ETX';
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));
let mode = 'login', user = null;

// ===== State: saved in the browser, separately for each logged-in student =====
const state = { courses: [], hours: 10, quizScores: {}, custom: {} };
const key = () => 'planner:' + (user ? user.id : 'anon');
function loadState() {
  let s = {}; try { s = JSON.parse(localStorage.getItem(key())) || {}; } catch {}
  Object.assign(state, { courses: [], hours: 10, quizScores: {}, custom: {} }, s);
}
const save = () => localStorage.setItem(key(), JSON.stringify(state));

// ===== Auth =====
function setMode(m) {
  mode = m;
  $('tabLogin').setAttribute('aria-selected', m === 'login');
  $('tabRegister').setAttribute('aria-selected', m === 'register');
  $('nameField').hidden = m === 'login';
  $('authBtn').textContent = m === 'login' ? 'Log in' : 'Create account';
  $('authMsg').textContent = '';
}
function showApp(u) {
  user = u; loadState();
  $('auth').hidden = true; $('nav').hidden = false; $('who').hidden = false;
  $('whoName').textContent = (u.user_metadata && u.user_metadata.name) || u.email;
  openTab('courses'); loadHistory();
}
function showAuth() {
  user = null;
  $('auth').hidden = false; $('nav').hidden = true; $('who').hidden = true;
  document.querySelectorAll('.tab').forEach(t => t.hidden = true);
}
$('tabLogin').onclick = () => setMode('login');
$('tabRegister').onclick = () => setMode('register');
$('logout').onclick = async () => { await sb.auth.signOut(); showAuth(); };
$('authBtn').onclick = async () => {
  const msg = $('authMsg'); msg.className = 'msg'; msg.textContent = '';
  const email = $('email').value.trim(), password = $('password').value;
  if (!email || password.length < 8) { msg.textContent = 'Enter your email and a password of at least 8 characters.'; return; }
  if (mode === 'register') {
    const { data, error } = await sb.auth.signUp({ email, password, options: { data: { name: $('name').value.trim() } } });
    if (error) { msg.textContent = error.message; return; }
    if (data.session) showApp(data.user);
    else { msg.className = 'msg ok'; msg.textContent = 'Check your email to confirm your account, then log in.'; }
  } else {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) { msg.textContent = 'Email or password is incorrect.'; return; }
    showApp(data.user);
  }
};

// ===== Tabs =====
function openTab(id) {
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('active', b.dataset.tab === id));
  document.querySelectorAll('.tab').forEach(t => t.hidden = t.id !== id);
  render();
}
document.querySelectorAll('nav button').forEach(b => b.onclick = () => openTab(b.dataset.tab));

// ===== Starter question bank =====
const BANK = [
  { q: "Which method means testing yourself instead of re-reading?", a: "Active recall", w: ["Highlighting", "Passive review"] },
  { q: "Spreading study sessions over days is called…", a: "Spaced repetition", w: ["Cramming", "Multitasking"] },
  { q: "The Pomodoro technique uses…", a: "25-minute focus blocks with short breaks", w: ["Four-hour sessions", "Studying only at night"] },
  { q: "Best time to review new material for retention?", a: "Within 24 hours", w: ["One week later", "Night before the exam only"] },
  { q: "Explaining a topic in simple words is the…", a: "Feynman technique", w: ["Cornell method", "SQ3R"] }
];
const METHODS = {
  High: ["Daily active-recall sessions (flashcards, past papers)", "Book a tutor, office hours or study group this week", "Redo the problems you got wrong, then re-quiz"],
  Medium: ["Spaced repetition: 3 short sessions this week", "Summarize each topic in your own words (Feynman)", "Take a quiz every 2–3 days"],
  Low: ["Keep a light weekly review", "One practice quiz per week", "Try teaching a classmate to lock it in"]
};

// ===== Courses & risk =====
$('add-course').onclick = () => {
  const name = $('c-name').value.trim();
  if (!name) return alert('Enter a course name');
  state.courses.push({ name, grade: +$('c-grade').value || 0, target: +$('c-target').value || 85,
    load: +$('c-load').value, exam: $('c-exam').value, due: $('c-due').value });
  ['c-name', 'c-grade', 'c-target', 'c-exam', 'c-due'].forEach(i => $(i).value = '');
  save(); render();
};
$('hours').onchange = e => { state.hours = +e.target.value || 1; save(); };
window.removeCourse = i => { state.courses.splice(i, 1); save(); render(); };

const daysUntil = d => d ? Math.ceil((new Date(d) - new Date()) / 864e5) : null;
const avgQuiz = n => { const s = state.quizScores[n]; return s && s.length ? s.reduce((a, b) => a + b, 0) / s.length : null; };
function risk(c) {
  let s = Math.max(0, 80 - c.grade) * 0.6 + Math.max(0, c.target - c.grade) * 0.3 + c.load * 5;
  const e = daysUntil(c.exam), d = daysUntil(c.due);
  if (e !== null && e >= 0) s += Math.max(0, 30 - e);
  if (d !== null && d >= 0) s += Math.max(0, 14 - d);
  const q = avgQuiz(c.name);
  if (q !== null) s += Math.max(0, 70 - q) * 0.5;
  return { score: Math.round(s), level: s >= 45 ? 'High' : s >= 25 ? 'Medium' : 'Low' };
}
function buildPlan() {
  const list = state.courses.map(c => ({ c, r: risk(c) }));
  const total = list.reduce((a, x) => a + x.r.score + 5, 0);
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  return list.map((x, i) => {
    const hrs = Math.max(1, Math.round(state.hours * (x.r.score + 5) / total));
    const sessions = Math.min(5, Math.max(1, Math.round(hrs / 1.5)));
    return { ...x, hrs, when: Array.from({ length: sessions }, (_, k) => days[(i + k * 2) % 7]) };
  }).sort((a, b) => b.r.score - a.r.score);
}

// ===== Quizzes =====
let quiz = null;
const shuffle = a => a.map(v => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
$('start-quiz').onclick = () => {
  const name = $('q-course').value;
  if (!name) return alert('Add a course first');
  quiz = { name, qs: shuffle([...(state.custom[name] || []), ...BANK]).slice(0, 5), i: 0, right: 0 };
  showQ();
};
function showQ() {
  const area = $('quiz-area');
  if (quiz.i >= quiz.qs.length) {
    const pct = Math.round(quiz.right / quiz.qs.length * 100);
    (state.quizScores[quiz.name] ||= []).push(pct); save();
    area.innerHTML = `<div class="card"><h3>Score: ${pct}%</h3><p>Saved. Risk levels now use this result.</p></div>`;
    return;
  }
  const q = quiz.qs[quiz.i];
  area.innerHTML = `<div class="card"><b>Q${quiz.i + 1}/${quiz.qs.length}: </b>${esc(q.q)}</div>`;
  shuffle([q.a, ...q.w]).forEach(opt => {
    const b = document.createElement('button');
    b.className = 'opt'; b.textContent = opt;
    b.onclick = () => {
      const ok = opt === q.a; if (ok) quiz.right++;
      b.classList.add(ok ? 'right' : 'wrong');
      area.querySelectorAll('.opt').forEach(x => { x.disabled = true; if (x.textContent === q.a) x.classList.add('right'); });
      setTimeout(() => { quiz.i++; showQ(); }, 900);
    };
    area.appendChild(b);
  });
}
$('add-q').onclick = () => {
  const name = $('q-course').value, q = $('n-q').value.trim(), a = $('n-a').value.trim();
  if (!name || !q || !a) return alert('Pick a course and fill in the question and answer');
  (state.custom[name] ||= []).push({ q, a, w: [$('n-w1').value || 'None of these', $('n-w2').value || 'All of these'] });
  ['n-q', 'n-a', 'n-w1', 'n-w2'].forEach(i => $(i).value = ''); save(); alert('Question saved');
};

// ===== Render =====
function render() {
  if (!user) return;
  $('hours').value = state.hours;
  $('course-list').innerHTML = state.courses.map((c, i) => {
    const r = risk(c), q = avgQuiz(c.name);
    return `<div class="card"><b>${esc(c.name)}</b> — score ${c.grade}% (goal ${c.target}%)
      · <span class="risk-${r.level}">${r.level} risk</span>${q !== null ? ` · quiz avg ${Math.round(q)}%` : ''}
      ${c.exam ? `<br>Exam: ${esc(c.exam)}` : ''} ${c.due ? `· Due: ${esc(c.due)}` : ''}
      <br><button class="secondary" onclick="removeCourse(${i})">Remove</button></div>`;
  }).join('') || '<p>No courses yet.</p>';
  const cur = $('q-course').value;
  $('q-course').innerHTML = state.courses.map(c => `<option>${esc(c.name)}</option>`).join('');
  if (cur) $('q-course').value = cur;
  $('study-out').innerHTML = state.courses.map(c => {
    const r = risk(c);
    return `<div class="card"><b>${esc(c.name)}</b> <span class="risk-${r.level}">(${r.level})</span><ul>${METHODS[r.level].map(m => `<li>${m}</li>`).join('')}</ul></div>`;
  }).join('') || '<p>Add courses first.</p>';
}
$('make-plan').onclick = () => {
  $('plan-out').innerHTML = buildPlan().map(x => `<div class="card"><b>${esc(x.c.name)}</b>
    <span class="risk-${x.r.level}">${x.r.level} risk</span><br>${x.hrs} hrs this week · ${x.when.join(', ')}</div>`).join('') || '<p>Add courses first.</p>';
};

// ===== AI plan: your working "bright-task" function + "plans" table =====
function renderPlan(el, text) {
  el.textContent = '';
  text.split('\n').forEach(line => {
    const t = line.trim();
    if (t && t.length < 60 && /:$|^[A-Z][^.!?]*$/.test(t)) {
      const s = document.createElement('span'); s.className = 'h'; s.textContent = line; el.append(s, '\n');
    } else el.append(line + '\n');
  });
}
async function loadHistory() {
  const { data } = await sb.from('plans').select('*').order('created_at', { ascending: false }).limit(10);
  const rows = data || [];
  $('historyBox').hidden = !rows.length;
  $('history').textContent = '';
  rows.forEach(h => {
    const d = document.createElement('div'); d.className = 'past';
    const small = document.createElement('small');
    small.textContent = new Date(h.created_at).toLocaleDateString() + ' - ' + h.hours_per_week + ' hrs/week - ' + h.courses.map(c => c.name).join(', ');
    const p = document.createElement('div'); p.className = 'plan'; renderPlan(p, h.plan);
    d.append(small, p); $('history').appendChild(d);
  });
}
$('ai-plan').onclick = async () => {
  const out = $('ai-out'), btn = $('ai-plan');
  if (!state.courses.length) { out.textContent = 'Add at least one course first.'; return; }
  btn.disabled = true; out.textContent = 'Building your plan...';
  const courses = state.courses.map(c => ({ name: c.name, grade: c.grade, target: c.target }));
  const extra = state.courses.map(c => `${c.name}: quiz avg ${avgQuiz(c.name) ?? 'n/a'}, exam ${c.exam || 'n/a'}, due ${c.due || 'n/a'}, ${risk(c).level} risk`).join('; ');
  const notes = ($('notes').value + ' ' + extra).trim();
  const { data, error } = await sb.functions.invoke('bright-task', { body: { courses, hoursPerWeek: state.hours, notes } });
  if (error || !data || !data.plan) {
    out.textContent = (data && data.error) || 'The planner could not be reached. Try again in a minute.';
  } else {
    renderPlan(out, data.plan);
    await sb.from('plans').insert({ hours_per_week: state.hours, courses, plan: data.plan });
    loadHistory();
  }
  btn.disabled = false;
};

sb.auth.getSession().then(({ data }) => { if (data.session) showApp(data.session.user); });
