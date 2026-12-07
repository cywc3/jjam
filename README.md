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

## 이미지 검색 (선택, 카카오 키)
모바일 게임처럼 앱스토어·위키에 없는 표지를 자동으로 찾을 때 씁니다.
1. https://developers.kakao.com → 로그인 → **내 애플리케이션 → 애플리케이션 추가하기** (이름 아무거나)
2. 만든 앱 → **앱 키**에서 **REST API 키** 복사
3. 앱의 **제품 설정 → 다음 검색**(또는 "Daum 검색")이 꺼져 있으면 켜기
4. 짬 나면 ⚙ 설정 → **카카오 REST API 키**에 붙여넣고 저장 → 표지 없는 모바일 게임에 자동으로 표지가 들어갑니다
