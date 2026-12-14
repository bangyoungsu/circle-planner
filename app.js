'use strict';
(() => {
/* ================= 기본 상수 & 유틸 ================= */
const DAY = 1440;
const PFX = 'cp24:';
const CATS = [
  { id: 'sleep',    name: '수면',     color: '#6C7BD9' },
  { id: 'meal',     name: '식사',     color: '#F2A541' },
  { id: 'work',     name: '업무·공부', color: '#E5604D' },
  { id: 'exercise', name: '운동',     color: '#3FB27F' },
  { id: 'growth',   name: '자기계발', color: '#9B6BD6' },
  { id: 'rest',     name: '휴식·여가', color: '#3DB2D3' },
  { id: 'move',     name: '이동',     color: '#8D99A8' },
  { id: 'life',     name: '생활',     color: '#E583B0' },
  { id: 'etc',      name: '기타',     color: '#C2A270' },
];
const catOf = id => CATS.find(c => c.id === id) || CATS[CATS.length - 1];
const WD = ['일', '월', '화', '수', '목', '금', '토'];

const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, '0');
const mod = m => ((m % DAY) + DAY) % DAY;
const fmt = m => { m = mod(m); return pad(Math.floor(m / 60)) + ':' + pad(m % 60); };
const fmtEnd = m => (m === 0 ? '24:00' : fmt(m));
const parseT = s => { if (!s) return null; const [h, m] = s.split(':').map(Number); return (isNaN(h) || isNaN(m)) ? null : h * 60 + m; };
const durOf = (s, e) => mod(e - s);                 // 0 = 무효(같은 시각)
const fmtDur = d => { const h = Math.floor(d / 60), m = d % 60; return h && m ? `${h}시간 ${m}분` : h ? `${h}시간` : `${m}분`; };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-5);
const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateOf = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (k, n) => { const d = dateOf(k); d.setDate(d.getDate() + n); return keyOf(d); };
const todayKey = () => keyOf(new Date());
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const isWeekend = k => { const w = dateOf(k).getDay(); return w === 0 || w === 6; };
const dayDiff = (a, b) => Math.round((dateOf(b) - dateOf(a)) / 864e5);

const LS = {
  get(k, def) { try { const v = localStorage.getItem(PFX + k); return v == null ? def : JSON.parse(v); } catch { return def; } },
  set(k, v) { try { localStorage.setItem(PFX + k, JSON.stringify(v)); } catch (e) { toast('저장 공간이 부족해요'); } },
  del(k) { localStorage.removeItem(PFX + k); },
};

/* ================= 기본틀 (사용자가 직접 저장) ================= */
function getTemplate(kind) { return LS.get('tpl:' + kind, []) || []; }
const TPL_NAME = { weekday: '평일', weekend: '주말' };
const instantiate = list => list.map(x => ({ id: uid(), start: x.start, end: x.end, title: x.title, cat: x.cat, done: false, alarm: x.alarm !== false }));

/* ================= 날짜별 데이터 ================= */
function getDay(key) {
  const d = LS.get('day:' + key, null);
  return d ? { items: (d.items || []).map(it => (it.done ? Object.assign({}, it, { done: false }) : it)), todos: d.todos || [] } : { items: [], todos: [] };
}
function saveDay(key, d) {
  if (!d.items.length && !d.todos.length) LS.del('day:' + key);
  else LS.set('day:' + key, d);
}

/* ================= 설정 ================= */
const settings = Object.assign(
  { alarms: false, lead: 0, endAlarm: false, hourly: false, sound: true, vibrate: true },
  LS.get('settings', {})
);
const saveSettings = () => LS.set('settings', settings);

/* ================= 상태 ================= */
let curKey = todayKey();
let day = getDay(curKey);
let lastToday = curKey;

// 이전 버전이 첫 실행 때 자동으로 넣은 예시 일정·할 일을 한 번 정리
if (!settings.cleanedSeed) {
  const SAMPLE = new Set(['수면', '스트레칭', '씻고 준비', '아침 식사', '출근', '오전 업무', '점심', '오후 업무', '퇴근', '저녁 식사', '운동', '자기계발', '휴식', '정리·내일 계획',
    '아침·여유', '집안일', '자유 시간', '저녁', '다음 주 계획', '잠자리 준비']);
  const SAMPLE_TODO = '할 일을 여기에 추가해 보세요';
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i);
    if (!k || !k.startsWith(PFX + 'day:')) continue;
    const key = k.slice((PFX + 'day:').length), d = getDay(key);
    if (!d.todos.some(t => t.text === SAMPLE_TODO)) continue;
    d.todos = d.todos.filter(t => t.text !== SAMPLE_TODO);
    if (d.items.length >= 11 && d.items.every(it => SAMPLE.has(it.title) && !it.done)) d.items = [];
    saveDay(key, d);
  }
  settings.cleanedSeed = true; saveSettings();
  day = getDay(curKey);
}

/* ================= 못 한 할 일 이월 =================
   지난 14일 안의 미완료 할 일을 오늘로 옮기고, 원래 날짜에는 '넘김' 표시를 남김 */
function rollTodos() {
  const tk = todayKey(), today = getDay(tk), moved = [];
  for (let i = 14; i >= 1; i--) {
    const k = addDays(tk, -i);
    if (!LS.get('day:' + k, null)) continue;
    const d = getDay(k); let ch = false;
    for (const t of d.todos) {
      if (t.done || t.carried) continue;
      t.carried = tk; ch = true;
      moved.push({ id: uid(), text: t.text, done: false, from: t.from || k });
    }
    if (ch) saveDay(k, d);
  }
  if (moved.length) { today.todos = moved.concat(today.todos); saveDay(tk, today); }
  return moved.length;
}
const shortDate = k => { const d = dateOf(k); return `${d.getMonth() + 1}/${d.getDate()}`; };
let rolledOnStart = rollTodos();
day = getDay(curKey);

function setDate(key) { curKey = key; day = getDay(key); render(); }
function commit() { saveDay(curKey, day); render(); }
const sorted = () => day.items.slice().sort((a, b) => a.start - b.start || durOf(a.start, a.end) - durOf(b.start, b.end));
const isToday = () => curKey === todayKey();

