/* NAS 인플루언서 폴더 -> 이 저장소(사진 + index.json) 동기화.
 *
 * 하는 일:
 *   1. \\192.168.10.33\마케팅팀\8. 인플루언서\2025, \2026 아래에서 사진이 바로 들어 있는 폴더를 찾는다.
 *      그런 폴더 하나 = 게시물 하나.
 *   2. 폴더 경로에서 성별, 카테고리, 품번, 제품명, 날짜, 인스타 계정을 읽는다.
 *   3. 새로 생기거나 바뀐 폴더의 사진만 긴 변 640px webp 로 줄여 img/{id}/ 에 둔다.
 *      NAS 에서 없어진 폴더는 여기서도 지운다.
 *   4. index.json 을 다시 쓰고, git commit + push 한다(사진이 많으면 여러 번 나눠서).
 *
 * 화면(EGI 대시보드 gi-content.html)은 GitHub Pages 주소로 index.json 과 사진을 읽는다.
 *   https://egi-ai.github.io/egi-influencer-content/index.json
 *
 * 쓰는 법 (이 저장소 맨 위에서):
 *   node tools/sync-nas.mjs              전체 동기화 + push
 *   node tools/sync-nas.mjs --dry        무엇이 바뀌는지만 보여 준다
 *   node tools/sync-nas.mjs --limit 20   새 게시물 20개까지만(시험용)
 *   node tools/sync-nas.mjs --no-push    커밋만 하고 push 하지 않는다
 *
 * 매일 한 번 윈도우 작업 스케줄러가 tools/run-sync.cmd 로 부른다.
 * 기록은 logs/sync.log (저장소에는 올리지 않는다).
 */
import { readdir, stat, mkdir, rm, readFile, writeFile, appendFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const NAS = '\\\\192.168.10.33\\마케팅팀\\8. 인플루언서';
const YEARS = ['2025', '2026'];
const IMG_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const MAX_SIDE = 640;
const QUALITY = 62;
const BATCH_POSTS = 150;            // 이만큼 바뀔 때마다 commit + push
const STATE = join(REPO, 'state.json');
const INDEX = join(REPO, 'index.json');
const LOG = join(REPO, 'logs', 'sync.log');

const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const NO_PUSH = args.includes('--no-push');
const LIMIT = args.includes('--limit') ? Number(args[args.indexOf('--limit') + 1]) : Infinity;

async function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(line);
  await mkdir(dirname(LOG), { recursive: true });
  await appendFile(LOG, line + '\n');
}

function git(...a) {
  return execFileSync('git', a, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/* ---------- 1. NAS 훑기 ---------- */

// 사진이 바로 들어 있는 폴더를 모두 찾는다. { rel, files:[{name,size,mtime}] }
async function scan(dir, rel, out) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); }
  catch (e) { await log(`읽기 실패(건너뜀): ${rel} ${e.code || e.message}`); return; }
  const files = [];
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name === 'Thumbs.db' || e.name.startsWith('@')) continue;
    const full = join(dir, e.name);
    // 'xxx_files' 는 웹페이지를 통째 저장할 때 생기는 부속 폴더(광고·아이콘 그림). 게시물이 아니다.
    if (e.isDirectory() && /_files$/i.test(e.name)) continue;
    if (e.isDirectory()) await scan(full, rel ? `${rel}/${e.name}` : e.name, out);
    else if (e.isFile() && IMG_EXT.has(extname(e.name).toLowerCase())) {
      const s = await stat(full);
      files.push({ name: e.name, size: s.size, mtime: Math.floor(s.mtimeMs) });
    }
  }
  if (files.length) {
    files.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
    out.push({ rel, files });
  }
}

/* ---------- 2. 경로 읽기 ---------- */

const CODE_RE = /^([A-Z]{2,4}\d[A-Z0-9]{4,12})(?:[\s_]+(.+))?$/;
const SEASON_RE = /^\d{2}\s?(FW|SS)$/i;

function ymd(s) {                     // 'yymmdd' -> 'YYYY-MM-DD' (말이 안 되면 '')
  const m = /^(\d{2})(\d{2})(\d{2})$/.exec(s);
  if (!m) return '';
  const mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
  return `20${m[1]}-${m[2]}-${m[3]}`;
}

