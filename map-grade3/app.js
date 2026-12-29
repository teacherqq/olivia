const LEVELS = [
  {
    id: 'basic',
    title: 'Basic · 基础级别',
    en: 'Basic',
    icon: '🌱',
    desc: '打牢三年级核心知识点，轻松建立自信',
    badge: '入门推荐 · Level 1',
  },
  {
    id: 'proficient',
    title: 'Proficient · 熟练级别',
    en: 'Proficient',
    icon: '⭐',
    desc: '巩固理解与运用，稳步提升 MAP 成绩',
    badge: '进阶巩固 · Level 2',
  },
  {
    id: 'advanced',
    title: 'Advanced · 进阶级别',
    en: 'Advanced',
    icon: '🚀',
    desc: '挑战高难度综合题，冲刺高分 RIT',
    badge: '高分冲刺 · Level 3',
  },
];

const SUBJECTS = [
  { id: 'math', label: 'Math · 数学', short: '数学', emoji: '📐', file: 'data/math.json' },
  { id: 'language', label: 'Language · 语言运用', short: '语言运用', emoji: '✏️', file: 'data/language.json' },
  { id: 'reading', label: 'Reading · 阅读', short: '阅读', emoji: '📖', file: 'data/reading.json' },
];

const STORAGE_KEY = 'map_g3_progress_v1';
const PAUSED_TEST_KEY = 'map_g3_paused_adaptive_v1';

const MAP_STANDARD_LENGTH = {
  math: 43,
  language: 50,
  reading: 40,
};

const RIT_BASE_RANGE = {
  math: [182, 214],
  language: [182, 212],
  reading: [176, 208],
};

const LEVEL_THETA = {
  basic: 0.3,
  proficient: 1.0,
  advanced: 1.7,
};

const ERROR_REASONS = [
  '粗心审题',
  '概念不清',
  '词汇不懂',
  '计算失误',
  '语法/标点混淆',
  '推理/主旨偏差',
  '猜题/没看懂',
];

function classifyErrorReason(subject, q) {
  const txt = `${q._source || ''} ${q.topic || ''} ${q.question || ''} ${q.explanation || ''}`.toLowerCase();
  if (subject === 'math') {
    if (/computation|add|subtract|multiply|divide|sum|difference|product|quotient|solve|equation|round/.test(txt)) {
      return '计算失误';
    }
    if (/graph|chart|grid|table|shown|below|picture|diagram|word problem|how many/.test(txt)) {
      return '粗心审题';
    }
    return '概念不清';
  }
  if (subject === 'language') {
    if (/spell|capital|comma|period|question mark|punctuation|apostrophe|quotation|mechanics/.test(txt)) {
      return '语法/标点混淆';
    }
    if (/tense|pronoun|comparison|complete sentence|adverb|adjective|noun|verb|grammar/.test(txt)) {
      return '语法/标点混淆';
    }
    return '概念不清';
  }
  if (subject === 'reading') {
    if (/opposite|synonym|antonym|rhymes|prefix|suffix|means|vocabulary|foundational/.test(txt)) {
      return '词汇不懂';
    }
    if (/main idea|title|author|purpose|feel|theme|infer|probably|conclusion|best describes/.test(txt)) {
      return '推理/主旨偏差';
    }
    return '粗心审题';
  }
  return '概念不清';
}

function recordWrongAnswer(level, subject, q, chosenLetter) {
  if (!state.progress.wrongBook) state.progress.wrongBook = {};
  const existing = state.progress.wrongBook[q.id];
  const autoReason = classifyErrorReason(subject, q);
  state.progress.wrongBook[q.id] = {
    level: q.level || level,
    subject,
    q,
    chosen: chosenLetter || existing?.chosen || '',
    wrongCount: (existing?.wrongCount || 0) + 1,
    lastWrongAt: Date.now(),
    reason: existing?.reason || autoReason,
    note: existing?.note || '',
  };
}

function markMastered(qid) {
  if (state.progress.wrongBook?.[qid]) {
    delete state.progress.wrongBook[qid];
    state.progress.masteredCount = (state.progress.masteredCount || 0) + 1;
    saveProgress();
  }
}

const state = {
  catalog: null,
  subjectCache: {},
  currentLevel: 'basic',
  currentSubject: 'math',
  activeTopicFilter: 'all',
  wrongFilterSubj: 'all',
  wrongFilterReason: 'all',
  mode: 'practice', // 'practice' | 'exam'
  adaptiveLength: 'full', // 'full' | 'short'
  soundOn: true,
  fontSize: 'md',
  // Quiz session
  session: null,
  questionShownAt: 0,
  rapidConfirmedIdx: -1,
  timerId: null,
  elapsedSec: 0,
  progress: loadProgress(),
};

function savePausedAdaptive() {
  const s = state.session;
  if (!s || !s.isAdaptive) return;
  try {
    const payload = {
      id: s.id,
      title: s.title,
      level: s.level,
      subject: s.subject,
      index: s.index,
      answers: s.answers,
      questions: s.questions,
      totalTarget: s.totalTarget,
      theta: s.theta,
      thetaHistory: s.thetaHistory,
      levelHistory: s.levelHistory,
      usedIds: Array.from(s.usedIds || []),
      recentTopics: s.recentTopics || [],
      rapidGuessCount: s.rapidGuessCount || 0,
      elapsedSec: state.elapsedSec,
      savedAt: Date.now(),
    };
    localStorage.setItem(PAUSED_TEST_KEY, JSON.stringify(payload));
  } catch (e) {}
  updateResumeBanner();
}