/* ================= 겹침/빈 시간 계산 ================= */
function coverage(items) {
  const cov = new Uint8Array(DAY);
  for (const it of items) { const d = durOf(it.start, it.end); for (let i = 0; i < d; i++) cov[(it.start + i) % DAY]++; }
  return cov;
}
function overlapMinutes(a, b) {
  const da = durOf(a.start, a.end), db = durOf(b.start, b.end);
  if (!da || !db) return 0;
  const set = new Uint8Array(DAY); for (let i = 0; i < da; i++) set[(a.start + i) % DAY] = 1;
  let n = 0; for (let i = 0; i < db; i++) n += set[(b.start + i) % DAY]; return n;
}
function overlapsOf(item, items) {
  return items.filter(o => o.id !== item.id && overlapMinutes(item, o) > 0);
}
function gaps(items) {
  const cov = coverage(items);
  if (!items.length) return [];
  const runs = []; let s = null;
  for (let i = 0; i < DAY; i++) {
    if (!cov[i] && s === null) s = i;
    if (cov[i] && s !== null) { runs.push([s, i]); s = null; }
  }
  if (s !== null) runs.push([s, DAY]);
  // 자정을 걸치는 빈 시간 합치기
  if (runs.length > 1 && runs[0][0] === 0 && runs[runs.length - 1][1] === DAY) {
    const last = runs.pop(); runs[0] = [last[0], runs[0][1] + DAY];
  }
  return runs.map(([a, b]) => ({ start: a % DAY, end: b % DAY, dur: b - a }));
}
function currentItem(m) {
  let best = null;
  for (const it of day.items) {
    const d = durOf(it.start, it.end); const rel = mod(m - it.start);
    if (d && rel < d && (!best || d < durOf(best.start, best.end))) best = it;   // 겹치면 짧은 쪽 우선
  }
  return best;
}

