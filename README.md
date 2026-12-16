# egi-influencer-content

EGI 대시보드 **콘텐츠** 탭(gi-content.html)이 보여 주는 인플루언서 사진 저장소.

- 원본: NAS `\\192.168.10.33\마케팅팀\8. 인플루언서\2025`, `\2026`
- 사진 하나 = 긴 변 640px webp 로 줄인 것 (`img/{id}/001.webp` ...)
- 목록: `index.json` (게시물마다 폴더 경로, 성별, 카테고리, 품번, 제품명, 계정, 날짜, 사진 장수)
- 화면은 GitHub Pages 주소로 읽는다: https://egi-ai.github.io/egi-influencer-content/index.json

## 어떻게 갱신되나

마케팅팀 PC(NAS 에 닿는 PC)에서 윈도우 작업 스케줄러가 매일 한 번 `tools\run-sync.cmd` 를 실행한다.

1. NAS 2025·2026 폴더에서 사진이 들어 있는 폴더를 모두 찾는다. 폴더 하나 = 게시물 하나.
2. 새로 생기거나 사진이 바뀐 폴더만 다시 줄인다. NAS 에서 없어진 폴더는 여기서도 지운다.
3. `index.json` 을 다시 쓰고 commit + push 한다.

NAS 에 닿지 않거나, 기존 폴더의 30% 넘게 한꺼번에 사라져 보이면 아무것도 지우지 않고 멈춘다.
기록은 `logs\sync.log` (저장소에는 올리지 않음).

## 폴더 이름 규칙 (이렇게 두면 화면에 잘 읽힌다)

`WOMEN\상의\티셔츠\GF2LTS526 제품명\260609_인스타계정\사진.jpg`

- `품번 제품명` 폴더 → 품번과 제품명
- 그 아래 `yymmdd_계정` 또는 `yymmdd 계정` → 날짜와 인스타 계정
- 날짜가 없으면 사진 파일 날짜를 쓴다
- jpg, jpeg, png, webp 만 올린다 (mp4, heic 는 건너뜀)

## 손으로 돌리기

```
npm install
node tools/sync-nas.mjs --dry        # 무엇이 바뀌는지만 보기
node tools/sync-nas.mjs              # 동기화 + push
```

사람이 화면에서 고친 것(썸네일 픽, 품번 고침, 메모, 숨김)은 이 저장소가 아니라
EGI 대시보드 저장소의 data 브랜치 `data/shared/gi-content-edits.json` 에 있다.

## 핸드폰 이미지 (phone/, 2026-12-09)

EGI 대시보드 **핸드폰 이미지** 탭(phone-images.html)이 읽는다.

- 원본: NAS `\\192.168.10.33\커머스팀\촬영\내부촬영` 아래 촬영 폴더(`tools/sync-phone.mjs` 의 `ROOTS`). 지금은 `27SS_우먼1차_리코` 하나.
- 폴더 규칙: `촬영 폴더\품번\컬러\사진`. 사진이 바로 든 폴더 하나 = 카드 하나. psb 는 건너뛴다.
- 이름이 숫자뿐인 파일(00 · 001 · 01 · 1)은 보정 · 합성 썸네일이라 맨 뒤에 둔다. 화면은 이것만 "썸네일" 필터로 따로 보여 주고, 썸네일 만들기에는 넣지 않는다.
- 결과: `phone/index.json`, `phone/img/{id}/{nnn}.webp` (긴 변 640px). 콘텐츠의 `img/` · `index.json` 은 건드리지 않는다.
- 매일 `run-sync.cmd` 가 콘텐츠 다음에 같이 돈다. 새 촬영 폴더는 `ROOTS` 에 이름만 더한다.
- 손으로: `node tools/sync-phone.mjs` (또는 `--dry`, `--no-git`)
- **AI 썸네일 (2026-12-16)**: NAS `\\192.168.10.33\커머스팀\촬영\AI썸네일` 도 같이 읽는다(`AI_ROOTS`). 파일 이름이 품번(+컬러)이라
  (`GF4LCT502KH.jpg`, `GF4LJP513_1.jpg`) 한 폴더 안에서 품번이 같은 파일끼리 카드 하나. 그 카드에는 `ai: true`, `nas`(촬영 폴더)가 붙는다.
  대시보드 탭 이름도 이때 "핸드폰 AI" 로 바뀌었고, AI 카드는 파란 테두리 + "AI" 표시로 따로 보인다.

## 인플루언서컷 · 브랜더진 (cuts/, 2026-12-15)

EGI 대시보드 **시딩 썸네일** 탭(gi-content.html)이 구분 "브랜더진" 으로 따로 보여 준다.

- 원본: NAS `\\192.168.10.33\커머스팀\인플루언서컷\26FW\상품명_품번\계정_01.jpg` (`tools/sync-cuts.mjs` 의 `ROOTS`).
  브랜더진 셀프 캠페인(브랜드 778) "콘텐츠" 사진을 원본 jpg(1080x1440) 로 받아 둔 곳.
- 카드 하나 = 한 상품 폴더 안의 한 계정(= 인스타 게시물 하나). 같은 계정이 다른 상품이면 카드가 따로 생긴다.
- 계정 · 날짜 · 게시물 주소는 `cuts/brandazine.json` 에서 붙인다. 공개 저장소라 크리에이터 실명은 넣지 않는다.
- 결과: `cuts/index.json`, `cuts/img/{id}/{nnn}.webp` (긴 변 640px).
- 매일 `run-sync.cmd` 가 핸드폰 이미지 다음에 같이 돈다. 사람이 NAS 폴더에서 사진을 지우면 다음 날 화면에서도 빠진다.
- 손으로: `node tools/sync-cuts.mjs` (또는 `--dry`, `--no-git`)
