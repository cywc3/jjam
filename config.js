// Supabase 프로젝트 설정 (Project Settings → API)
// publishable 키는 공개되어도 되는 키예요. 데이터는 RLS로 본인만 접근할 수 있어요.
export const SUPABASE_URL = 'https://csbfdsckczqpwyuleanq.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_J7f_RPs-H9h4IHt5ZNgl4Q_TpowELhQ';

// 게임패스 목록을 대신 받아주는 Supabase Edge Function의 주소 이름(slug)
export const GAMEPASS_FN = 'hyper-endpoint';

// 같이 시간 나면: 카카오 장소 검색용 JavaScript 키 (카카오 개발자 앱에 이 사이트 도메인을 등록해 둔 키라 공개돼도 괜찮아요)
export const KAKAO_JS_KEY = '82a01e55fe3ad243c2a8cd004e4e18c5';

// 모바일 게임 추천 목록(apkvision.json) 주소 — 예약 작업이 이 브랜치의 파일을 덮어써요 (앱은 읽기만)
export const APK_URL = 'https://raw.githubusercontent.com/cywc3/jjam/apkvision/apkvision.json';