/* ================= 텍스트 측정 ================= */
const FONT = getComputedStyle(document.body).getPropertyValue('--font') || 'sans-serif';
const mctx = document.createElement('canvas').getContext('2d');
const mcache = new Map();
function tw(str, fs, wt = 400) {
  const k = str + '|' + fs + '|' + wt; let v = mcache.get(k);
  if (v == null) { mctx.font = `${wt} ${fs}px ${FONT}`; v = mctx.measureText(str).width; mcache.set(k, v); }
  return v;
}
// 단어 단위 우선, 길면 글자 단위로 줄바꿈 (내용을 절대 자르지 않음)
function wrap(str, fs, wt, maxW) {
  const lines = []; let line = '';
  for (const ch of str) {
    const test = line + ch;
    if (tw(test, fs, wt) > maxW && line) {
      const sp = line.lastIndexOf(' ');
      if (ch !== ' ' && sp > 0) { lines.push(line.slice(0, sp)); line = line.slice(sp + 1) + ch; }
      else { lines.push(line.trimEnd()); line = ch === ' ' ? '' : ch; }
    } else line = test;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}
function fitLines(str, sizes, wt, maxW, maxLines) {
  for (const fs of sizes) { const l = wrap(str, fs, wt, maxW); if (l.length <= maxLines) return { fs, lines: l }; }
  const fs = sizes[sizes.length - 1]; return { fs, lines: wrap(str, fs, wt, maxW) };
}
function textColorFor(hex) {
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 170 ? '#1d1e22' : '#ffffff';
}

/* ================= 원형 다이얼 ================= */
const R_HUB = 62, R_NUM = 73, R_IN = 84, R_OUT = 155, R_MID = (R_IN + R_OUT) / 2, R_TICK = 163;
const XL_GAP = 12, XL_MAXW = 112;
const r1 = n => Math.round(n * 10) / 10;
function P(r, m) { const a = m / DAY * 2 * Math.PI; return [r * Math.sin(a), -r * Math.cos(a)]; }
function sectorPath(ra, rb, s, d) {
  if (d >= DAY) {
    return `M0 ${-rb}A${rb} ${rb} 0 1 1 0 ${rb}A${rb} ${rb} 0 1 1 0 ${-rb}ZM0 ${-ra}A${ra} ${ra} 0 1 0 0 ${ra}A${ra} ${ra} 0 1 0 0 ${-ra}Z`;
  }
  const e = s + d, L = d > DAY / 2 ? 1 : 0;
  const [x0, y0] = P(rb, s), [x1, y1] = P(rb, e), [x2, y2] = P(ra, e), [x3, y3] = P(ra, s);
  return `M${r1(x0)} ${r1(y0)}A${rb} ${rb} 0 ${L} 1 ${r1(x1)} ${r1(y1)}L${r1(x2)} ${r1(y2)}A${ra} ${ra} 0 ${L} 0 ${r1(x3)} ${r1(y3)}Z`;
}
function minuteAt(x, y) { return mod(Math.round(Math.atan2(x, -y) / (2 * Math.PI) * DAY)); }
function inSector(x, y, s, d) {
  const r = Math.hypot(x, y);
  if (r < R_IN + 3 || r > R_OUT - 3) return false;
  const padM = 2.5 / r * DAY / (2 * Math.PI);           // 경계에서 약 2.5px 여백
  const rel = mod(Math.atan2(x, -y) / (2 * Math.PI) * DAY - s);
  return rel >= padM && rel <= d - padM;
}
function boxFits(cx, cy, w, h, rotDeg, s, d) {
  const c = Math.cos(rotDeg * Math.PI / 180), sn = Math.sin(rotDeg * Math.PI / 180);
  const hw = w / 2 + 1.5, hh = h / 2 + 1;
  for (let i = 0; i <= 6; i++) for (let j = 0; j <= 4; j++) {
    if (i !== 0 && i !== 6 && j !== 0 && j !== 4) continue;    // 테두리 점만 검사
    const lx = -hw + 2 * hw * i / 6, ly = -hh + 2 * hh * j / 4;
    if (!inSector(cx + lx * c - ly * sn, cy + lx * sn + ly * c, s, d)) return false;
  }
  return true;
}
// 칸 내부 라벨 배치 시도: 가로 2줄 → 가로 1줄 → 방사형(회전) 순
function placeInside(it) {
  const s = it.start, d = durOf(it.start, it.end);
  if (d < 8) return null;
  const mid = s + d / 2;
  const title = (it.done ? '✓ ' : '') + it.title;
  const time = `${fmt(it.start)}–${fmtEnd(it.end)}`;
  const radii = [R_MID, R_MID - 10, R_MID + 10, R_MID - 20, R_MID + 20];
  const big = d >= 120 ? [14, 13, 12, 11, 10] : [12, 11, 10];
  for (const fs of big) {
    const fs2 = Math.max(8, fs - 3);
    const w = Math.max(tw(title, fs, 700), tw(time, fs2)), h = fs * 1.15 + fs2 * 1.15;
    for (const r of radii) { const [cx, cy] = P(r, mid); if (boxFits(cx, cy, w, h, 0, s, d)) return { kind: 'h2', cx, cy, fs, fs2, rot: 0, title, time }; }
  }
  for (const fs of [12, 11, 10, 9]) {
    const w = tw(title, fs, 700), h = fs * 1.2;
    for (const r of radii) { const [cx, cy] = P(r, mid); if (boxFits(cx, cy, w, h, 0, s, d)) return { kind: 'h1', cx, cy, fs, rot: 0, title }; }
  }
  // 방사형: 바깥을 향해 읽히도록, 왼쪽 반원은 뒤집기
  let rot = mid / DAY * 360 - 90; if (mod(mid) > DAY / 2) rot += 180;
  for (const fs of [11, 10]) {
    const fs2 = fs - 2.5;
    const w = Math.max(tw(title, fs, 700), tw(time, fs2)), h = fs * 1.15 + fs2 * 1.15;
    const [cx, cy] = P(R_MID, mid);
    if (boxFits(cx, cy, w, h, rot, s, d)) return { kind: 'h2', cx, cy, fs, fs2, rot, title, time };
  }
  for (const fs of [11, 10, 9, 8.5]) {
    const w = tw(title, fs, 700), h = fs * 1.15;
    for (const r of [R_MID, R_MID - 6, R_MID + 6]) { const [cx, cy] = P(r, mid); if (boxFits(cx, cy, w, h, rot, s, d)) return { kind: 'h1', cx, cy, fs, rot, title }; }
  }
  return null;
}

function renderDial() {
  const svg = $('#dial');
  const today = isToday();
  const nm = nowMin();
  const items = sorted();
  const ovIds = new Set();
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++)
    if (overlapMinutes(items[i], items[j]) > 0) { ovIds.add(items[i].id); ovIds.add(items[j].id); }
  const cur = today ? currentItem(nm) : null;

  const out = [];
  out.push(`<defs><pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line class="hatch-line" x1="0" y1="0" x2="0" y2="7"/></pattern></defs>`);
  out.push(`<path class="ring-empty" data-role="empty" fill-rule="evenodd" d="${sectorPath(R_IN, R_OUT, 0, DAY)}"/>`);

  // 일정 조각 (긴 것 먼저 그려서 짧은 일정이 위로 오게)
  const drawOrder = items.slice().sort((a, b) => durOf(b.start, b.end) - durOf(a.start, a.end));
  for (const it of drawOrder) {
    const d = durOf(it.start, it.end); if (!d) continue;
    const c = catOf(it.cat).color;
    const cls = ['slice', ovIds.has(it.id) ? 'overlap' : '', cur && cur.id === it.id ? 'cur' : ''].join(' ');
    const path = sectorPath(R_IN, R_OUT, it.start, d);
    out.push(`<path class="${cls}" data-id="${it.id}" fill="${c}" ${it.done ? 'fill-opacity=".35"' : ''} fill-rule="evenodd" d="${path}"><title>${esc(it.title)} ${fmt(it.start)}–${fmtEnd(it.end)}</title></path>`);
    if (it.done) out.push(`<path d="${path}" fill="url(#hatch)" fill-rule="evenodd" pointer-events="none"/>`);
  }
  if (today) out.push(`<path class="elapsed" d="${sectorPath(R_IN, R_OUT, 0, Math.max(nm, 0.01))}"/>`);
  out.push(`<circle class="ring-edge" r="${R_OUT}"/><circle class="ring-edge" r="${R_IN}"/>`);

  // 눈금
  for (let m = 0; m < DAY; m += 10) {
    const len = m % 60 === 0 ? 8 : m % 30 === 0 ? 5 : 2.6;
    const [x0, y0] = P(R_OUT, m), [x1, y1] = P(R_OUT + len, m);
    out.push(`<line class="tick ${m % 60 === 0 ? 'h' : m % 30 === 0 ? 'hh' : ''}" x1="${r1(x0)}" y1="${r1(y0)}" x2="${r1(x1)}" y2="${r1(y1)}"/>`);
  }
  for (let h = 0; h < 24; h++) {
    const [x, y] = P(R_NUM, h * 60);
    out.push(`<text class="num ${h % 6 === 0 ? 'major' : ''}" x="${r1(x)}" y="${r1(y)}">${h}</text>`);
  }

  // 라벨: 내부 or 외부(지시선)
  const external = [];
  for (const it of items) {
    const d = durOf(it.start, it.end); if (!d) continue;
    const pl = placeInside(it);
    const color = catOf(it.cat).color;
    if (pl) {
      const fill = it.done ? '' : `fill="${textColorFor(color)}"`;
      const tr = `translate(${r1(pl.cx)} ${r1(pl.cy)})${pl.rot ? ` rotate(${r1(pl.rot)})` : ''}`;
      if (pl.kind === 'h2') {
        const h = pl.fs * 1.15 + pl.fs2 * 1.15;
        const y1 = -h / 2 + pl.fs * 0.575, y2 = -h / 2 + pl.fs * 1.15 + pl.fs2 * 0.575;
        out.push(`<text class="in-label ${it.done ? 'done' : ''}" ${fill} transform="${tr}"><tspan class="t" x="0" y="${r1(y1)}" font-size="${pl.fs}">${esc(pl.title)}</tspan><tspan class="s" x="0" y="${r1(y2)}" font-size="${pl.fs2}">${pl.time}</tspan></text>`);
      } else {
        out.push(`<text class="in-label ${it.done ? 'done' : ''}" ${fill} transform="${tr}"><tspan class="t" x="0" y="0" font-size="${pl.fs}">${esc(pl.title)}</tspan></text>`);
      }
    } else {
      const mid = mod(it.start + d / 2);
      const title = (it.done ? '✓ ' : '') + it.title;
      const fit = fitLines(title, [11.5, 10.5, 9.5], 700, XL_MAXW, 2);
      const fsS = 9.5, lh = fit.fs * 1.2;
      const h = fit.lines.length * lh + fsS * 1.25;
      const w = Math.max(...fit.lines.map(l => tw(l, fit.fs, 700)), tw(`${fmt(it.start)}–${fmtEnd(it.end)}`, fsS));
      external.push({ it, mid, side: mid < DAY / 2 ? 1 : -1, fit, fsS, lh, h, w, color, wantY: P(R_TICK + 22, mid)[1] });
    }
  }
  // 겹치지 않도록 좌/우 각각 세로 정렬 + 밀어내기
  let minY = -(R_TICK + 12), maxY = R_TICK + 12, extX = R_TICK + 12;
  const LIM = R_TICK + 70;
  for (const side of [1, -1]) {
    const arr = external.filter(e => e.side === side).sort((a, b) => a.wantY - b.wantY);
    const GAP = 4;
    arr.forEach((e, i) => {
      e.top = e.wantY - e.h / 2;
      if (i) e.top = Math.max(e.top, arr[i - 1].top + arr[i - 1].h + GAP);
    });
    for (let i = arr.length - 1; i >= 0; i--) {          // 아래로 너무 밀렸으면 위로 되돌리기
      const limit = i === arr.length - 1 ? LIM : arr[i + 1].top - GAP;
      if (arr[i].top + arr[i].h > limit) arr[i].top = limit - arr[i].h;
    }
    for (let i = 1; i < arr.length; i++) arr[i].top = Math.max(arr[i].top, arr[i - 1].top + arr[i - 1].h + GAP);
    for (const e of arr) {
      // 원과 겹치지 않는 가장 가까운 x
      const ys = [e.top, e.top + e.h, Math.min(Math.max(0, e.top), e.top + e.h)];
      const R = R_TICK + 4;
      let ext = 0; for (const y of ys) if (Math.abs(y) < R) ext = Math.max(ext, Math.sqrt(R * R - y * y));
      e.x = side * (ext + XL_GAP);
      minY = Math.min(minY, e.top - 4); maxY = Math.max(maxY, e.top + e.h + 4);
      extX = Math.max(extX, Math.abs(e.x) + e.w + 6);
    }
  }
  for (const e of external) {
    const { it, side, fit, fsS, lh, color } = e;
    const anchor = side > 0 ? 'start' : 'end';
    const yFirst = e.top + lh / 2;
    const [px, py] = P(R_OUT - 4, e.mid);
    const [c1x, c1y] = P(R_TICK + 24, e.mid);
    const ex = e.x - side * 3, ey = yFirst;
    const c2x = e.x - side * 22;
    const parts = [`<g class="xlabel ${it.done ? 'done' : ''}" data-id="${it.id}">`,
      `<path class="leader" stroke="${color}" d="M${r1(px)} ${r1(py)}C${r1(c1x)} ${r1(c1y)} ${r1(c2x)} ${r1(ey)} ${r1(ex)} ${r1(ey)}"/>`,
      `<circle cx="${r1(px)}" cy="${r1(py)}" r="2.4" fill="${color}" stroke="var(--card)" stroke-width="1"/>`,
      `<rect x="${r1(side > 0 ? e.x - 2 : e.x - e.w - 2)}" y="${r1(e.top - 1)}" width="${r1(e.w + 4)}" height="${r1(e.h + 2)}" fill="transparent"/>`];
    fit.lines.forEach((l, i) => parts.push(`<text class="t" x="${r1(e.x)}" y="${r1(e.top + lh * i + lh / 2)}" dominant-baseline="central" text-anchor="${anchor}" font-size="${fit.fs}">${esc(l)}</text>`));
    parts.push(`<text class="s" x="${r1(e.x)}" y="${r1(e.top + lh * fit.lines.length + fsS * 0.62)}" dominant-baseline="central" text-anchor="${anchor}" font-size="${fsS}">${fmt(it.start)}–${fmtEnd(it.end)}</text>`);
    parts.push(`<rect x="${r1(side > 0 ? e.x - 7 : e.x + 3)}" y="${r1(yFirst - 3)}" width="4" height="6" rx="2" fill="${color}"/>`);
    parts.push('</g>');
    out.push(parts.join(''));
  }

  // 현재 시각 바늘
  if (today) {
    const [x0, y0] = P(R_HUB, nm), [x1, y1] = P(R_TICK + 4, nm);
    out.push(`<line class="needle" x1="${r1(x0)}" y1="${r1(y0)}" x2="${r1(x1)}" y2="${r1(y1)}"/><circle class="needle-dot" cx="${r1(x1)}" cy="${r1(y1)}" r="3.6"/>`);
  }
  // 중앙 허브
  out.push(`<circle class="hub" data-role="hub" r="${R_HUB}"/>`);
  out.push(hubText(today, nm, cur));

  svg.innerHTML = out.join('');
  const X = Math.max(extX, R_TICK + 12);
  svg.setAttribute('viewBox', `${r1(-X)} ${r1(minY)} ${r1(2 * X)} ${r1(maxY - minY)}`);
}