function parse(rel, files) {
  const parts = rel.split('/');
  const year = parts[0];
  const p = parts.slice(1);
  const out = { year, gender: '', group: '', sub: '', season: '', code: '', name: '', who: '', account: '', date: '' };

  if (/^(WOMEN|MEN)$/i.test(p[0])) {         // 2026: WOMEN/상의/셔츠/26 SS/CODE 이름/계정
    out.gender = p[0].toUpperCase();
    out.group = p[1] || '';
    out.sub = p[2] && !CODE_RE.test(p[2]) && !SEASON_RE.test(p[2]) ? p[2] : '';
  } else {                                    // 2025: '1. 아우터/...' 또는 '오프라인 매장 방문/...'
    out.group = (p[0] || '').replace(/^\d+\.\s*/, '');
    out.sub = p[1] && !CODE_RE.test(p[1]) ? p[1] : '';
  }

  let codeIdx = -1;
  p.forEach((s, i) => {
    if (SEASON_RE.test(s)) out.season = s.replace(/\s/, ' ').toUpperCase();
    const m = CODE_RE.exec(s.trim());
    if (m && codeIdx < 0) { codeIdx = i; out.code = m[1]; out.name = (m[2] || '').trim(); }
  });

  // 품번 폴더 아래 한 단계가 있으면 그 폴더 이름이 '날짜 계정'
  // 웹페이지 저장으로 생긴 'xxx_files' 폴더면 한 단계 위를 본다
  const leafIdx = /_files$/.test(p[p.length - 1] || '') && p.length > 2 ? p.length - 2 : p.length - 1;
  const leaf = p[leafIdx] || '';
  const isOwnLeaf = p.length > 1 && codeIdx < leafIdx && codeIdx >= 0
    ? true
    : (p.length > 1 && codeIdx !== leafIdx && leaf !== out.sub && leaf !== out.group);
  if (isOwnLeaf) {
    let who = leaf.trim().replace(/^\d{1,2}\.\s*/, '');      // '19. hsangs2'
    // 규칙은 'yymmdd_계정' 또는 'yymmdd 계정'. 구분자는 한 글자만 뗀다(계정이 _ 로 시작할 수 있다).
    const dm = /^(\d{6,7})[\s_](.+)$/.exec(who) || /^(\d{6})$/.exec(who);
    if (dm) {
      const d = ymd(dm[1].slice(0, 6));
      if (d) { out.date = d; who = (dm[2] || '').trim(); }
    }
    who = who.replace(/^@/, '');
    out.who = who;
    const first = who.split(/\s+/)[0];                       // 'du_xkng 이두경'
    if (/^[A-Za-z0-9._]{2,30}$/.test(first) && /[A-Za-z]/.test(first) && !/^\d+\.?\d*gram$/.test(first)) {
      out.account = first.toLowerCase();
    }
  }
  // 화면 카드 제목: 품번 폴더가 있으면 제품명, 없으면 사람·계정이 아닌 가장 안쪽 폴더 이름
  if (out.name) out.title = out.name;
  else {
    const inner = p.filter((s, i) => i > 0 && !SEASON_RE.test(s) && !(isOwnLeaf && i === p.length - 1) && !/^(WOMEN|MEN)$/i.test(s));
    out.title = inner.length ? inner[inner.length - 1] : (isOwnLeaf ? '' : leaf);
  }
  if (!out.date) {                            // 폴더에 날짜가 없으면 사진 파일 날짜 중 가장 늦은 것
    const t = Math.max(...files.map(f => f.mtime));
    out.date = new Date(t + 9 * 3600e3).toISOString().slice(0, 10);   // 한국 시간
  }
  return out;
}

const idOf = rel => createHash('sha1').update(rel).digest('hex').slice(0, 12);
const sigOf = files => createHash('sha1').update(files.map(f => `${f.name}|${f.size}|${f.mtime}`).join('\n')).digest('hex').slice(0, 16);

/* ---------- 3. 사진 줄이기 ---------- */

async function convertPost(post) {
  const dir = join(REPO, 'img', post.id);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const src = join(NAS, ...post.rel.split('/'));
  let n = 0;
  for (const f of post.files) {
    try {
      const buf = await readFile(join(src, f.name));
      await sharp(buf, { failOn: 'none' })
        .rotate()
        .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: QUALITY })
        .toFile(join(dir, `${String(n + 1).padStart(3, '0')}.webp`));
      n++;
    } catch (e) {
      await log(`사진 변환 실패(건너뜀): ${post.rel}/${f.name} ${e.message}`);
    }
  }
  return n;
}

/* ---------- 4. 저장 ---------- */