function loadPausedAdaptive() {
  try {
    const raw = localStorage.getItem(PAUSED_TEST_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function clearPausedAdaptive() {
  try {
    localStorage.removeItem(PAUSED_TEST_KEY);
  } catch (e) {}
  updateResumeBanner();
}

function updateResumeBanner() {
  const banner = document.getElementById('resume-banner');
  if (!banner) return;
  const saved = loadPausedAdaptive();
  if (!saved) {
    banner.hidden = true;
    return;
  }
  const subj = SUBJECTS.find(x => x.id === saved.subject);
  const doneCount = Object.keys(saved.answers || {}).length;
  document.getElementById('resume-banner-sub').textContent =
    `${subj ? subj.label : saved.subject} · 已答 ${doneCount} / ${saved.totalTarget} 题 · 用时 ${formatTime(saved.elapsedSec || 0)}`;
  banner.hidden = false;
}

async function resumePausedAdaptive() {
  const saved = loadPausedAdaptive();
  if (!saved) return;
  const data = await loadSubject(saved.subject);
  const pools = { basic: [], proficient: [], advanced: [] };
  (data.quizzes || []).forEach(qz => {
    const lv = qz.level;
    if (!pools[lv]) return;
    qz.questions.forEach(q => {
      pools[lv].push({ ...q, level: lv, topic: qz.topic, _source: `${qz.topic}` });
    });
  });

  stopTimer();
  state.currentSubject = saved.subject;
  state.elapsedSec = saved.elapsedSec || 0;
  state.rapidConfirmedIdx = -1;
  state.session = {
    id: saved.id,
    title: saved.title,
    level: 'mixed',
    subject: saved.subject,
    index: saved.index || 0,
    answers: saved.answers || {},
    questions: saved.questions || [],
    totalTarget: saved.totalTarget,
    isAdaptive: true,
    theta: saved.theta ?? 1.0,
    thetaHistory: saved.thetaHistory || [1.0],
    levelHistory: saved.levelHistory || [],
    usedIds: new Set(saved.usedIds || []),
    recentTopics: saved.recentTopics || [],
    rapidGuessCount: saved.rapidGuessCount || 0,
    pools,
    isQuizRecord: false,
    finished: false,
  };
  document.getElementById('quiz-timer').textContent = formatTime(state.elapsedSec);
  state.timerId = setInterval(() => {
    state.elapsedSec += 1;
    document.getElementById('quiz-timer').textContent = formatTime(state.elapsedSec);
  }, 1000);
  const subj = SUBJECTS.find(x => x.id === saved.subject);
  document.getElementById('quiz-pill').textContent = `🎯 MAP 自适应模考 · ${subj ? subj.short : ''}`;
  document.getElementById('btn-pause').hidden = false;
  renderCurrentQuestion();
  showView('quiz');
}

function loadProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  return {
    doneQuestions: 0,
    stars: 0,
    quizBest: {}, // quizId -> { score, total, stars }
    wrongBook: {}, // questionId -> { level, subject, q }
  };
}

function saveProgress() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.progress));
  } catch (e) {}
  updateHeaderStats();
}

// Gentle Web Audio feedback
let audioCtx = null;
function playTone(type) {
  if (!state.soundOn) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    if (type === 'ok') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.08);
      osc.frequency.setValueAtTime(783.99, now + 0.16);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      osc.start(now);
      osc.stop(now + 0.4);
    } else if (type === 'bad') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.setValueAtTime(190, now + 0.12);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.start(now);
      osc.stop(now + 0.32);
    }
  } catch (e) {}
}

function showView(name) {
  stopSpeech();
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById(`view-${name}`).classList.add('active');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function setLoading(flag) {
  document.getElementById('loading-overlay').hidden = !flag;
}

function formatTime(sec) {
  const m = Math.floor(sec / 60).toString().padStart(2, '0');
  const s = (sec % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function updateHeaderStats() {
  document.getElementById('stat-done-q').textContent = state.progress.doneQuestions || 0;
  document.getElementById('stat-stars').textContent = state.progress.stars || 0;
  const wrongCount = Object.keys(state.progress.wrongBook || {}).length;
  document.getElementById('wrong-count').textContent = wrongCount;
}

async function fetchCatalog() {
  try {
    const res = await fetch('data/catalog.json');
    if (!res.ok) throw new Error('catalog load failed');
    state.catalog = await res.json();
    document.getElementById('stat-total-q').textContent = state.catalog.totalQuestions || 0;
  } catch (e) {
    console.error(e);
    document.getElementById('stat-total-q').textContent = '0';
  }
  renderHomeLevels();
  updateHeaderStats();
  updateResumeBanner();
}

async function loadSubject(subjectId) {
  if (state.subjectCache[subjectId]) return state.subjectCache[subjectId];
  const meta = SUBJECTS.find(s => s.id === subjectId);
  setLoading(true);
  try {
    const res = await fetch(meta.file);
    const data = await res.json();
    state.subjectCache[subjectId] = data;
    return data;
  } finally {
    setLoading(false);
  }
}

function renderHomeLevels() {
  const container = document.getElementById('levels-container');
  container.innerHTML = '';
  LEVELS.forEach(lvl => {
    const card = document.createElement('section');
    card.className = `level-card ${lvl.id}`;
    const buttonsHtml = SUBJECTS.map(subj => {
      const counts = state.catalog?.counts?.[lvl.id]?.[subj.id] || { quizzes: 0, questions: 0 };
      return `
        <button type="button" class="subj-btn ${subj.id}" data-level="${lvl.id}" data-subject="${subj.id}">
          <div class="subj-btn-top">
            <span class="subj-emoji">${subj.emoji}</span>
            <span class="subj-arrow">→</span>
          </div>
          <div>
            <strong>${subj.label}</strong>
            <span class="subj-meta">${counts.quizzes} 套练习 · ${counts.questions} 题</span>
          </div>
        </button>
      `;
    }).join('');

    card.innerHTML = `
      <div class="level-head">
        <div class="level-title-group">
          <div class="level-icon">${lvl.icon}</div>
          <div>
            <h2>${lvl.title}</h2>
            <p>${lvl.desc}</p>
          </div>
        </div>
        <span class="level-badge">${lvl.badge}</span>
      </div>
      <div class="subject-buttons-grid">
        ${buttonsHtml}
      </div>
    `;
    container.appendChild(card);
  });

  container.querySelectorAll('.subj-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      openTopics(btn.dataset.level, btn.dataset.subject);
    });
  });
}

async function openTopics(levelId, subjectId) {
  state.currentLevel = levelId;
  state.currentSubject = subjectId;
  state.activeTopicFilter = 'all';

  const lvl = LEVELS.find(l => l.id === levelId);
  const subj = SUBJECTS.find(s => s.id === subjectId);
  document.getElementById('topics-level-tag').textContent = `${lvl.icon} ${lvl.en}`;
  document.getElementById('topics-heading').textContent = `${subj.emoji} ${subj.label}`;

  const data = await loadSubject(subjectId);
  const quizzes = (data.quizzes || []).filter(q => q.level === levelId);

  // Subject-specific wrong questions
  const wrongList = Object.values(state.progress.wrongBook || {}).filter(
    item => item.level === levelId && item.subject === subjectId
  );
  const wrongBtn = document.getElementById('btn-start-subject-wrong');
  if (wrongList.length > 0) {
    wrongBtn.hidden = false;
    document.getElementById('subject-wrong-sub').textContent = `${wrongList.length} 道待巩固`;
  } else {
    wrongBtn.hidden = true;
  }

  // Topic filter chips
  const topics = Array.from(new Set(quizzes.map(q => q.topic)));
  const filterBar = document.getElementById('topic-filter-bar');
  filterBar.innerHTML = '';
  const allChip = document.createElement('button');
  allChip.type = 'button';
  allChip.className = 'filter-chip active';
  allChip.textContent = `全部专题 (${quizzes.length})`;
  allChip.addEventListener('click', () => {
    state.activeTopicFilter = 'all';
    updateFilterChips(allChip);
    renderQuizGrid(quizzes);
  });
  filterBar.appendChild(allChip);

  topics.forEach(t => {
    const count = quizzes.filter(q => q.topic === t).length;
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'filter-chip';
    chip.textContent = `${t} (${count})`;
    chip.addEventListener('click', () => {
      state.activeTopicFilter = t;
      updateFilterChips(chip);
      renderQuizGrid(quizzes.filter(q => q.topic === t));
    });
    filterBar.appendChild(chip);
  });

  renderQuizGrid(quizzes);
  showView('topics');
}