function hubText(today, nm, cur) {
  const T = (y, cls, txt, extra = '') => `<text class="hub-text ${cls}" x="0" y="${y}" ${extra}>${esc(txt)}</text>`;
  const o = [];
  if (today) {
    o.push(T(-33, 'hub-small', '지금'));
    o.push(T(-14, 'hub-time', fmt(nm)));
    if (cur) {
      const c = catOf(cur.cat).color;
      const fit = fitLines(cur.title, [11, 10, 9], 700, 96, 2);
      const base = fit.lines.length > 1 ? 7 : 11;
      fit.lines.forEach((l, i) => o.push(T(base + i * fit.fs * 1.15, 'hub-title', l, `fill="${c}" font-size="${fit.fs}"`)));
      const left = mod(cur.end - nm) || DAY;
      o.push(T(fit.lines.length > 1 ? 37 : 31, 'hub-small', `${fmtDur(left)} 남음`));
    } else {
      o.push(T(9, 'hub-title', '빈 시간', 'fill="var(--muted)"'));
      const next = sorted().filter(it => !it.done).map(it => ({ it, wait: mod(it.start - nm) })).sort((a, b) => a.wait - b.wait)[0];
      if (next) {
        const fit = fitLines(`다음: ${next.it.title}`, [9, 8.5], 400, 98, 1);
        o.push(T(26, 'hub-small', fit.lines[0], `font-size="${fit.fs}"`));
        o.push(T(38, 'hub-small', `${fmt(next.it.start)} (${fmtDur(next.wait)} 후)`));
      }
    }
  } else {
    const d = dateOf(curKey);
    const diff = dayDiff(todayKey(), curKey);
    o.push(T(-24, 'hub-small', diff === 1 ? '내일' : diff === -1 ? '어제' : diff > 0 ? `${diff}일 후` : `${-diff}일 전`));
    o.push(T(-4, 'hub-date', `${d.getMonth() + 1}/${d.getDate()} (${WD[d.getDay()]})`));
    const planned = DAY - gaps(day.items).reduce((a, g) => a + g.dur, 0);
    o.push(T(18, 'hub-small', `일정 ${day.items.length}개`));
    o.push(T(31, 'hub-small', `계획 ${day.items.length ? fmtDur(planned) : '없음'}`));
  }
  return o.join('');
}

