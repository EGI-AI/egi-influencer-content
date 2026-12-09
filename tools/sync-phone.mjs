/* NAS 커머스팀 내부촬영(핸드폰 · 리코) 폴더 -> 이 저장소 phone/ (사진 + index.json) 동기화. 2026-12-09
 *
 * EGI 대시보드 "핸드폰 이미지" 탭(phone-images.html)이 읽는다. 콘텐츠용 sync-nas.mjs 와 같은 방식이고,
 * 결과는 phone/ 아래에만 쓴다(콘텐츠 img/ · index.json 은 건드리지 않는다).
 *
 * 폴더 규칙: ROOTS 의 촬영 폴더 \ 품번 \ 컬러 \ 사진.jpg
 *   사진이 바로 들어 있는 폴더 하나 = 카드 하나. 경로에서 품번(첫 품번 모양 폴더)과 컬러(그 아래 폴더)를 읽는다.
 *   jpg · jpeg · png · webp 만(psb 등은 건너뜀). 이름 숫자 순. 긴 변 640px webp.
 *   이름이 숫자뿐인 파일(00 · 001 · 01 · 1 ...)은 맨 뒤로 보낸다(2026-12-09 사용자 지시). 보정 · 합성본이라 촬영 원본 뒤에 둔다.
 *
 * 쓰는 법 (이 저장소 맨 위에서):
 *   node tools/sync-phone.mjs            동기화 + commit + push
 *   node tools/sync-phone.mjs --dry      무엇이 바뀌는지만
 *   node tools/sync-phone.mjs --no-git   파일만 만들고 commit · push 안 함(가안 · 시험용)
 */
import { readdir, stat, mkdir, rm, readFile, writeFile, appendFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const NAS = '\\\\192.168.10.33\\커머스팀\\촬영\\내부촬영';
// 촬영 폴더를 늘릴 때는 여기에 이름만 더한다.
const ROOTS = ['27SS_우먼1차_리코'];
const IMG_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const MAX_SIDE = 640;
const QUALITY = 62;
const OUT = join(REPO, 'phone');
const STATE = join(OUT, 'state.json');
const INDEX = join(OUT, 'index.json');
const LOG = join(REPO, 'logs', 'sync-phone.log');

const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const NO_GIT = args.includes('--no-git');

async function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(line);
  await mkdir(dirname(LOG), { recursive: true });
  await appendFile(LOG, line + '\n');
}
const git = (...a) => execFileSync('git', a, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

async function scan(dir, rel, out) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); }
  catch (e) { await log(`읽기 실패(건너뜀): ${rel} ${e.code || e.message}`); return; }
  const files = [];
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name.startsWith('@') || e.name === 'Thumbs.db') continue;
    const full = join(dir, e.name);
    if (e.isDirectory()) await scan(full, `${rel}/${e.name}`, out);
    else if (e.isFile() && IMG_EXT.has(extname(e.name).toLowerCase())) {
      const s = await stat(full);
      files.push({ name: e.name, size: s.size, mtime: Math.floor(s.mtimeMs) });
    }
  }
  if (files.length) {
    files.sort(byName);
    out.push({ rel, files });
  }
}

// 이름이 숫자뿐인 파일(001.png, 01.jpg, 1.JPG)은 맨 뒤. 나머지는 이름 숫자 순.
// 썸네일 만들기(thumb-size.html)의 핸드폰 이미지 원본 순서도 같은 규칙이다(바꾸면 거기도 같이).
const numOnly = (n) => /^\d+\.[a-z0-9]+$/i.test(n);
const byName = (a, b) => (numOnly(a.name) - numOnly(b.name)) || a.name.localeCompare(b.name, 'en', { numeric: true });
const ORDER_V = 'order2';   // 순서 규칙을 바꾸면 올린다 -> 모든 폴더를 다시 만든다(사진 번호가 바뀌므로)

const CODE_RE = /^([A-Z]{2,4}\d[A-Z0-9]{4,12})/;
function parse(rel, files) {
  const p = rel.split('/');
  const shoot = p[0];
  let code = '', color = '';
  const ci = p.findIndex((s, i) => i > 0 && CODE_RE.test(s));
  if (ci >= 0) {
    code = CODE_RE.exec(p[ci])[1];
    color = p.slice(ci + 1).join(' / ');
  }
  const t = Math.max(...files.map((f) => f.mtime));
  return { shoot, code, color, date: new Date(t + 9 * 3600e3).toISOString().slice(0, 10) };
}
const idOf = (rel) => createHash('sha1').update('phone:' + rel).digest('hex').slice(0, 12);
const sigOf = (files) => createHash('sha1').update(ORDER_V + '\n' + files.map((f) => `${f.name}|${f.size}|${f.mtime}`).join('\n')).digest('hex').slice(0, 16);

