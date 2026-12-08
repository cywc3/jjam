# 사용: python3 tools/build_trails.py 국립공원공단_탐방코스_정보.csv 전국길관광정보표준데이터.csv 두루누비_courseList.json data/trails.json
# 국립공원 탐방코스 CSV + 전국길관광정보 표준데이터 CSV + 두루누비 JSON → data/trails.json
import json, re, csv, io, sys
np_csv, walk_csv, dn_json, out = sys.argv[1:5]
SIDO = {'서울특별시':'서울','부산광역시':'부산','대구광역시':'대구','인천광역시':'인천','광주광역시':'광주','대전광역시':'대전','울산광역시':'울산','세종특별자치시':'세종','경기도':'경기','강원특별자치도':'강원','강원도':'강원','충청북도':'충북','충청남도':'충남','전북특별자치도':'전북','전라북도':'전북','전라남도':'전남','전남광주통합특별시':'전남','경상북도':'경북','경상남도':'경남','제주특별자치도':'제주'}
def reg(addr):
    t = (addr or '').split()
    if len(t) < 2: return ''
    s = SIDO.get(t[0], t[0])
    return f'{s} {t[1]}' if s != '세종' else '세종'
def mins(s):
    s = (s or '').replace(' ', '')
    m = re.match(r'^(\d+(?:\.\d+)?)(?:~\d+(?:\.\d+)?)?시간(?:(\d+)분)?', s)
    if m: return round(float(m.group(1)) * 60 + int(m.group(2) or 0))
    m = re.match(r'^(\d+)(?:~\d+)?분', s)
    return int(m.group(1)) if m else None
def km(s):
    try: v = float(re.sub(r'[^\d.]', '', str(s))); return round(v, 1) if v else None
    except: return None
clean = lambda s, n: re.sub(r'\s+', ' ', re.sub(r'<br\s*/?>', ' ', s or '')).strip()[:n]
LV = {'쉬움':1, '보통':2, '어려움':3, '1':1, '2':2, '3':3}
# 국립공원 대략 중심 좌표 (출발지 주소가 없는 코스의 거리 계산용)
PARK = {'지리산':(35.337,127.731,'경남 산청군'),'계룡산':(36.343,127.205,'충남 공주시'),'한려해상':(34.75,128.05,'경남 통영시'),'설악산':(38.119,128.465,'강원 속초시'),'속리산':(36.543,127.870,'충북 보은군'),'내장산':(35.48,126.89,'전북 정읍시'),'가야산':(35.82,128.12,'경남 합천군'),'덕유산':(35.86,127.75,'전북 무주군'),'오대산':(37.80,128.54,'강원 평창군'),'주왕산':(36.39,129.16,'경북 청송군'),'태안해안':(36.75,126.15,'충남 태안군'),'다도해해상':(34.40,126.10,'전남 신안군'),'치악산':(37.37,128.05,'강원 원주시'),'월악산':(36.89,128.10,'충북 제천시'),'북한산':(37.66,126.98,'서울 강북구'),'소백산':(36.96,128.48,'경북 영주시'),'월출산':(34.76,126.70,'전남 영암군'),'변산반도':(35.66,126.53,'전북 부안군'),'경주':(35.80,129.25,'경북 경주시'),'무등산':(35.13,126.99,'광주 동구'),'태백산':(37.10,128.92,'강원 태백시'),'팔공산':(36.02,128.70,'대구 동구'),'금정산':(35.28,129.06,'부산 금정구')}
T = []
# 1) 국립공원 탐방코스
for r in csv.DictReader(open(np_csv, encoding='utf-8-sig')):
    if r['이동수단'] != '도보' or not r['거리(킬로미터)'] or r['거리유형'].startswith('여정'): continue
    p = PARK.get(r['공원명']); n = r['코스명'].strip()
    T.append({'s':'np', 'k':'trek' if r['코스분류명']=='걷기길형' or '해변' in r['거리유형'] else 'hike', 'g':r['공원명']+(' 국립공원' if r['공원명'] not in ('경주',) else '국립공원'),
      'n':n if r['공원명'] in n else f"{r['공원명']} {n}", 'km':km(r['거리(킬로미터)']), 'm':int(r['소요시간(분)']) if r['소요시간(분)'] else None,
      'lv':LV.get(r['난이도']), 'cy':r['코스유형'] or '', 'st':r['출발지'].strip(), 'en':r['도착지'].strip(),
      'via':r['경유지'].strip(), 'pk':r['연계주차장명'].strip(), 'rg':p[2] if p else '', 'at':[p[0],p[1]] if p else None,
      't':r['코스분류명'], 'dy':r['일정']})