/* ================= 헤더 / 리스트 / 요약 / 할 일 ================= */
function relLabel(k) {
  const diff = dayDiff(todayKey(), k);
  return diff === 0 ? '오늘' : diff === -1 ? '어제' : diff === 1 ? '내일' : diff > 0 ? `${diff}일 후` : `${-diff}일 전`;
}
function renderHeader() {
  const d = dateOf(curKey);
  $('#dateLabel').textContent = `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${WD[d.getDay()]})`;
  const rb = $('#relBadge'); rb.textContent = relLabel(curKey); rb.className = 'rel' + (isToday() ? ' today' : '');
  $('#datePick').value = curKey;
  const diff = dayDiff(todayKey(), curKey);
  document.querySelectorAll('.seg button').forEach(b => b.classList.toggle('on', Number(b.dataset.jump) === diff));
  const we = isWeekend(curKey);
  document.querySelectorAll('[data-tpl]').forEach(b => b.classList.toggle('suggest', !day.items.length && (b.dataset.tpl === 'weekend') === we));
  $('#copyPrev').textContent = `⧉ ${relLabel(addDays(curKey, -1)) === '어제' ? '어제' : '전날'} 일정 복사`;
}
function renderProgress() { $('#emptyHint').hidden = !!day.items.length; }
function renderOverlap() {
  const items = sorted();
  // 겹침 배너
  const pairs = [];
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const m = overlapMinutes(items[i], items[j]); if (m) pairs.push(`‘${items[i].title}’ ↔ ‘${items[j].title}’ (${fmtDur(m)})`);
  }
  const bn = $('#overlapBanner');
  bn.hidden = !pairs.length;
  if (pairs.length) bn.innerHTML = `⚠️ 시간이 겹치는 일정이 있어요<br>${pairs.map(esc).join('<br>')}`;
}
function renderSummary() {
  const sums = new Map();
  for (const it of day.items) sums.set(it.cat, (sums.get(it.cat) || 0) + durOf(it.start, it.end));
  const free = day.items.length ? gaps(day.items).reduce((a, g) => a + g.dur, 0) : DAY;
  const rows = CATS.filter(c => sums.get(c.id)).map(c => ({ name: c.name, color: c.color, m: sums.get(c.id) })).sort((a, b) => b.m - a.m);
  if (free) rows.push({ name: '미계획', color: 'var(--ring-line)', m: free });
  const totalBar = Math.max(DAY, rows.reduce((a, r) => a + r.m, 0));
  $('#stack').innerHTML = rows.map(r => `<i style="width:${r.m / totalBar * 100}%;background:${r.color}" title="${esc(r.name)}"></i>`).join('');
  $('#sumList').innerHTML = rows.map(r => `<li class="sum-row"><span class="dot" style="background:${r.color}"></span><span>${esc(r.name)}</span><span class="h">${fmtDur(r.m)}</span><span class="p">${(r.m / DAY * 100).toFixed(1)}%</span>
    <span class="mini"><i style="width:${Math.min(100, r.m / DAY * 100)}%;background:${r.color}"></i></span></li>`).join('');
}
function renderTodos() {
  const rel = relLabel(curKey);
  const d = dateOf(curKey);
  $('#todoTitle').textContent = ['오늘', '어제', '내일'].includes(rel) ? `${rel} 해야 할 일` : `${d.getMonth() + 1}/${d.getDate()} 해야 할 일`;
  const live = day.todos.filter(t => !t.carried);
  const n = live.length, nd = live.filter(t => t.done).length;
  $('#todoCount').textContent = n ? `${nd}/${n}` : '';
  $('#todoList').innerHTML = day.todos.length ? day.todos.map(t => {
    let tag = '';
    if (t.carried) tag = `<em class="tag out">→ ${shortDate(t.carried)}로 넘김</em>`;
    else if (t.from) { const days = dayDiff(t.from, curKey); tag = `<em class="tag in">${shortDate(t.from)}에서 넘어옴${days > 1 ? ` · ${days}일째` : ''}</em>`; }
    return `<li class="todo ${t.done ? 'done' : ''} ${t.carried ? 'carried' : ''}">
      <input type="checkbox" data-todo="${t.id}" ${t.done ? 'checked' : ''} ${t.carried ? 'disabled' : ''} aria-label="완료">
      <span>${esc(t.text)}${tag}</span><button class="del" data-tdel="${t.id}" aria-label="삭제">×</button></li>`;
  }).join('') : '<li class="todo-empty">아직 할 일이 없어요</li>';
}
function render() { renderHeader(); renderDial(); renderProgress(); renderOverlap(); renderSummary(); renderTodos(); }

/* ================= 편집 시트 ================= */
let draft = null;
const sheet = $('#sheet');
function openSheet(it, preset) {
  if (it) draft = { id: it.id, title: it.title, cat: it.cat, start: it.start, end: it.end, alarm: it.alarm !== false };
  else draft = Object.assign({ id: null, title: '', cat: 'work', start: 9 * 60, end: 10 * 60, alarm: true }, preset || {});
  const d = durOf(draft.start, draft.end);
  draft.split = mod(draft.start + Math.max(1, Math.round(d / 2 / 5) * 5));
  $('#sheetTitle').textContent = it ? '일정 편집' : '새 일정';
  $('#fTitle').value = draft.title;
  $('#fAlarm').checked = draft.alarm;
  $('#btnDelete').hidden = !it;
  $('#splitSec').hidden = !it;
  $('#fCats').innerHTML = CATS.map(c => `<button type="button" data-cat="${c.id}"><i style="background:${c.color}"></i>${c.name}</button>`).join('');
  syncSheet();
  sheet.hidden = false;
  if (!it) setTimeout(() => $('#fTitle').focus(), 250);
}
function closeSheets() { sheet.hidden = true; $('#settings').hidden = true; $('#notes').hidden = true; draft = null; }
function syncSheet() {
  $('#fStart').value = fmt(draft.start);
  $('#fEnd').value = fmt(draft.end);
  $('#fSplit').value = fmt(draft.split);
  document.querySelectorAll('#fCats button').forEach(b => b.classList.toggle('on', b.dataset.cat === draft.cat));
  const d = durOf(draft.start, draft.end);
  const info = [];
  if (!d) info.push('<span class="err">시작과 종료 시각이 같아요</span>');
  else {
    info.push(`소요 <b>${fmtDur(d)}</b>`);
    if (draft.end !== 0 && draft.end < draft.start) info.push('자정을 넘어가는 일정');
    if (draft.end === 0) info.push('종료 24:00(자정)');
    const ov = overlapsOf(draft, day.items);
    if (ov.length) info.push(`<span class="warn">⚠️ 겹침: ${ov.map(o => esc(`${o.title} ${fmt(o.start)}–${fmtEnd(o.end)}`)).join(', ')}</span>`);
  }
  $('#fInfo').innerHTML = info.join(' · ');
  const rel = mod(draft.split - draft.start);
  const okSplit = d > 1 && rel > 0 && rel < d;
  $('#btnSplit').disabled = !okSplit;
  $('#splitHint').innerHTML = okSplit
    ? `앞: ${fmt(draft.start)}–${fmt(draft.split)} (${fmtDur(rel)}) / 뒤: ${fmt(draft.split)}–${fmtEnd(draft.end)} (${fmtDur(d - rel)})`
    : '<span style="color:var(--danger)">나누는 시각은 시작과 종료 사이여야 해요</span>';
}
function readDraft() { draft.title = $('#fTitle').value.trim(); draft.alarm = $('#fAlarm').checked; }
function saveDraft() {
  readDraft();
  if (!durOf(draft.start, draft.end)) { toast('시작과 종료 시각이 같을 수 없어요'); return false; }
  const title = draft.title || catOf(draft.cat).name;
  if (draft.id) {
    const it = day.items.find(i => i.id === draft.id);
    if (it) {
      if (it.start !== draft.start) clearFired(it.id);
      Object.assign(it, { title, cat: draft.cat, start: draft.start, end: draft.end, alarm: draft.alarm });
    }
  } else {
    day.items.push({ id: uid(), title, cat: draft.cat, start: draft.start, end: draft.end, done: false, alarm: draft.alarm });
  }
  const ov = overlapsOf(draft, day.items).length;
  commit();
  if (ov) toast('저장했어요 · 겹치는 일정이 있어요 ⚠️');
  return true;
}