function updateFilterChips(activeBtn) {
  document.querySelectorAll('#topic-filter-bar .filter-chip').forEach(c => c.classList.remove('active'));
  activeBtn.classList.add('active');
}

function renderQuizGrid(quizzes) {
  const grid = document.getElementById('quizzes-grid');
  if (!quizzes.length) {
    grid.innerHTML = `<div class="empty-state">当前级别暂无题目</div>`;
    return;
  }
  grid.innerHTML = '';
  quizzes.forEach(quiz => {
    const best = state.progress.quizBest?.[quiz.id];
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `quiz-item-card ${best ? 'done' : ''}`;
    const starsStr = best ? '⭐'.repeat(best.stars) + '☆'.repeat(3 - best.stars) : '';
    card.innerHTML = `
      <div class="quiz-item-top">
        <span class="quiz-item-topic">${escapeHtml(quiz.topic)}</span>
        <span class="quiz-item-stars">${starsStr}</span>
      </div>
      <div class="quiz-item-title">${escapeHtml(quiz.title)}</div>
      <div class="quiz-item-foot">
        <span>共 ${quiz.questions.length} 题</span>
        ${best ? `<span class="best-score-pill">最高 ${best.score}/${best.total}</span>` : `<span>点击开始 →</span>`}
      </div>
    `;
    card.addEventListener('click', () => {
      startSession({
        id: quiz.id,
        title: `${quiz.topic} · ${quiz.title}`,
        level: quiz.level,
        subject: state.currentSubject,
        questions: quiz.questions.map(q => ({ ...q, _source: `${quiz.topic} · ${quiz.title}` })),
        isQuizRecord: true,
      });
    });
    grid.appendChild(card);
  });
}

function startSession(sessionInfo) {
  stopTimer();
  state.elapsedSec = 0;
  state.session = {
    ...sessionInfo,
    index: 0,
    answers: {}, // idx -> 'A'|'B'|'C'|'D'
    finished: false,
  };
  document.getElementById('quiz-timer').textContent = '00:00';
  state.timerId = setInterval(() => {
    state.elapsedSec += 1;
    document.getElementById('quiz-timer').textContent = formatTime(state.elapsedSec);
  }, 1000);

  const lvl = LEVELS.find(l => l.id === sessionInfo.level);
  const subj = SUBJECTS.find(s => s.id === sessionInfo.subject);
  const pauseBtn = document.getElementById('btn-pause');
  if (sessionInfo.isAdaptive) {
    document.getElementById('quiz-pill').textContent = `🎯 MAP 自适应模考 · ${subj ? subj.short : ''}`;
    if (pauseBtn) pauseBtn.hidden = false;
  } else {
    const modeTxt = state.mode === 'exam' ? '模拟考试' : '即时解析';
    document.getElementById('quiz-pill').textContent = `${lvl ? lvl.en : ''} · ${subj ? subj.short : '错题复习'} · ${modeTxt}`;
    if (pauseBtn) pauseBtn.hidden = true;
  }

  renderCurrentQuestion();
  showView('quiz');
}

function pickAdaptiveQuestion(pools, usedIds, recentTopics, targetTheta) {
  // Determine preferred level order from theta
  const order = targetTheta < 0.72
    ? ['basic', 'proficient', 'advanced']
    : targetTheta < 1.38
      ? ['proficient', 'basic', 'advanced']
      : ['advanced', 'proficient', 'basic'];

  for (const lv of order) {
    const candidates = pools[lv].filter(q => !usedIds.has(q.id));
    if (!candidates.length) continue;
    // Prefer topics not seen in last 2 questions
    const freshTopic = candidates.filter(q => !recentTopics.includes(q.topic));
    const bucket = freshTopic.length ? freshTopic : candidates;
    const picked = bucket[Math.floor(Math.random() * bucket.length)];
    return picked;
  }
  return null;
}

async function startAdaptiveTest(subjectId) {
  const data = await loadSubject(subjectId);
  const pools = { basic: [], proficient: [], advanced: [] };
  (data.quizzes || []).forEach(qz => {
    const lv = qz.level;
    if (!pools[lv]) return;
    qz.questions.forEach(q => {
      pools[lv].push({
        ...q,
        level: lv,
        topic: qz.topic,
        _source: `${qz.topic}`,
      });
    });
  });

  const totalAvailable = pools.basic.length + pools.proficient.length + pools.advanced.length;
  const targetLen = state.adaptiveLength === 'full' ? (MAP_STANDARD_LENGTH[subjectId] || 40) : 15;
  const testLen = Math.min(targetLen, totalAvailable);
  if (!testLen) return;

  const usedIds = new Set();
  const initialTheta = 1.0; // Start at Proficient (real MAP rule)
  const firstQ = pickAdaptiveQuestion(pools, usedIds, [], initialTheta);
  if (!firstQ) return;
  usedIds.add(firstQ.id);

  state.currentSubject = subjectId;
  state.currentLevel = firstQ.level;

  startSession({
    id: `adaptive_${subjectId}_${Date.now()}`,
    title: `MAP 自适应模拟考试 (${testLen}题)`,
    level: 'mixed',
    subject: subjectId,
    questions: [firstQ],
    totalTarget: testLen,
    isAdaptive: true,
    theta: initialTheta,
    thetaHistory: [initialTheta],
    levelHistory: [firstQ.level],
    usedIds,
    recentTopics: [firstQ.topic],
    rapidGuessCount: 0,
    pools,
    isQuizRecord: false,
  });
}

function stopTimer() {
  if (state.timerId) {
    clearInterval(state.timerId);
    state.timerId = null;
  }
}

