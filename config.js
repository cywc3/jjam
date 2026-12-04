// Supabase 프로젝트 설정 (Project Settings → API)
// publishable 키는 공개되어도 되는 키예요. 데이터는 RLS로 본인만 접근할 수 있어요.
export const SUPABASE_URL = 'https://csbfdsckczqpwyuleanq.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_J7f_RPs-H9h4IHt5ZNgl4Q_TpowELhQ';

// 게임패스 목록을 대신 받아주는 Supabase Edge Function의 주소 이름(slug)
export const GAMEPASS_FN = 'hyper-endpoint';