sheet.addEventListener('click', e => {
  const t = e.target.closest('button,[data-close]'); if (!t) return;
  if (t.hasAttribute('data-close')) { closeSheets(); return; }
  if (t.dataset.cat) { draft.cat = t.dataset.cat; syncSheet(); return; }
  if (t.dataset.adj) {
    const [field, n] = t.dataset.adj.split(':');
    draft[field] = mod(draft[field] + Number(n));
    syncSheet(); return;
  }
});
for (const [id, field] of [['#fStart', 'start'], ['#fEnd', 'end'], ['#fSplit', 'split']]) {
  $(id).addEventListener('change', e => { const v = parseT(e.target.value); if (v != null) { draft[field] = v; syncSheet(); } });
  $(id).addEventListener('input', e => { const v = parseT(e.target.value); if (v != null) { draft[field] = v; syncSheet(); } });
}
$('#btnSave').addEventListener('click', () => { if (saveDraft()) closeSheets(); });
$('#fTitle').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (saveDraft()) closeSheets(); } });
$('#btnDelete').addEventListener('click', () => {
  const it = day.items.find(i => i.id === draft.id);
  if (!it || !confirm(`‘${it.title}’ 일정을 삭제할까요?`)) return;
  day.items = day.items.filter(i => i.id !== draft.id);
  closeSheets(); commit(); toast('삭제했어요');
});
$('#btnSplit').addEventListener('click', () => {
  readDraft();
  const d = durOf(draft.start, draft.end), rel = mod(draft.split - draft.start);
  if (!(rel > 0 && rel < d)) return;
  const it = day.items.find(i => i.id === draft.id); if (!it) return;
  const title = draft.title || it.title;
  Object.assign(it, { title, cat: draft.cat, start: draft.start, end: draft.split, alarm: draft.alarm });
  const b = { id: uid(), title, cat: draft.cat, start: draft.split, end: draft.end, done: false, alarm: draft.alarm };
  day.items.push(b);
  commit();
  toast(`✂️ ${fmt(draft.split)} 기준으로 나눴어요. 뒤쪽 조각을 편집하세요`);
  openSheet(b);
});

/* ================= 이벤트: 다이얼 / 리스트 ================= */
function openNewAt(start, gapEnd) {
  let end = mod(start + 60);
  if (gapEnd != null) { const room = mod(gapEnd - start) || DAY; if (room < 60) end = gapEnd; }
  openSheet(null, { start, end });
}
function gapAt(m) { return gaps(day.items).find(g => mod(m - g.start) < g.dur); }
$('#dial').addEventListener('click', e => {
  const t = e.target.closest('[data-id],[data-role]'); if (!t) return;
  if (t.dataset.id) { const it = day.items.find(i => i.id === t.dataset.id); if (it) openSheet(it); return; }
  if (t.dataset.role === 'hub') {
    const s = isToday() ? Math.ceil(nowMin() / 5) * 5 % DAY : 9 * 60; const g = gapAt(s); openNewAt(s, g ? g.end : null); return;
  }
  if (t.dataset.role === 'empty') {
    const svg = $('#dial'); const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    let m = Math.floor(minuteAt(p.x, p.y) / 10) * 10;
    const g = gapAt(m);
    if (g && mod(m - g.start) < 10) m = g.start;
    openNewAt(m, g ? g.end : null);
  }
});
$('#fab').addEventListener('click', () => {
  const items = sorted();
  let s = isToday() ? Math.ceil(nowMin() / 5) * 5 % DAY : 9 * 60;
  const g = gapAt(s) || gaps(items)[0];
  if (g && !gapAt(s)) s = g.start;
  openNewAt(s, g ? g.end : null);
});

/* 할 일 */
$('#todoForm').addEventListener('submit', e => {
  e.preventDefault();
  const v = $('#todoInput').value.trim(); if (!v) return;
  day.todos.push({ id: uid(), text: v, done: false });
  $('#todoInput').value = ''; commit();
});
$('#todoList').addEventListener('click', e => {
  const cb = e.target.closest('[data-todo]');
  if (cb) { const t = day.todos.find(x => x.id === cb.dataset.todo); if (t) { t.done = cb.checked; commit(); } return; }
  const del = e.target.closest('[data-tdel]');
  if (del) { day.todos = day.todos.filter(x => x.id !== del.dataset.tdel); commit(); }
});

/* 날짜 이동 */
$('#prevDay').addEventListener('click', () => setDate(addDays(curKey, -1)));
$('#nextDay').addEventListener('click', () => setDate(addDays(curKey, 1)));
document.querySelectorAll('.seg button').forEach(b => b.addEventListener('click', () => setDate(addDays(todayKey(), Number(b.dataset.jump)))));
$('#datePick').addEventListener('change', e => { if (e.target.value) setDate(e.target.value); });
$('.date-title').addEventListener('click', () => { const p = $('#datePick'); if (p.showPicker) try { p.showPicker(); } catch {} });
// 좌우 스와이프로 날짜 이동 (다이얼 위)
(() => {
  let sx = 0, sy = 0, st = 0;
  const el = $('.dial-card');
  el.addEventListener('touchstart', e => { const t = e.touches[0]; sx = t.clientX; sy = t.clientY; st = Date.now(); }, { passive: true });
  el.addEventListener('touchend', e => {
    const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
    if (Date.now() - st < 500 && Math.abs(dx) > 70 && Math.abs(dy) < 40) setDate(addDays(curKey, dx < 0 ? 1 : -1));
  }, { passive: true });
})();

/* 기본틀 / 복사 */
function replaceItems(newItems, msg) {
  if (day.items.length && !confirm('지금 날짜의 일정을 모두 바꿀까요?\n(할 일 목록은 유지됩니다)')) return;
  day.items = newItems; commit(); toast(msg);
}
function saveTemplate(kind) {
  LS.set('tpl:' + kind, sorted().map(({ start, end, title, cat, alarm }) => ({ start, end, title, cat, alarm })));
  toast(`${TPL_NAME[kind]} 기본틀로 저장했어요`);
}
document.querySelectorAll('[data-tpl]').forEach(b => b.addEventListener('click', () => {
  const kind = b.dataset.tpl, tpl = getTemplate(kind);
  if (!tpl.length) {
    if (day.items.length) { if (confirm(`아직 ${TPL_NAME[kind]} 기본틀이 없어요.\n지금 이 날의 일정을 ${TPL_NAME[kind]} 기본틀로 저장할까요?`)) saveTemplate(kind); }
    else toast(`${TPL_NAME[kind]} 기본틀이 비어 있어요. 일정을 만든 뒤 저장해 주세요`);
    return;
  }
  replaceItems(instantiate(tpl), `${TPL_NAME[kind]} 기본틀을 불러왔어요`);
}));
$('#copyPrev').addEventListener('click', () => {
  const prev = getDay(addDays(curKey, -1));
  if (!prev.items.length) { toast('전날 일정이 없어요'); return; }
  replaceItems(instantiate(prev.items), '전날 일정을 복사했어요');
});
$('#clearDay').addEventListener('click', () => {
  if (!day.items.length) { toast('지울 일정이 없어요'); return; }
  if (!confirm('이 날의 일정을 모두 지울까요?')) return;
  day.items = []; commit(); toast('비웠어요');
});