function renderDots() {
  const dots = document.getElementById('quiz-dots');
  const s = state.session;
  dots.innerHTML = '';
  const total = s.isAdaptive ? s.totalTarget : s.questions.length;
  for (let i = 0; i < total; i++) {
    const q = s.questions[i];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'q-dot';
    b.textContent = i + 1;
    if (i === s.index) b.classList.add('current');
    const chosen = s.answers[i];
    if (chosen) {
      if (s.isAdaptive) {
        b.classList.add('answered');
      } else if (state.mode === 'practice' && q) {
        b.classList.add(chosen === q.answer ? 'correct' : 'wrong');
      } else {
        b.classList.add('answered');
      }
    }
    if (s.isAdaptive) {
      b.disabled = true; // Real MAP locks past questions
    } else {
      b.addEventListener('click', () => {
        s.index = i;
        renderCurrentQuestion();
      });
    }
    dots.appendChild(b);
  }
}

function cleanFlowText(txt) {
  if (!txt) return '';
  // Preserve intentional blank-line paragraph breaks, unwrap mid-sentence PDF line wraps
  return String(txt)
    .replace(/\r\n/g, '\n')
    .replace(/\n{2,}/g, '\n\n')
    .replace(/([^\.\!\?\:\n])\n(?!\n)/g, '$1 ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function renderCurrentQuestion() {
  stopSpeech();
  const s = state.session;
  const q = s.questions[s.index];
  const total = s.isAdaptive ? s.totalTarget : s.questions.length;

  document.getElementById('quiz-counter').textContent = `${s.index + 1} / ${total}`;
  document.getElementById('quiz-progress').style.width = `${((s.index + 1) / total) * 100}%`;
  document.getElementById('q-source').textContent = s.isAdaptive ? `自适应模考 · ${q.topic}` : (q._source || s.title);
  document.getElementById('q-num-badge').textContent = `第 ${s.index + 1} 题`;

  // Passage (auto-separate long Reading passages from the final question sentence)
  let passageText = q.passage ? cleanFlowText(q.passage) : '';
  let stemText = q.question || '';
  if (!passageText && s.subject === 'reading' && stemText.length > 220) {
    const lines = stemText.split('\n').map(x => x.trim()).filter(Boolean);
    if (lines.length >= 3) {
      // Find the last sentence/line that looks like the question prompt
      let splitIdx = lines.length - 1;
      for (let i = lines.length - 1; i >= 1; i--) {
        if (/[?:]$/.test(lines[i]) || /^(Which|What|Why|How|Where|When|Who|The word|Based on|According|In the|From the)\b/i.test(lines[i])) {
          splitIdx = i;
          break;
        }
      }
      passageText = cleanFlowText(lines.slice(0, splitIdx).join('\n'));
      stemText = cleanFlowText(lines.slice(splitIdx).join('\n'));
    }
  } else {
    // Keep short math equations on their own line if present
    if (s.subject === 'math' && /\n/.test(stemText)) {
      const mLines = stemText.split('\n').map(x => x.trim()).filter(Boolean);
      const last = mLines[mLines.length - 1];
      if (/[=×÷\+\-\_]{2,}|,\s*_/.test(last) && mLines.length >= 2) {
        stemText = cleanFlowText(mLines.slice(0, -1).join('\n')) + '\n' + last;
      } else {
        stemText = cleanFlowText(stemText);
      }
    } else {
      stemText = cleanFlowText(stemText);
    }
  }

  const pBox = document.getElementById('q-passage');
  if (passageText) {
    pBox.hidden = false;
    document.getElementById('q-passage-text').textContent = passageText;
  } else {
    pBox.hidden = true;
  }

  // Stem
  document.getElementById('q-stem').textContent = stemText;
  state.questionShownAt = Date.now();

  // Diagram image
  const dWrap = document.getElementById('q-diagram-wrap');
  const dImg = document.getElementById('q-diagram-img');
  if (q.image) {
    dWrap.hidden = false;
    dImg.src = q.image;
  } else {
    dWrap.hidden = true;
    dImg.src = '';
  }

  // Options
  const optList = document.getElementById('q-options');
  optList.innerHTML = '';
  const chosen = s.answers[s.index];
  const letters = ['A', 'B', 'C', 'D'];
  letters.forEach(letter => {
    const text = q.options?.[letter];
    if (!text) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'option-btn';
    if (!s.isAdaptive && state.mode === 'practice' && chosen) {
      btn.disabled = true;
      if (letter === q.answer) btn.classList.add('correct');
      else if (letter === chosen && chosen !== q.answer) btn.classList.add('wrong');
    } else if (chosen === letter) {
      btn.classList.add('selected');
    }
    btn.innerHTML = `
      <span class="opt-letter">${letter}</span>
      <span class="opt-text">${escapeHtml(text)}</span>
    `;
    btn.addEventListener('click', () => handleSelect(letter));
    optList.appendChild(btn);
  });

  // Feedback
  const fb = document.getElementById('q-feedback');
  if (!s.isAdaptive && state.mode === 'practice' && chosen) {
    const isOk = chosen === q.answer;
    fb.hidden = false;
    fb.className = `feedback-box ${isOk ? 'ok' : 'bad'}`;
    document.getElementById('feedback-title').textContent = isOk
      ? '🎉 回答正确！太棒了！'
      : '💡 再想想看，这次差一点点～';
    document.getElementById('feedback-answer').textContent = `正确答案：${q.answer}. ${q.options?.[q.answer] || ''}`;
    document.getElementById('feedback-expl').textContent = q.explanation || '';
  } else {
    fb.hidden = true;
  }

  document.getElementById('btn-prev').disabled = s.isAdaptive || s.index === 0;
  document.getElementById('btn-next').textContent = s.index === total - 1 ? '提交看成绩 →' : '下一题 →';

  renderDots();
}

function handleSelect(letter) {
  const s = state.session;
  const q = s.questions[s.index];
  if (!s.isAdaptive && state.mode === 'practice' && s.answers[s.index]) return;

  s.answers[s.index] = letter;

  if (!s.isAdaptive && state.mode === 'practice') {
    const isOk = letter === q.answer;
    playTone(isOk ? 'ok' : 'bad');
    state.progress.doneQuestions = (state.progress.doneQuestions || 0) + 1;
    if (isOk) {
      // Remove from wrongBook if mastered
      markMastered(q.id);
    } else {
      recordWrongAnswer(s.level, s.subject, q, letter);
    }
    saveProgress();
  }
  renderCurrentQuestion();
}

function advanceAdaptive(skipRapidCheck = false) {
  const s = state.session;
  const curIdx = s.index;
  const chosen = s.answers[curIdx];
  if (!chosen) {
    alert('请先选择一个答案再进入下一题哦！');
    return;
  }
  const q = s.questions[curIdx];

  // Authentic MAP Rapid-Guessing reminder (no hard timer, gentle focus check)
  const spentSec = (Date.now() - (state.questionShownAt || Date.now())) / 1000;
  const hasPassage = Boolean(q.passage && q.passage.length > 100) || (s.subject === 'reading' && (q.question || '').length > 220);
  const minSec = hasPassage ? 7 : 3.5;
  if (!skipRapidCheck && state.rapidConfirmedIdx !== curIdx && spentSec < minSec) {
    document.getElementById('rapid-modal').hidden = false;
    return;
  }
  if (skipRapidCheck) {
    s.rapidGuessCount = (s.rapidGuessCount || 0) + 1;
  }
  const isOk = chosen === q.answer;

  // Step size narrows smoothly as more questions are answered (IRT-like convergence)
  const step = Math.max(0.16, 0.42 - curIdx * 0.015);
  s.theta = Math.max(0.0, Math.min(2.0, s.theta + (isOk ? step : -step)));
  s.thetaHistory.push(s.theta);

  if (s.questions.length >= s.totalTarget) {
    finishSession();
    return;
  }

  const nextQ = pickAdaptiveQuestion(s.pools, s.usedIds, s.recentTopics, s.theta);
  if (!nextQ) {
    finishSession();
    return;
  }
  s.usedIds.add(nextQ.id);
  s.questions.push(nextQ);
  s.levelHistory.push(nextQ.level);
  s.recentTopics.push(nextQ.topic);
  if (s.recentTopics.length > 2) s.recentTopics.shift();
  s.index += 1;
  renderCurrentQuestion();
}

function renderAdaptiveCurve(levelHistory) {
  const container = document.getElementById('adaptive-curve');
  if (!levelHistory || !levelHistory.length) {
    container.innerHTML = '';
    return;
  }
  const W = 760, H = 170, padL = 78, padR = 24, padT = 20, padB = 30;
  const n = levelHistory.length;
  const mapY = lv => (lv === 'advanced' ? padT + 14 : lv === 'proficient' ? H / 2 - 4 : H - padB - 14);
  const mapX = i => n === 1 ? (padL + W - padR) / 2 : padL + (i / (n - 1)) * (W - padL - padR);

  const points = levelHistory.map((lv, i) => `${mapX(i).toFixed(1)},${mapY(lv).toFixed(1)}`).join(' ');
  const dots = levelHistory.map((lv, i) => {
    const col = lv === 'advanced' ? '#7c3aed' : lv === 'proficient' ? '#2563eb' : '#16a34a';
    return `<circle cx="${mapX(i).toFixed(1)}" cy="${mapY(lv).toFixed(1)}" r="${n > 25 ? 3.5 : 4.8}" fill="${col}" stroke="#fff" stroke-width="1.5"/>`;
  }).join('');

  container.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="自适应难度曲线">
      <line x1="${padL}" y1="${mapY('advanced')}" x2="${W - padR}" y2="${mapY('advanced')}" stroke="#ede9fe" stroke-dasharray="5,5" stroke-width="1.5"/>
      <line x1="${padL}" y1="${mapY('proficient')}" x2="${W - padR}" y2="${mapY('proficient')}" stroke="#dbeafe" stroke-dasharray="5,5" stroke-width="1.5"/>
      <line x1="${padL}" y1="${mapY('basic')}" x2="${W - padR}" y2="${mapY('basic')}" stroke="#dcfce7" stroke-dasharray="5,5" stroke-width="1.5"/>
      <text x="14" y="${mapY('advanced') + 5}" fill="#6d28d9" font-size="13" font-weight="800">Advanced</text>
      <text x="14" y="${mapY('proficient') + 5}" fill="#1d4ed8" font-size="13" font-weight="800">Proficient</text>
      <text x="26" y="${mapY('basic') + 5}" fill="#15803d" font-size="13" font-weight="800">Basic</text>
      <polyline points="${points}" fill="none" stroke="#2563eb" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>
      ${dots}
      <text x="${padL}" y="${H - 8}" fill="#64748b" font-size="12" font-weight="700">第 1 题</text>
      <text x="${W - padR - 48}" y="${H - 8}" fill="#64748b" font-size="12" font-weight="700">第 ${n} 题</text>
    </svg>
  `;
}

function finishSession() {
  stopTimer();
  stopSpeech();
  const s = state.session;
  const total = s.questions.length;
  let score = 0;
  const wrongOnes = [];

  s.questions.forEach((q, i) => {
    const chosen = s.answers[i];
    const isOk = chosen === q.answer;
    if (isOk) {
      score += 1;
      if (state.mode === 'exam' || s.isAdaptive) {
        markMastered(q.id);
      }
    } else {
      wrongOnes.push(q);
      if (state.mode === 'exam' || s.isAdaptive) {
        recordWrongAnswer(q.level || s.level, s.subject, q, chosen);
      }
    }
  });

  if (state.mode === 'exam' || s.isAdaptive) {
    state.progress.doneQuestions = (state.progress.doneQuestions || 0) + Object.keys(s.answers).length;
  }

  const acc = Math.round((score / Math.max(1, total)) * 100);
  const stars = acc >= 90 ? 3 : acc >= 60 ? 2 : 1;

  if (s.isQuizRecord) {
    const prev = state.progress.quizBest[s.id];
    if (!prev || score > prev.score) {
      state.progress.stars += stars - (prev ? prev.stars : 0);
      state.progress.quizBest[s.id] = { score, total, stars };
    }
  } else {
    state.progress.stars += stars;
  }
  saveProgress();

  document.getElementById('result-stars').textContent = '⭐'.repeat(stars) + '☆'.repeat(3 - stars);
  document.getElementById('result-title').textContent =
    acc >= 90 ? '太厉害了！全场MVP！' : acc >= 60 ? '做得不错，继续加油！' : '很好的练习，再巩固一下！';
  document.getElementById('result-sub').textContent = `${s.title}`;
  document.getElementById('res-score').textContent = `${score} / ${total}`;
  document.getElementById('res-acc').textContent = `${acc}%`;
  document.getElementById('res-time').textContent = formatTime(state.elapsedSec);

  const ritWrap = document.getElementById('res-rit-wrap');
  const adReport = document.getElementById('adaptive-report');
  if (s.isAdaptive) {
    clearPausedAdaptive();
    const [lo, hi] = RIT_BASE_RANGE[s.subject] || [180, 210];
    const est = Math.round(lo + (s.theta / 2.0) * (hi - lo));
    ritWrap.hidden = false;
    document.getElementById('res-rit').textContent = `${est - 3}–${est + 3}`;

    adReport.hidden = false;
    const byLv = { basic: [0, 0], proficient: [0, 0], advanced: [0, 0] };
    s.questions.forEach((q, i) => {
      const lv = q.level || 'proficient';
      if (!byLv[lv]) return;
      byLv[lv][1] += 1;
      if (s.answers[i] === q.answer) byLv[lv][0] += 1;
    });
    const labels = { basic: '🌱 Basic 基础', proficient: '⭐ Proficient 熟练', advanced: '🚀 Advanced 进阶' };
    const rapidCnt = s.rapidGuessCount || 0;
    const engageHtml = rapidCnt > 0
      ? `<div class="engage-note">🐢 专注度提示：本次有 <strong>${rapidCnt}</strong> 题触发了“作答过快”提醒（${Math.round((rapidCnt / total) * 100)}%），正式考场放慢一点会更稳！</div>`
      : `<div class="engage-note" style="background:#f0fdf4;border-color:#86efac;color:#166534;">🌟 专注度满分：全程认真读题，0 题触发“作答过快”提醒！</div>`;
    document.getElementById('adaptive-breakdown').innerHTML = ['basic', 'proficient', 'advanced'].map(lv => {
      const [c, t] = byLv[lv];
      const pct = t ? `${Math.round((c / t) * 100)}%` : '未出题';
      return `<div class="lb-card"><span>${labels[lv]}</span><strong>${c} / ${t}</strong><span>${pct}</span></div>`;
    }).join('') + engageHtml;
    renderAdaptiveCurve(s.levelHistory);
  } else {
    ritWrap.hidden = true;
    adReport.hidden = true;
  }

  const wrongBtn = document.getElementById('btn-res-wrong');
  if (wrongOnes.length > 0) {
    wrongBtn.hidden = false;
    wrongBtn.onclick = () => {
      startSession({
        id: `retry_${Date.now()}`,
        title: `${s.title} · 错题重练`,
        level: s.level,
        subject: s.subject,
        questions: wrongOnes,
        isQuizRecord: false,
      });
    };
  } else {
    wrongBtn.hidden = true;
  }

  const rev = document.getElementById('result-review-list');
  rev.innerHTML = '';
  s.questions.forEach((q, i) => {
    const chosen = s.answers[i];
    const isOk = chosen === q.answer;
    const div = document.createElement('div');
    div.className = `review-item ${isOk ? 'ok' : 'bad'}`;
    div.innerHTML = `
      <div class="review-stem">${i + 1}. ${escapeHtml(q.question)}</div>
      <div class="review-meta">
        <span class="${isOk ? 'ok-txt' : 'bad-txt'}">你的选择：${chosen ? `${chosen}. ${escapeHtml(q.options?.[chosen] || '')}` : '未作答'}</span>
        <span class="ok-txt">正确答案：${q.answer}. ${escapeHtml(q.options?.[q.answer] || '')}</span>
      </div>
      ${q.explanation ? `<div class="review-expl">解析：${escapeHtml(q.explanation)}</div>` : ''}
    `;
    rev.appendChild(div);
  });

  showView('result');
}

function renderWrongBook() {
  const box = document.getElementById('wrong-book-content');
  const allItems = Object.values(state.progress.wrongBook || {})
    .sort((a, b) => (b.lastWrongAt || 0) - (a.lastWrongAt || 0));

  if (!allItems.length) {
    box.innerHTML = `<div class="empty-state">🎉 太棒了！错题库目前是空的～ 做错的题目会自动收录到这里并帮你分析错因。</div>`;
    return;
  }

  // Compute analytics across ALL wrong items
  const subjCounts = { math: 0, language: 0, reading: 0 };
  const reasonCounts = {};
  const topicCounts = {};
  let repeatCount = 0;

  allItems.forEach(it => {
    subjCounts[it.subject] = (subjCounts[it.subject] || 0) + 1;
    const r = it.reason || classifyErrorReason(it.subject, it.q);
    reasonCounts[r] = (reasonCounts[r] || 0) + 1;
    const tp = it.q?.topic || (it.q?._source || '综合').split('·')[0].trim();
    topicCounts[tp] = (topicCounts[tp] || 0) + 1;
    if ((it.wrongCount || 1) >= 2) repeatCount += 1;
  });

  const topTopics = Object.entries(topicCounts).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const topReasons = Object.entries(reasonCounts).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const maxTopic = topTopics[0]?.[1] || 1;
  const maxReason = topReasons[0]?.[1] || 1;

  const subjNames = { math: '📐 数学', language: '✏️ 语言', reading: '📖 阅读' };

  const filtered = allItems.filter(it => {
    const okSubj = state.wrongFilterSubj === 'all' || it.subject === state.wrongFilterSubj;
    const r = it.reason || classifyErrorReason(it.subject, it.q);
    const okReason = state.wrongFilterReason === 'all' || r === state.wrongFilterReason;
    return okSubj && okReason;
  });

  const subjChips = ['all', 'math', 'language', 'reading'].map(k => {
    const label = k === 'all' ? `全部科目 (${allItems.length})` : `${subjNames[k]} (${subjCounts[k] || 0})`;
    return `<button type="button" class="filter-chip ${state.wrongFilterSubj === k ? 'active' : ''}" data-wf-subj="${k}">${label}</button>`;
  }).join('');

  const reasonChips = ['all', ...Object.keys(reasonCounts)].map(k => {
    const label = k === 'all' ? '全部错因' : `${k} (${reasonCounts[k]})`;
    return `<button type="button" class="filter-chip ${state.wrongFilterReason === k ? 'active' : ''}" data-wf-reason="${escapeHtml(k)}">${escapeHtml(label)}</button>`;
  }).join('');

  box.innerHTML = `
    <div class="wrong-analytics">
      <div class="wa-card">
        <h4>📊 错题总览 & 科目分布</h4>
        <div class="wa-summary-nums" style="margin-bottom:12px;">
          <div class="wa-stat-line"><span>当前待巩固</span><strong>${allItems.length} 题</strong></div>
          <div class="wa-stat-line"><span>反复出错 (≥2次)</span><strong style="color:#dc2626;">${repeatCount} 题</strong></div>
          <div class="wa-stat-line"><span>已攻克掌握</span><strong style="color:#16a34a;">${state.progress.masteredCount || 0} 题</strong></div>
        </div>
        ${['math', 'language', 'reading'].map(s => {
          const pct = Math.round(((subjCounts[s] || 0) / allItems.length) * 100);
          return `<div class="wa-bar-row">
            <span class="wa-bar-label">${subjNames[s]}</span>
            <span class="wa-bar-track"><span class="wa-bar-fill subj-${s}" style="width:${pct}%"></span></span>
            <span class="wa-bar-count">${subjCounts[s] || 0}</span>
          </div>`;
        }).join('')}
      </div>
      <div class="wa-card">
        <h4>🔍 主要错因分析</h4>
        ${topReasons.map(([name, cnt]) => {
          const pct = Math.round((cnt / maxReason) * 100);
          return `<div class="wa-bar-row">
            <span class="wa-bar-label">${escapeHtml(name)}</span>
            <span class="wa-bar-track"><span class="wa-bar-fill" style="width:${pct}%"></span></span>
            <span class="wa-bar-count">${cnt}</span>
          </div>`;
        }).join('')}
      </div>
      <div class="wa-card">
        <h4>🎯 薄弱知识点排行</h4>
        ${topTopics.map(([name, cnt]) => {
          const pct = Math.round((cnt / maxTopic) * 100);
          return `<div class="wa-bar-row">
            <span class="wa-bar-label" title="${escapeHtml(name)}">${escapeHtml(name)}</span>
            <span class="wa-bar-track"><span class="wa-bar-fill" style="width:${pct}%"></span></span>
            <span class="wa-bar-count">${cnt}</span>
          </div>`;
        }).join('')}
      </div>
    </div>

    <div class="quick-actions-row">
      <button type="button" class="cta-random" id="btn-practice-all-wrong">
        <span class="cta-emoji">🎯</span>
        <span class="cta-text">
          <strong>专项重练当前筛选错题 (${filtered.length} 题)</strong>
          <small>答对后自动标记为已掌握并移出错题库</small>
        </span>
      </button>
    </div>

    <div class="topic-filter-bar">${subjChips}</div>
    <div class="topic-filter-bar">${reasonChips}</div>

    <div class="review-list" id="wrong-items-list"></div>
  `;

  box.querySelectorAll('[data-wf-subj]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.wrongFilterSubj = btn.dataset.wfSubj;
      renderWrongBook();
    });
  });
  box.querySelectorAll('[data-wf-reason]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.wrongFilterReason = btn.dataset.wfReason;
      renderWrongBook();
    });
  });

  document.getElementById('btn-practice-all-wrong').addEventListener('click', () => {
    if (!filtered.length) return;
    startSession({
      id: `wrong_all_${Date.now()}`,
      title: '错题库专项复习',
      level: filtered[0].level,
      subject: filtered[0].subject,
      questions: filtered.map(it => it.q),
      isQuizRecord: false,
    });
  });

  const list = document.getElementById('wrong-items-list');
  if (!filtered.length) {
    list.innerHTML = `<div class="empty-state">当前筛选条件下没有错题～</div>`;
    return;
  }

  filtered.forEach(item => {
    const { level, subject, q } = item;
    const curReason = item.reason || classifyErrorReason(subject, q);
    const chosenText = item.chosen ? `${item.chosen}. ${escapeHtml(q.options?.[item.chosen] || '')}` : '未记录';
    const d = document.createElement('div');
    d.className = 'review-item bad';
    d.innerHTML = `
      <div class="wrong-card-head">
        <div class="wrong-badges">
          <span class="q-source">${escapeHtml(level.toUpperCase())} · ${escapeHtml(subjNames[subject] || subject)}</span>
          ${q._source ? `<span class="q-source">${escapeHtml(q._source)}</span>` : ''}
          <span class="err-tag-pill">错因：${escapeHtml(curReason)}</span>
          ${(item.wrongCount || 1) >= 2 ? `<span class="err-repeat-pill">错 ${item.wrongCount} 次</span>` : ''}
        </div>
        <button type="button" class="master-btn" data-master-id="${escapeHtml(q.id)}">✓ 标记已掌握</button>
      </div>
      <div class="review-stem">${escapeHtml(cleanFlowText(q.question))}</div>
      ${q.image ? `<div class="q-diagram-wrap" style="margin:8px 0 14px;"><img src="${escapeHtml(q.image)}" alt="错题配图" style="max-height:220px;" /></div>` : ''}
      <div class="review-meta">
        <span class="bad-txt">你的误选：${chosenText}</span>
        <span class="ok-txt">正确答案：${q.answer}. ${escapeHtml(q.options?.[q.answer] || '')}</span>
      </div>
      ${q.explanation ? `<div class="review-expl">📖 解析：${escapeHtml(q.explanation)}</div>` : ''}
      <div class="reason-editor">
        <span class="reason-editor-label">手动修正错因：</span>
        ${ERROR_REASONS.map(r => `<button type="button" class="reason-chip ${r === curReason ? 'active' : ''}" data-qid="${escapeHtml(q.id)}" data-reason="${escapeHtml(r)}">${escapeHtml(r)}</button>`).join('')}
      </div>
      <input type="text" class="wrong-note-input" data-note-qid="${escapeHtml(q.id)}" value="${escapeHtml(item.note || '')}" placeholder="写一句提醒自己的错题笔记（自动保存）..." />
    `;
    list.appendChild(d);
  });

  list.querySelectorAll('[data-master-id]').forEach(btn => {
    btn.addEventListener('click', () => {
      markMastered(btn.dataset.masterId);
      renderWrongBook();
    });
  });
  list.querySelectorAll('.reason-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      const qid = btn.dataset.qid;
      if (state.progress.wrongBook?.[qid]) {
        state.progress.wrongBook[qid].reason = btn.dataset.reason;
        saveProgress();
        renderWrongBook();
      }
    });
  });
  list.querySelectorAll('.wrong-note-input').forEach(inp => {
    inp.addEventListener('change', () => {
      const qid = inp.dataset.noteQid;
      if (state.progress.wrongBook?.[qid]) {
        state.progress.wrongBook[qid].note = inp.value;
        saveProgress();
      }
    });
  });
}

// Read aloud using browser Web Speech API
function stopSpeech() {
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

function speakCurrent() {
  if (!('speechSynthesis' in window) || !state.session) return;
  stopSpeech();
  const q = state.session.questions[state.session.index];
  const parts = [];
  if (q.passage) parts.push(q.passage);
  parts.push(q.question);
  ['A', 'B', 'C', 'D'].forEach(l => {
    if (q.options?.[l]) parts.push(`${l}. ${q.options[l]}`);
  });
  const utter = new SpeechSynthesisUtterance(parts.join('. '));
  utter.lang = 'en-US';
  utter.rate = 0.88;
  window.speechSynthesis.speak(utter);
}

// Wire events
function initEvents() {
  document.getElementById('btn-home').addEventListener('click', () => {
    stopTimer();
    showView('home');
  });
  document.querySelectorAll('.hdr-subj-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      stopTimer();
      openTopics(state.currentLevel || 'basic', btn.dataset.quickSubj);
    });
  });
  document.getElementById('btn-topics-back').addEventListener('click', () => showView('home'));
  document.getElementById('btn-wrong-book').addEventListener('click', () => {
    renderWrongBook();
    showView('wrong');
  });
  document.getElementById('btn-wrong-back').addEventListener('click', () => showView('home'));
  document.getElementById('btn-clear-wrong').addEventListener('click', () => {
    if (confirm('确定要清空所有错题记录吗？')) {
      state.progress.wrongBook = {};
      saveProgress();
      renderWrongBook();
    }
  });

  // Adaptive test length toggle & launch buttons
  document.querySelectorAll('.adaptive-len-toggle button').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.adaptive-len-toggle button').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.adaptiveLength = btn.dataset.alen;
      document.querySelectorAll('.adaptive-subj-btn small').forEach(sm => {
        sm.textContent = state.adaptiveLength === 'full' ? sm.dataset.fullLabel : sm.dataset.shortLabel;
      });
    });
  });
  document.querySelectorAll('.adaptive-subj-btn').forEach(btn => {
    btn.addEventListener('click', () => startAdaptiveTest(btn.dataset.adaptiveSubj));
  });

  // Font size switcher
  document.querySelectorAll('.font-switcher button').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.font-switcher button').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      document.body.className = `font-${btn.dataset.font}`;
      state.fontSize = btn.dataset.font;
    });
  });

  // Sound toggle
  document.getElementById('btn-sound').addEventListener('click', () => {
    state.soundOn = !state.soundOn;
    document.getElementById('sound-icon').textContent = state.soundOn ? '🔊' : '🔇';
  });

  // Mode toggle
  document.querySelectorAll('.mode-toggle button').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.mode-toggle button').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.mode = btn.dataset.mode;
    });
  });

  // Random 10 challenge
  document.getElementById('btn-start-random').addEventListener('click', async () => {
    const data = await loadSubject(state.currentSubject);
    const pool = [];
    (data.quizzes || [])
      .filter(qz => qz.level === state.currentLevel)
      .forEach(qz => {
        qz.questions.forEach(q => pool.push({ ...q, _source: `${qz.topic} · ${qz.title}` }));
      });
    // Shuffle
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const picked = pool.slice(0, Math.min(10, pool.length));
    if (!picked.length) return;
    startSession({
      id: `rand_${state.currentLevel}_${state.currentSubject}_${Date.now()}`,
      title: `随机 10 题挑战`,
      level: state.currentLevel,
      subject: state.currentSubject,
      questions: picked,
      isQuizRecord: false,
    });
  });

  // Subject wrong review
  document.getElementById('btn-start-subject-wrong').addEventListener('click', () => {
    const items = Object.values(state.progress.wrongBook || {}).filter(
      it => it.level === state.currentLevel && it.subject === state.currentSubject
    );
    if (!items.length) return;
    startSession({
      id: `wrong_${state.currentLevel}_${state.currentSubject}_${Date.now()}`,
      title: `本栏错题复习`,
      level: state.currentLevel,
      subject: state.currentSubject,
      questions: items.map(it => it.q),
      isQuizRecord: false,
    });
  });

  // Pause & Resume Adaptive Test
  document.getElementById('btn-pause').addEventListener('click', () => {
    if (state.session?.isAdaptive) {
      savePausedAdaptive();
      stopTimer();
      showView('home');
    }
  });
  document.getElementById('btn-resume-test').addEventListener('click', resumePausedAdaptive);
  document.getElementById('btn-discard-test').addEventListener('click', () => {
    if (confirm('确定放弃上次未完成的模考进度吗？')) {
      clearPausedAdaptive();
    }
  });

  // Rapid Guessing modal buttons
  document.getElementById('btn-rapid-stay').addEventListener('click', () => {
    document.getElementById('rapid-modal').hidden = true;
    state.questionShownAt = Date.now();
  });
  document.getElementById('btn-rapid-go').addEventListener('click', () => {
    document.getElementById('rapid-modal').hidden = true;
    if (state.session) {
      state.rapidConfirmedIdx = state.session.index;
      advanceAdaptive(true);
    }
  });

  // Quiz controls
  document.getElementById('btn-quiz-exit').addEventListener('click', () => {
    stopTimer();
    openTopics(state.currentLevel, state.currentSubject);
  });
  document.getElementById('btn-speak').addEventListener('click', speakCurrent);
  document.getElementById('btn-prev').addEventListener('click', () => {
    if (state.session && !state.session.isAdaptive && state.session.index > 0) {
      state.session.index -= 1;
      renderCurrentQuestion();
    }
  });
  document.getElementById('btn-next').addEventListener('click', () => {
    if (!state.session) return;
    if (state.session.isAdaptive) {
      advanceAdaptive();
      return;
    }
    if (state.session.index < state.session.questions.length - 1) {
      state.session.index += 1;
      renderCurrentQuestion();
    } else {
      finishSession();
    }
  });

  // Result buttons
  document.getElementById('btn-res-retry').addEventListener('click', () => {
    if (!state.session) return;
    if (state.session.isAdaptive) startAdaptiveTest(state.session.subject);
    else startSession({ ...state.session });
  });
  document.getElementById('btn-res-topics').addEventListener('click', () => {
    openTopics(state.currentLevel, state.currentSubject);
  });
  document.getElementById('btn-res-home').addEventListener('click', () => showView('home'));

  // Lightbox
  document.getElementById('q-diagram-img').addEventListener('click', e => {
    document.getElementById('lightbox-img').src = e.target.src;
    document.getElementById('lightbox').hidden = false;
  });
  document.getElementById('lightbox-close').addEventListener('click', () => {
    document.getElementById('lightbox').hidden = true;
  });
  document.getElementById('lightbox').addEventListener('click', e => {
    if (e.target.id === 'lightbox') document.getElementById('lightbox').hidden = true;
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', e => {
    if (!document.getElementById('view-quiz').classList.contains('active') || !state.session) return;
    const k = e.key.toUpperCase();
    if (['A', 'B', 'C', 'D'].includes(k)) handleSelect(k);
    if (['1', '2', '3', '4'].includes(k)) handleSelect(['A', 'B', 'C', 'D'][Number(k) - 1]);
    if (e.key === 'ArrowRight' || e.key === 'Enter') {
      document.getElementById('btn-next').click();
    }
    if (e.key === 'ArrowLeft') {
      document.getElementById('btn-prev').click();
    }
  });
}

initEvents();
fetchCatalog();