# 2) 전국길관광정보
rows = list(csv.reader(io.StringIO(open(walk_csv,'rb').read().decode('cp949'))))
h = rows[0]; seen = set()
for x in rows[1:]:
    if len(x) < len(h): continue
    r = dict(zip(h, x)); n = r['길명'].strip()
    sa = r['시작지점도로명주소'].strip() or r['시작지점소재지지번주소'].strip()
    key = (n, sa)
    if not n or key in seen: continue
    seen.add(key)
    route = clean(r['경로정보'], 320)
    hike = bool(re.search(r'정상|등산|봉\b|봉 |산성|능선', route + ' ' + n + ' ' + r['길소개']))
    T.append({'s':'walk', 'k':'hike' if hike else 'trek', 'g':r['제공기관명'].strip(), 'n':n, 'd':clean(r['길소개'], 90),
      'km':km(r['총길이']), 'm':mins(r['총소요시간']), 'st':r['시작지점명'].strip(), 'sa':sa, 'en':r['종료지점명'].strip(), 'ea':r['종료지점소재지도로명주소'].strip() or r['종료지점소재지지번주소'].strip(),
      'via':route, 'rg':reg(sa) or reg(r['종료지점소재지지번주소']) or reg(r['관리기관명'])})
# 3) 두루누비 (코리아둘레길)
for x in json.load(open(dn_json))['response']['body']['items']['item']:
    ti = x.get('travelerinfo') or ''
    m = re.search(r'시점\s*:\s*([^(<\-]+?)\s*\(([^)<]+)\)', ti)
    st, sa = (m.group(1).strip(), m.group(2).strip()) if m else ('', '')
    me = re.search(r'종점\s*:\s*([^(<\-]+?)\s*\(', ti)
    T.append({'s':'dn', 'k':'trek', 'g':re.sub(r'\s*\d.*$', '', x['crsKorNm']).strip(), 'n':x['crsKorNm'], 'd':clean(x.get('crsSummary') or x.get('crsContents'), 90).lstrip('- '),
      'km':km(x['crsDstnc']), 'm':int(x['crsTotlRqrmHour']) if (x.get('crsTotlRqrmHour') or '').isdigit() else None, 'lv':LV.get(x['crsLevel']),
      'cy':'순환' if x.get('crsCycle') == '순환형' else '편도', 'st':st, 'sa':sa, 'en':me.group(1).strip() if me else '',
      'rg':reg(sa) if sa else x.get('sigun',''), 'gpx':(x.get('gpxpath') or '').replace('https://www.durunubi.kr/editImgUp.do?filePath=', '')})
# 같은 길이 지자체 데이터(walk)에도 있으면 두루누비 GPX를 같이 붙임 (예: 해파랑길 4코스)
nk = lambda n: re.sub(r'[\s()·\-]|코스$', '', n or '')
dn_gpx = {nk(t['n']): t['gpx'] for t in T if t['s'] == 'dn' and t.get('gpx')}
for t in T:
    if t['s'] == 'walk' and not t.get('gpx') and nk(t['n']) in dn_gpx: t['gpx'] = dn_gpx[nk(t['n'])]
for i, t in enumerate(T):
    t['id'] = f"{t['s']}{i}"
    for k in list(t):
        if t[k] in ('', None, []): del t[k]
json.dump(T, open(out, 'w'), ensure_ascii=False, separators=(',', ':'))
from collections import Counter
print(len(T), Counter((t['s'], t['k']) for t in T), 'no region', sum(1 for t in T if not t.get('rg')), 'no start addr', sum(1 for t in T if not t.get('sa') and not t.get('at')))