/* ================= 설정 ================= */
const setSheet = $('#settings');
let deferredInstall = null;
function openSettings() {
  $('#sAlarms').checked = settings.alarms;
  $('#sLead').value = String(settings.lead);
  $('#sEndAlarm').checked = settings.endAlarm;
  $('#sHourly').checked = settings.hourly;
  $('#sSound').checked = settings.sound;
  $('#sVibrate').checked = settings.vibrate;
  updatePermState();
  updateInstallHint();
  setSheet.hidden = false;
}
$('#openSettings').addEventListener('click', openSettings);
setSheet.addEventListener('click', e => { if (e.target.closest('[data-close]')) closeSheets(); });
for (const [id, key] of [['#sAlarms', 'alarms'], ['#sEndAlarm', 'endAlarm'], ['#sHourly', 'hourly'], ['#sSound', 'sound'], ['#sVibrate', 'vibrate']]) {
  $(id).addEventListener('change', e => {
    settings[key] = e.target.checked; saveSettings();
    if (key === 'alarms' && e.target.checked) { unlockAudio(); requestPerm(); markPastAsFired(); }
  });
}
$('#sLead').addEventListener('change', e => { settings.lead = Number(e.target.value); saveSettings(); markPastAsFired(); });
function updatePermState() {
  const el = $('#permState');
  if (!('Notification' in window)) {
    el.textContent = isIOS() && !isStandalone()
      ? '아이폰/아이패드는 홈 화면에 추가한 뒤 앱으로 열어야 시스템 알림을 받을 수 있어요. (지금은 앱 안 팝업+소리로 알려줘요)'
      : '이 브라우저는 시스템 알림을 지원하지 않아요. 앱 안 팝업과 소리로 알려줘요.';
    $('#btnPerm').disabled = true; return;
  }
  const p = Notification.permission;
  el.textContent = p === 'granted' ? '✅ 시스템 알림 허용됨' : p === 'denied' ? '⛔ 알림이 차단되어 있어요. 브라우저/기기 설정에서 허용해 주세요.' : '알림 권한을 아직 허용하지 않았어요.';
  $('#btnPerm').disabled = p === 'granted';
}
async function requestPerm() {
  if (!('Notification' in window)) { updatePermState(); return; }
  try { await Notification.requestPermission(); } catch {}
  updatePermState();
}
$('#btnPerm').addEventListener('click', () => { unlockAudio(); requestPerm(); });
$('#btnTest').addEventListener('click', () => { unlockAudio(); fireAlarm('알림 테스트', '이렇게 알려드려요 🔔', 'test-' + Date.now()); });

document.querySelectorAll('[data-savetpl]').forEach(b => b.addEventListener('click', () => {
  if (!day.items.length) { toast('저장할 일정이 없어요'); return; }
  const kind = b.dataset.savetpl;
  if (getTemplate(kind).length && !confirm(`기존 ${TPL_NAME[kind]} 기본틀을 지금 일정으로 바꿀까요?`)) return;
  saveTemplate(kind);
}));
$('#btnResetTpl').addEventListener('click', () => {
  if (!confirm('저장해 둔 평일·주말 기본틀을 모두 지울까요?')) return;
  LS.del('tpl:weekday'); LS.del('tpl:weekend'); toast('기본틀을 지웠어요');
});

/* 백업 */
function download(name, text, type) {
  const blob = new Blob([text], { type });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
$('#btnExport').addEventListener('click', () => {
  const data = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(PFX)) data[k] = localStorage.getItem(k); }
  download(`원형계획표-백업-${todayKey()}.json`, JSON.stringify({ app: 'circle-planner', v: 1, data }, null, 1), 'application/json');
});
$('#fileImport').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    if (j.app !== 'circle-planner' || !j.data) throw new Error();
    if (!confirm('백업을 불러오면 같은 날짜의 데이터는 덮어씁니다. 계속할까요?')) return;
    for (const [k, v] of Object.entries(j.data)) if (k.startsWith(PFX)) localStorage.setItem(k, v);
    Object.assign(settings, LS.get('settings', {}));
    setDate(curKey); toast('백업을 불러왔어요');
  } catch { toast('올바른 백업 파일이 아니에요'); }
  e.target.value = '';
});