async function convert(post) {
  const dir = join(OUT, 'img', post.id);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const src = join(NAS, ...post.rel.split('/'));
  const names = [];
  for (const f of post.files) {
    try {
      await sharp(await readFile(join(src, f.name)), { failOn: 'none' })
        .rotate()
        .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: QUALITY })
        .toFile(join(dir, `${String(names.length + 1).padStart(3, '0')}.webp`));
      names.push(f.name);
    } catch (e) { await log(`사진 변환 실패(건너뜀): ${post.rel}/${f.name} ${e.message}`); }
  }
  return names;
}

const started = Date.now();
if (!existsSync(NAS)) { await log(`NAS 에 닿지 않습니다: ${NAS} - 끝냅니다.`); process.exit(1); }
const found = [];
for (const r of ROOTS) {
  if (!existsSync(join(NAS, r))) { await log(`촬영 폴더가 없습니다: ${r} - 끝냅니다.`); process.exit(1); }
  await scan(join(NAS, r), r, found);
}
await mkdir(OUT, { recursive: true });
const state = existsSync(STATE) ? JSON.parse(await readFile(STATE, 'utf8')) : { posts: {} };
const prev = Object.keys(state.posts).length;
const foundSet = new Set(found.map((f) => f.rel));
const gone = Object.keys(state.posts).filter((rel) => !foundSet.has(rel));
if (prev > 10 && gone.length > prev * 0.3) { await log(`없어진 폴더 ${gone.length}개(기존 ${prev}개) - 너무 많아 지우지 않고 끝냅니다.`); process.exit(1); }

const todo = found.filter((f) => !state.posts[f.rel] || state.posts[f.rel].sig !== sigOf(f.files));
await log(`폴더 ${found.length}개 중 새로/바뀐 것 ${todo.length}개, 없어진 것 ${gone.length}개`);
if (DRY) { todo.forEach((t) => console.log('  +', t.rel, t.files.length + '장', JSON.stringify(parse(t.rel, t.files)))); gone.forEach((g) => console.log('  -', g)); process.exit(0); }

for (const rel of gone) { await rm(join(OUT, 'img', state.posts[rel].id), { recursive: true, force: true }); delete state.posts[rel]; }
let photos = 0;
for (const [i, f] of todo.entries()) {
  const post = { rel: f.rel, files: f.files, id: idOf(f.rel) };
  const names = await convert(post);
  state.posts[f.rel] = { id: post.id, sig: sigOf(f.files), files: names, meta: parse(f.rel, f.files) };
  photos += names.length;
  await log(`  ${i + 1}/${todo.length} ${f.rel} ${names.length}장`);
}
for (const f of found) if (state.posts[f.rel]) state.posts[f.rel].meta = parse(f.rel, f.files);

const posts = Object.entries(state.posts)
  .filter(([, s]) => s.files.length)
  // v = 그 폴더 사진의 판(sig). 화면이 사진 주소 뒤에 ?v= 로 붙인다. 순서 · 파일이 바뀌면 001.webp 같은 같은 주소에
  // 다른 사진이 들어가는데, GitHub Pages 가 10분 캐시라 예전 사진이 보였다(2026-12-09 "왜 아직도 있음 001").
  .map(([rel, s]) => ({ id: s.id, v: s.sig, n: s.files.length, folder: rel, files: s.files, ...s.meta }))
  .sort((a, b) => a.shoot.localeCompare(b.shoot) || a.code.localeCompare(b.code) || a.color.localeCompare(b.color));
await writeFile(INDEX, JSON.stringify({
  note: 'NAS 커머스팀/촬영/내부촬영 폴더에서 만든 목록. tools/sync-phone.mjs 가 다시 쓴다.',
  nas: NAS, generatedAt: new Date().toISOString(), img: 'phone/img/{id}/{nnn}.webp', posts,
}));
await writeFile(STATE, JSON.stringify(state));

let pushed = false;
if (!NO_GIT) {
  git('add', '-A', 'phone');
  if (git('diff', '--cached', '--name-only').trim()) {
    git('commit', '-q', '-m', `핸드폰 이미지 동기화 ${new Date().toISOString().slice(0, 10)}: 추가·변경 ${todo.length}, 삭제 ${gone.length}`);
    git('push', '-q', 'origin', 'HEAD:main');
    pushed = true;
  }
}
await log(`끝: 카드 ${posts.length}개, 이번에 사진 ${photos}장, ${pushed ? '올림' : '올리지 않음'} (${Math.round((Date.now() - started) / 1000)}초)`);
