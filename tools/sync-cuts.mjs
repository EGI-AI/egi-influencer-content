/* NAS 커머스팀 인플루언서컷 폴더 -> 이 저장소 cuts/ (사진 + index.json) 동기화. 2026-12-15
 *
 * EGI 대시보드 "시딩 썸네일" 탭(gi-content.html)이 콘텐츠(index.json)와 함께 읽는다.
 * 콘텐츠(마케팅팀 8. 인플루언서)와 구분되게 화면 "구분" 에 "브랜더진" 으로 나온다(사용자 지시 "지금 나스에 있는 내용이랑 구분되게").
 * 결과는 cuts/ 아래에만 쓴다(콘텐츠 img/ · index.json, 핸드폰 phone/ 은 건드리지 않는다).
 *
 * 폴더 규칙(사용자 지시 2026-12-15): ROOTS 의 시즌 폴더 \ 상품명_품번 \ 계정_01.jpg
 *   같은 상품은 같은 폴더. 파일 이름 앞부분(계정)이 같은 것끼리 카드 하나(= 인스타 게시물 하나).
 *   계정_NN 모양이 아닌 파일은 그 폴더 카드 하나로 묶는다.
 *   계정 · 날짜 · 게시물 주소는 cuts/brandazine.json(브랜더진에서 받을 때 남긴 출처)에서 읽는다.
 *   jpg · jpeg · png · webp 만. 긴 변 640px webp.
 *
 * 쓰는 법 (이 저장소 맨 위에서):
 *   node tools/sync-cuts.mjs            동기화 + commit + push
 *   node tools/sync-cuts.mjs --dry      무엇이 바뀌는지만
 *   node tools/sync-cuts.mjs --no-git   파일만 만들고 commit · push 안 함
 */
import { readdir, stat, mkdir, rm, readFile, writeFile, appendFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const NAS = '\\\\192.168.10.33\\커머스팀\\인플루언서컷';
// 시즌 폴더를 늘릴 때는 여기에 이름만 더한다(25FW · 26SS 는 사람이 넣은 예전 컷이라 아직 안 붙였다).
const ROOTS = ['26FW'];
const IMG_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const MAX_SIDE = 640;
const QUALITY = 62;
const OUT = join(REPO, 'cuts');
const STATE = join(OUT, 'state.json');
const INDEX = join(OUT, 'index.json');
const SOURCE = join(OUT, 'brandazine.json');
const LOG = join(REPO, 'logs', 'sync-cuts.log');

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

const SEQ_RE = /^(.+)_(\d{2,3})\.[a-z0-9]+$/i;     // 계정_01.jpg
const byName = (a, b) => a.name.localeCompare(b.name, 'en', { numeric: true });

// 상품 폴더 하나를 읽어 카드(계정별)로 나눈다.
async function scanProduct(dir, rel, out) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); }
  catch (e) { await log(`읽기 실패(건너뜀): ${rel} ${e.code || e.message}`); return; }
  const groups = new Map();
  for (const e of entries) {
    if (!e.isFile() || e.name.startsWith('.') || e.name === 'Thumbs.db') continue;
    if (!IMG_EXT.has(extname(e.name).toLowerCase())) continue;
    const s = await stat(join(dir, e.name));
    const m = SEQ_RE.exec(e.name);
    const who = m ? m[1] : '';
    if (!groups.has(who)) groups.set(who, []);
    groups.get(who).push({ name: e.name, size: s.size, mtime: Math.floor(s.mtimeMs) });
  }
  for (const [who, files] of groups) out.push({ rel, who, key: `${rel}|${who}`, files: files.sort(byName) });
}

const CODE_RE = /_([A-Z]{2,4}\d[A-Z0-9]{4,12})$/;   // 상품명_품번
const GROUPS = { JP: '아우터', JK: '아우터', CT: '아우터', WV: '아우터', KC: '상의', KP: '상의', KV: '상의', TS: '상의', SS: '상의',
  SH: '상의', BL: '상의', PT: '하의', HP: '하의', SK: '하의', OP: '원피스' };
function parse(card, src) {
  const [season, folder] = card.rel.split('/');
  const m = CODE_RE.exec(folder || '');
  const code = m ? m[1] : '';
  const name = m ? folder.slice(0, m.index) : folder;
  const item = /^G[A-Z]\d[A-Z]([A-Z]{2})/.exec(code);
  const s = src.get(card.key);
  const t = Math.max(...card.files.map((f) => f.mtime));
  const kst = (ms) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
  return {
    src: 'cuts', part: s ? '브랜더진' : '인플루언서컷', season, year: '20' + (season.match(/^\d{2}/) || ['26'])[0],
    group: (item && GROUPS[item[1]]) || '기타', code, name, title: name,
    account: s ? s.account : (card.who && /^[A-Za-z0-9._]{2,30}$/.test(card.who) ? card.who.toLowerCase() : ''),
    who: '', post: s ? s.post : '', date: s ? kst(Date.parse(s.at)) : kst(t),
  };
}
const idOf = (key) => createHash('sha1').update('cuts:' + key).digest('hex').slice(0, 12);
const sigOf = (files) => createHash('sha1').update(files.map((f) => `${f.name}|${f.size}|${f.mtime}`).join('\n')).digest('hex').slice(0, 16);