/* 캘린더(.ics) 내보내기 — 앱이 꺼져 있어도 기기 캘린더가 알람을 울려줌 */
$('#btnIcs').addEventListener('click', async () => {
  if (!day.items.length) { toast('내보낼 일정이 없어요'); return; }
  const d0 = curKey.replace(/-/g, '');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const dt = (k, m) => { const kk = addDays(k, Math.floor(m / DAY)).replace(/-/g, ''); const mm = mod(m); return `${kk}T${pad(Math.floor(mm / 60))}${pad(mm % 60)}00`; };
  const icsEsc = s => String(s).replace(/[\\;,]/g, c => '\\' + c).replace(/\n/g, '\\n');
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CirclePlanner//KO', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const it of sorted()) {
    const d = durOf(it.start, it.end); if (!d) continue;
    L.push('BEGIN:VEVENT', `UID:${it.id}-${d0}@circle-planner`, `DTSTAMP:${stamp}`,
      `DTSTART:${dt(curKey, it.start)}`, `DTEND:${dt(curKey, it.start + d)}`,
      `SUMMARY:${icsEsc(it.title)}`, `CATEGORIES:${icsEsc(catOf(it.cat).name)}`);
    if (it.alarm !== false) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc(it.title)}`, `TRIGGER:-PT${settings.lead}M`, 'END:VALARM');
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  const text = L.join('\r\n');
  const name = `계획표-${curKey}.ics`;
  try {
    const file = new File([text], name, { type: 'text/calendar' });
    if (navigator.canShare && navigator.canShare({ files: [file] }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
      await navigator.share({ files: [file], title: name }); return;
    }
  } catch (err) { if (err && err.name === 'AbortError') return; }
  download(name, text, 'text/calendar');
  toast('파일을 열어 캘린더에 추가하세요');
});

/* 설치(홈 화면) */
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; updateInstallHint(); });
window.addEventListener('appinstalled', () => { deferredInstall = null; updateInstallHint(); toast('홈 화면에 추가됐어요 🎉'); });
function updateInstallHint() {
  const h = $('#installHint'), btn = $('#btnInstall');
  btn.hidden = !deferredInstall;
  if (isStandalone()) h.textContent = '✅ 앱으로 실행 중이에요.';
  else if (isIOS()) h.innerHTML = 'Safari 하단(또는 상단)의 <b>공유 버튼 ⬆︎</b> → <b>홈 화면에 추가</b>를 누르세요. 추가한 아이콘으로 열면 전체 화면 앱처럼 동작하고 알림도 받을 수 있어요(iOS 16.4 이상).';
  else if (deferredInstall) h.textContent = '아래 버튼을 누르면 홈 화면에 앱 아이콘이 생겨요.';
  else h.innerHTML = '브라우저 메뉴(⋮)에서 <b>홈 화면에 추가</b> 또는 <b>앱 설치</b>를 선택하세요.';
}
$('#btnInstall').addEventListener('click', async () => {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  try { await deferredInstall.userChoice; } catch {}
  deferredInstall = null; updateInstallHint();
});

/* ================= 알림 엔진 ================= */
let actx = null;
function unlockAudio() {
  try {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
  } catch {}
}
document.addEventListener('pointerdown', unlockAudio, { passive: true });
function beep() {
  if (!actx || !settings.sound) return;
  const t = actx.currentTime;
  [0, 0.32, 0.64, 1.3, 1.62, 1.94].forEach((dt, i) => {
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = 'sine'; o.frequency.value = i % 3 === 2 ? 1175 : 880;
    g.gain.setValueAtTime(0.0001, t + dt);
    g.gain.exponentialRampToValueAtTime(0.35, t + dt + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.26);
    o.connect(g); g.connect(actx.destination); o.start(t + dt); o.stop(t + dt + 0.3);
  });
}
async function systemNotify(title, body, tag) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return false;
  const opts = { body, tag, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', vibrate: settings.vibrate ? [200, 100, 200, 100, 400] : undefined, renotify: true, requireInteraction: false };
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
    if (reg) { await reg.showNotification(title, opts); return true; }
    new Notification(title, opts); return true;
  } catch { return false; }
}
function fireAlarm(title, body, tag) {
  beep();
  if (settings.vibrate && navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 400]);
  systemNotify(title, body, tag);
  if (document.visibilityState === 'visible') {
    $('#alarmText').textContent = title; $('#alarmSub').textContent = body; $('#alarmPop').hidden = false;
  }
}
$('#alarmOk').addEventListener('click', () => { $('#alarmPop').hidden = true; });

const firedKey = k => 'fired:' + k;
function clearFired(id) {
  const k = todayKey(); const f = LS.get(firedKey(k), {});
  for (const x of Object.keys(f)) if (x.startsWith(id)) delete f[x];
  LS.set(firedKey(k), f);
}
function alarmEvents(key, d) {
  const ev = [];
  for (const it of d.items) {
    if (it.alarm === false || it.done || !durOf(it.start, it.end)) continue;
    ev.push({ id: `${it.id}@s${it.start}-${settings.lead}`, at: mod(it.start - settings.lead),
      title: settings.lead ? `${settings.lead}분 후 ‘${it.title}’` : `‘${it.title}’ 시작`,
      body: `${fmt(it.start)}–${fmtEnd(it.end)} · ${fmtDur(durOf(it.start, it.end))}` });
    if (settings.endAlarm) ev.push({ id: `${it.id}@e${it.end}`, at: it.end, title: `‘${it.title}’ 종료`, body: `${fmtEnd(it.end)} · 다음 일정을 확인하세요` });
  }
  if (settings.hourly) for (let h = 0; h < 24; h++) ev.push({ id: `hour@${h}`, at: h * 60, title: `${h}시 정각`, body: '지금 계획대로 가고 있나요?' });
  return ev;
}
// 알림을 켰을 때 이미 지난 알림이 한꺼번에 울리지 않도록 표시
function markPastAsFired() {
  const k = todayKey(), nm = nowMin(), f = LS.get(firedKey(k), {});
  for (const e of alarmEvents(k, getDay(k))) if (e.at < nm) f[e.id] = 1;
  LS.set(firedKey(k), f);
}
let lastTickMin = -1;
function alarmTick() {
  const k = todayKey();
  if (!settings.alarms) return;
  const nm = nowMin();
  const d = k === curKey ? day : getDay(k);
  const f = LS.get(firedKey(k), {});
  let changed = false;
  for (const e of alarmEvents(k, d)) {
    if (f[e.id]) continue;
    const late = nm - e.at;                      // 0~2분 이내 지연까지 허용
    if (late >= 0 && late <= 2) { f[e.id] = 1; changed = true; fireAlarm(e.title, e.body, e.id); }
  }
  if (changed) LS.set(firedKey(k), f);
}
function tick() {
  const tk = todayKey();
  if (tk !== lastToday) {                        // 자정이 지나면 '오늘'을 따라감
    const wasToday = curKey === lastToday; lastToday = tk;
    // 오래된 알림 기록 정리
    for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.startsWith(PFX + 'fired:') && k !== PFX + firedKey(tk)) localStorage.removeItem(k); }
    const n = rollTodos();
    if (wasToday) { setDate(tk); if (n) toast(`못 한 할 일 ${n}개를 오늘로 옮겼어요`); return; }
    if (curKey === addDays(tk, -1)) setDate(curKey);
  }
  const nm = nowMin();
  if (nm !== lastTickMin) { lastTickMin = nm; if (isToday()) renderDial(); }
  alarmTick();
}
setInterval(tick, 5000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { lastTickMin = -1; tick(); } });

/* ================= 토스트 & ESC ================= */
let toastT;
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2200);
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeSheets(); $('#alarmPop').hidden = true; if (document.body.classList.contains('focus') && !fsElement()) exitFocus(); } });

/* ================= 앱 수정사항 메모 ================= */
$('#openNotes').addEventListener('click', () => {
  $('#settings').hidden = true;
  $('#notesText').value = LS.get('notes', '');
  $('#notes').hidden = false;
});
$('#notesText').addEventListener('input', e => LS.set('notes', e.target.value));
$('#notes').addEventListener('click', e => { if (e.target.closest('[data-close]')) closeSheets(); });
$('#notesCopy').addEventListener('click', async () => {
  const v = $('#notesText').value; if (!v.trim()) { toast('적힌 내용이 없어요'); return; }
  try { await navigator.clipboard.writeText(v); toast('복사했어요'); }
  catch { $('#notesText').select(); document.execCommand('copy'); toast('복사했어요'); }
});

/* ================= 전체화면(집중) 모드 ================= */
let wakeLock = null;
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement;
async function keepAwake() {
  try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch {}
}
async function enterFocus() {
  closeSheets();
  document.body.classList.add('focus');
  window.scrollTo(0, 0);
  const el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (req) { try { await req.call(el, { navigationUI: 'hide' }); } catch {} }
  keepAwake();
  renderDial();
}
function exitFocus() {
  document.body.classList.remove('focus');
  if (fsElement()) { try { const r = (document.exitFullscreen || document.webkitExitFullscreen).call(document); if (r && r.catch) r.catch(() => {}); } catch {} }
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  renderDial();
}
$('#fsBtn').addEventListener('click', enterFocus);
$('#fsExit').addEventListener('click', exitFocus);
for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) {
  document.addEventListener(ev, () => { if (!fsElement() && document.body.classList.contains('focus') && (document.fullscreenEnabled || document.webkitFullscreenEnabled)) exitFocus(); });
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && document.body.classList.contains('focus')) keepAwake(); });

/* ================= 시작 ================= */
render();
if (rolledOnStart && isToday()) toast(`못 한 할 일 ${rolledOnStart}개를 오늘로 옮겼어요`);
lastTickMin = nowMin();
if (settings.alarms) markPastAsFiredOnce();
function markPastAsFiredOnce() {              // 앱을 다시 열었을 때 2분 넘게 지난 알림은 건너뜀
  const k = todayKey(), nm = nowMin(), f = LS.get(firedKey(k), {});
  for (const e of alarmEvents(k, getDay(k))) if (nm - e.at > 2) f[e.id] = 1;
  LS.set(firedKey(k), f);
}
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
window.__cp = { getDay, setDate, render };   // 디버그용
})();
