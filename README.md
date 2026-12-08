# 짬 나면

보고 싶은 드라마, 하고 싶은 게임, 해보고 싶은 활동을 모아두고
"지금 시간·기분"에 맞춰 골라주는 개인용 웹앱. GitHub Pages + Supabase.

- 시간(30분/2시간/하루) × 기분(피곤/보통/의욕)으로 추천 3장, "하나만 뽑아줘"
- 하던 중 선반, 포스터 벽, 마감 D-day, 다 한 것
- 탭: 하고 싶음 → 하는 중 → 다 했음 / 길게 누르기(우클릭): 편집 / `+1화`
- 표지: TMDB(드라마·영화), RAWG(게임), Wikimedia(활동 사진) 검색 → 클릭으로 적용.
  새로 담으면 첫 번째 결과로 자동 적용. 붙여넣기·파일 업로드도 가능
- **요즘 뜨는 것** 탭: TMDB 이번 주 화제·한국 OTT 인기 시리즈/영화, RAWG 요즘 뜨는 게임.
  내 구독(넷플릭스·디즈니+·쿠팡플레이 등)에서 볼 수 있으면 컬러, 아니면 회색. 어디서 볼 수 있는지 표시, `+ 담기`
- **폰 게임 가져오기**: AppShelf 등으로 내보낸 앱 목록을 공유·붙여넣기·파일로 올리면 플레이스토어 정보로 게임만 골라 담기 (직접 설치한 APK 포함). 안드로이드에서 카드의 ▶ 실행으로 바로 열기
- **같이 시간 나면** (위 로고 옆): 같이 갈 곳(등산·트래킹·쇼핑·카페·맛집)을 담고, 반나절·하루 코스로 묶기.
  가게 이름으로 찾으면(카카오 장소 검색) 위치까지 저장, 카드마다 네이버 지도 버튼.
  코스는 우리 목록에서 가까운 곳을 먼저 쓰고, 빈자리는 카카오에서 근처 카페·맛집 등을 추천 → `↻ 다른 곳`, `☆ 담기`, 코스 저장
- 등산·트래킹은 공공 코스 1,700여 개(국립공원 탐방코스, 지역 걷기길, 코리아둘레길)에서 이름으로 찾아 담기 — 거리·시간·난이도·경유지, 출발지 위치 자동.
  코스 짜기에서도 시작점 근처 공공 코스를 먼저 넣어 줌.
  코스 선: 직접 올린 GPX → 두루누비 GPX(코리아둘레길) → OpenStreetMap 순으로 찾아 지도에 그림, '🗺 코스 지도'에서 1km 표시·고도·내 위치 데이터 갱신: `tools/build_trails.py` → `data/trails.json`
- PC·폰 실시간 동기화, 홈 화면 설치(PWA), JSON 백업

## 설정 순서

### 1. Supabase
1. supabase.com 에서 새 프로젝트 생성
2. **SQL Editor** → `supabase/schema.sql` 내용 붙여넣고 Run
3. **Authentication → URL Configuration**
   - Site URL: `https://<github아이디>.github.io/<레포이름>/`
   - Redirect URLs 에도 같은 주소 추가
4. **Project Settings → API** 에서 Project URL 과 `anon`(또는 publishable) 키를 복사해
   `config.js` 에 넣고 커밋 (이 키는 공개용이에요. 데이터는 RLS로 본인만 접근)

### 1-1. 데이터 함수 (요즘 뜨는 것 탭의 게임패스·넷플릭스 한국 Top 10·스팀·키노라이츠 랭킹)
Supabase **Edge Functions → Deploy a new function → Via Editor** → 이름 `gamepass` →
`supabase/functions/gamepass/index.ts` 내용 붙여넣고 Deploy.
브라우저에서 직접 못 부르는 공개 데이터만 대신 받아줘요. **Verify JWT는 끄기.**
함수 주소 이름(slug)이 `gamepass`가 아니면 `config.js`의 `GAMEPASS_FN`을 그 이름으로 바꿔요.

### 1-2. 카카오 장소 검색 (같이 시간 나면)
1. developers.kakao.com → 앱 만들기 → **[카카오맵] 사용 설정 ON**
2. **플랫폼 키 → JavaScript 키**의 JavaScript SDK 도메인에 `https://<github아이디>.github.io` 등록
3. JavaScript 키를 `config.js`의 `KAKAO_JS_KEY`에 넣고 커밋 (도메인이 묶인 키라 공개돼도 괜찮아요)
4. Supabase에서 `supabase/schema.sql`을 다시 Run (같이 갈 곳 `places` 테이블이 생겨요. 이미 있는 건 그대로 둬요)

### 1-3. 요즘 뜨는 집 (같이 시간 나면의 🔥 후기 수)
1. 카카오 개발자 콘솔 → 같은 앱 → **REST API 키** 확인
2. Supabase **Edge Functions → Secrets**에 `KAKAO_REST_KEY` = REST API 키
3. **Edge Functions → Deploy a new function → Via Editor** → 이름 `buzz` → `supabase/functions/buzz/index.ts` 붙여넣고 Deploy
   (다음 블로그·카페 최신 글 75개 중 최근 3달, 협찬·체험단 글은 빼고 셈)

### 2. GitHub Pages
레포 **Settings → Pages → Build and deployment → Deploy from a branch → `main` / root** → Save.
1~2분 뒤 `https://<github아이디>.github.io/<레포이름>/` 에서 열려요.

### 3. 앱 안에서
1. 이메일로 로그인 링크 받기 → 메일의 링크를 **같은 기기**에서 열기
2. ⚙ 설정에 키 입력 (계정에만 저장, 레포에는 안 들어감)
   - TMDB: themoviedb.org → 설정 → API → **API 읽기 액세스 토큰**
   - RAWG: rawg.io/apidocs → API 키
3. 폰에서는 브라우저 메뉴 → **홈 화면에 추가**

## 파일
| 파일 | 역할 |
|---|---|
| `index.html` / `style.css` / `app.js` | 앱 |
| `config.js` | Supabase URL·공개 키 |
| `sw.js` / `manifest.webmanifest` | 오프라인 껍데기, 홈 화면 설치 |
| `supabase/schema.sql` | 테이블·권한·저장소 |