async function convert(card, id) {
  const dir = join(OUT, 'img', id);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const src = join(NAS, ...card.rel.split('/'));
  const names = [];
  for (const f of card.files) {
    try {
      await sharp(await readFile(join(src, f.name)), { failOn: 'none' })
        .rotate()
        .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: QUALITY })
        .toFile(join(dir, `${String(names.length + 1).padStart(3, '0')}.webp`));
      names.push(f.name);
    } catch (e) { await log(`사진 변환 실패(건너뜀): ${card.rel}/${f.name} ${e.message}`); }
  }
  return names;
}

const started = Date.now();
if (!existsSync(NAS)) { await log(`NAS 에 닿지 않습니다: ${NAS} - 끝냅니다.`); process.exit(1); }
const found = [];
for (const r of ROOTS) {
  const root = join(NAS, r);
  if (!existsSync(root)) { await log(`시즌 폴더가 없습니다: ${r} - 끝냅니다.`); process.exit(1); }
  for (const e of await readdir(root, { withFileTypes: true })) {
    if (e.isDirectory() && !e.name.startsWith('.') && !e.name.startsWith('@')) await scanProduct(join(root, e.name), `${r}/${e.name}`, found);
  }
}
const srcList = existsSync(SOURCE) ? JSON.parse(await readFile(SOURCE, 'utf8')).items || [] : [];
// 같은 계정이 같은 상품으로 또 올리면 파일을 계정_2_01.jpg 로 넣고 prefix: '계정_2' 를 적는다(2026-12-23). 카드가 따로 생긴다.
const src = new Map(srcList.map((s) => [`${s.folder}|${s.prefix || s.account}`, s]));

await mkdir(OUT, { recursive: true });
const state = existsSync(STATE) ? JSON.parse(await readFile(STATE, 'utf8')) : { posts: {} };
const prev = Object.keys(state.posts).length;
const foundSet = new Set(found.map((f) => f.key));
const gone = Object.keys(state.posts).filter((k) => !foundSet.has(k));
if (prev > 10 && gone.length > prev * 0.3) { await log(`없어진 카드 ${gone.length}개(기존 ${prev}개) - 너무 많아 지우지 않고 끝냅니다.`); process.exit(1); }

const todo = found.filter((f) => !state.posts[f.key] || state.posts[f.key].sig !== sigOf(f.files));
await log(`카드 ${found.length}개 중 새로/바뀐 것 ${todo.length}개, 없어진 것 ${gone.length}개`);
if (DRY) { todo.forEach((t) => console.log('  +', t.key, t.files.length + '장', JSON.stringify(parse(t, src)))); gone.forEach((g) => console.log('  -', g)); process.exit(0); }

for (const k of gone) { await rm(join(OUT, 'img', state.posts[k].id), { recursive: true, force: true }); delete state.posts[k]; }
let photos = 0;
for (const [i, f] of todo.entries()) {
  const id = idOf(f.key);
  const names = await convert(f, id);
  state.posts[f.key] = { id, rel: f.rel, sig: sigOf(f.files), files: names };
  photos += names.length;
  await log(`  ${i + 1}/${todo.length} ${f.key} ${names.length}장`);
}
// 출처(brandazine.json)가 바뀌어도 계정 · 날짜가 따라오게 메타는 매번 다시 읽는다.
const cards = new Map(found.map((f) => [f.key, f]));
const posts = Object.entries(state.posts)
  .filter(([k, s]) => s.files.length && cards.has(k))
  .map(([k, s]) => ({ id: s.id, v: s.sig, n: s.files.length, folder: s.rel, files: s.files, ...parse(cards.get(k), src) }))
  .sort((a, b) => b.date.localeCompare(a.date) || a.folder.localeCompare(b.folder));
await writeFile(INDEX, JSON.stringify({
  note: 'NAS 커머스팀/인플루언서컷 폴더에서 만든 목록. tools/sync-cuts.mjs 가 다시 쓴다.',
  nas: NAS, generatedAt: new Date().toISOString(), img: 'cuts/img/{id}/{nnn}.webp', posts,
}));
await writeFile(STATE, JSON.stringify(state));

let pushed = false;
if (!NO_GIT) {
  git('add', '-A', 'cuts', 'tools/sync-cuts.mjs');
  if (git('diff', '--cached', '--name-only').trim()) {
    git('commit', '-q', '-m', `인플루언서컷 동기화 ${new Date().toISOString().slice(0, 10)}: 추가·변경 ${todo.length}, 삭제 ${gone.length}`);
    git('push', '-q', 'origin', 'HEAD:main');
    pushed = true;
  }
}
await log(`끝: 카드 ${posts.length}개, 이번에 사진 ${photos}장, ${pushed ? '올림' : '올리지 않음'} (${Math.round((Date.now() - started) / 1000)}초)`);