async function writeIndex(state) {
  const posts = Object.entries(state.posts)
    .filter(([, s]) => s.count > 0)
    .map(([rel, s]) => ({ id: s.id, n: s.count, folder: rel, ...s.meta }))
    .sort((a, b) => b.date.localeCompare(a.date) || a.folder.localeCompare(b.folder));
  const out = {
    note: 'NAS 마케팅팀/8. 인플루언서 2025·2026 폴더에서 만든 목록. tools/sync-nas.mjs 가 매일 다시 쓴다.',
    generatedAt: new Date().toISOString(),
    img: 'img/{id}/{nnn}.webp',
    posts
  };
  await writeFile(INDEX, JSON.stringify(out));
  await writeFile(STATE, JSON.stringify(state));
  return posts.length;
}

function commitAndPush(msg) {
  git('add', '-A', 'img', 'index.json', 'state.json');
  const staged = git('diff', '--cached', '--name-only').trim();
  if (!staged) return false;
  git('commit', '-q', '-m', msg);
  if (!NO_PUSH) git('push', '-q', 'origin', 'HEAD:main');
  return true;
}

/* ---------- 실행 ---------- */

const started = Date.now();
if (!existsSync(NAS)) {
  await log(`NAS 에 닿지 않습니다: ${NAS} - 아무것도 바꾸지 않고 끝냅니다.`);
  process.exit(1);
}

const found = [];
for (const y of YEARS) {
  const root = join(NAS, y);
  if (!existsSync(root)) { await log(`${y} 폴더가 없습니다 - 아무것도 바꾸지 않고 끝냅니다.`); process.exit(1); }
  await scan(root, y, found);
}
await log(`NAS 훑기 끝: 게시물 폴더 ${found.length}개 (${Math.round((Date.now() - started) / 1000)}초)`);

const state = existsSync(STATE) ? JSON.parse(await readFile(STATE, 'utf8')) : { posts: {} };
const prevCount = Object.keys(state.posts).length;

// 한 번에 너무 많이 사라지면 NAS 가 반쯤만 보인 것일 수 있다. 지우지 않고 멈춘다.
const foundSet = new Set(found.map(f => f.rel));
const gone = Object.keys(state.posts).filter(rel => !foundSet.has(rel));
if (prevCount > 50 && gone.length > prevCount * 0.3) {
  await log(`없어진 폴더가 ${gone.length}개(기존 ${prevCount}개)로 너무 많습니다. NAS 를 확인해 주세요. 지우지 않고 끝냅니다.`);
  process.exit(1);
}

const todo = [];
for (const f of found) {
  const sig = sigOf(f.files);
  const old = state.posts[f.rel];
  if (old && old.sig === sig) {
    old.meta = parse(f.rel, f.files);           // 읽는 규칙이 바뀌었을 수 있으니 이름표는 늘 새로
    continue;
  }
  todo.push({ rel: f.rel, files: f.files, sig, id: idOf(f.rel) });
}
await log(`새로/바뀐 폴더 ${todo.length}개, 없어진 폴더 ${gone.length}개`);

if (DRY) {
  for (const t of todo.slice(0, 40)) console.log('  +', t.rel, `(${t.files.length}장)`, JSON.stringify(parse(t.rel, t.files)));
  for (const g of gone.slice(0, 40)) console.log('  -', g);
  process.exit(0);
}

for (const rel of gone) {
  await rm(join(REPO, 'img', state.posts[rel].id), { recursive: true, force: true });
  delete state.posts[rel];
}

let done = 0, photos = 0, sinceCommit = 0;
for (const t of todo.slice(0, LIMIT)) {
  const count = await convertPost(t);
  state.posts[t.rel] = { id: t.id, sig: t.sig, count, meta: parse(t.rel, t.files) };
  done++; photos += count; sinceCommit++;
  if (done % 25 === 0) await log(`  ${done}/${Math.min(todo.length, LIMIT)} 폴더, 사진 ${photos}장`);
  if (sinceCommit >= BATCH_POSTS) {
    await writeIndex(state);
    commitAndPush(`NAS 동기화 중간 저장 (${done}/${todo.length})`);
    sinceCommit = 0;
  }
}

const total = await writeIndex(state);
const pushed = commitAndPush(`NAS 동기화 ${new Date().toISOString().slice(0, 10)}: 추가·변경 ${done}, 삭제 ${gone.length}`);
await log(`끝: 게시물 ${total}개, 이번에 사진 ${photos}장 변환, ${pushed ? (NO_PUSH ? '커밋함(push 안 함)' : '올림') : '바뀐 것 없음'} (${Math.round((Date.now() - started) / 1000)}초)`);
