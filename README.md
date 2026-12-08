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
