"""조례 표 만들기 (2026-11-21 묶음 E2, 묶음 F2에서 더함).

광주 + 전남·전북 모든 시·군의 도시계획 조례(건폐율·용적률)와 건축 조례(대지 안의 공지·일조 높이 제한)를
국가법령정보센터 공식 API에서 받아 앱이 읽는 표(JSON)로 만든다.
묶음 F2(2026-11-22): 앱이 스스로 판정하도록 더 받음 — 도시계획 조례의 용도지역별 건축할 수 있는(없는) 건축물 별표·경관/고도지구 조문,
건축 조례의 조경·공개공지 조문, 주차장 조례의 부설주차장 설치기준(별표), 국토계획법 시행령 별표 2~22, 건축법 시행령 별표 2,
주택건설기준 등에 관한 규정 제25·27조. 글은 그대로 담고 앱(TypeScript)이 읽어 판정한다(규칙을 고칠 때 다시 받지 않아도 되게).

- 인증값은 환경 변수 LAW_OC에서만 읽는다(GitHub 저장소 비밀 값, 사용자가 직접 넣음). 로그·파일에 남기지 않는다.
- 법령센터는 등록한 도메인으로 확인하므로 사이트 주소(Referer)를 밝혀 부른다(2026-11-21 사용자 결정).
- 못 읽은 값은 비워 두고 issues에 적는다(앱은 '확인 필요' + 원문 링크).
- 받기에 실패한 지자체는 지난번 표(--prev)를 그대로 쓰고 stale로 표시한다.
- 지자체마다 받은 날이 따로 있어, --max-age-days보다 새것인 곳은 받지 않고 그대로 쓴다(배포할 때마다 법령센터를 부르지 않게).
- 조례 일련번호가 지난번과 같으면(= 개정되지 않음) 본문·별표를 다시 받지 않는다 (2026-12-31).
- 법령센터가 응답하지 않으면 곧 멈추고, --budget-min이 지나도 멈춘다. 그때까지 받은 것은 저장하고, 남은 곳은 다음에 오래된 곳부터 이어받는다
  (2026-12-27: 응답이 없는데 곳마다 다시 시도하다 60분을 넘겨 하나도 저장하지 못했음).

출처 표기: 법제처 국가법령정보센터 (법제처 자료는 출처를 밝혀야 함).
"""

from __future__ import annotations

import argparse
import datetime as dt
import http.client
import io
import json
import os
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

# 2 = 묶음 F2 칸(zoneUses·scenic·landscape·openSpace·parking)을 더함 — 지난 표(1)는 쓰지 않고 새로 받음
# 3 = 별표 캐시 고침(2026-11-22) — 2로 받은 표 중 보성 용도지역 별표가 빠져 새로 받음
VERSION = 3
SITE = 'https://cjg10040.github.io/site-agent/'
API = 'https://www.law.go.kr/DRF/'
SOURCE = '법제처 국가법령정보센터 (www.law.go.kr) 자치법규'

# 2026-07-01 광주·전남 통합: 시·군은 '전남광주통합특별시 ○○', 광역 조례는 '(구)광주광역시'
JEONNAM = ['목포시', '여수시', '순천시', '나주시', '광양시', '담양군', '곡성군', '구례군', '고흥군', '보성군', '화순군',
           '장흥군', '강진군', '해남군', '영암군', '무안군', '함평군', '영광군', '장성군', '완도군', '진도군', '신안군']
JEONBUK = ['전주시', '군산시', '익산시', '정읍시', '남원시', '김제시', '완주군', '진안군', '무주군', '장수군', '임실군',
           '순창군', '고창군', '부안군']

REGIONS = (
    [{'id': 'gwangju', 'name': '광주광역시', 'province': '전남광주통합특별시 (종전 광주광역시)', 'org': '(구)광주광역시',
      'districts': ['동구', '서구', '남구', '북구', '광산구'],
      # 통합특별시가 새로 만든 조례를 먼저 찾음 — 2026-12-17 '전남광주통합특별시 도시계획 조례' 제정으로 옛 광주 조례가 사라져 건폐율·용적률이 비었음
      'newer': {'name': '전남광주통합특별시', 'org': '전남광주통합특별시'}}]
    + [{'id': f'jn-{n}', 'name': n, 'province': '전남광주통합특별시 (종전 전라남도)', 'org': f'전남광주통합특별시 {n}'} for n in JEONNAM]
    + [{'id': f'jb-{n}', 'name': n, 'province': '전북특별자치도', 'org': f'전북특별자치도 {n}'} for n in JEONBUK]
)

OC = os.environ.get('LAW_OC', '').strip()
HEAD = {'Referer': SITE, 'User-Agent': 'site-agent-law-table (student project)'}


def redact(s: str) -> str:
    return s.replace(OC, '***') if OC else s


class Stopped(RuntimeError):
    """시간이 다 됐거나 법령센터가 응답하지 않아 더 부르지 않음"""


class Gate:
    """법령센터를 계속 불러도 되는지: 정한 시각이 지났거나, 성공 없이 LIMIT번 잇따라 실패하면 멈춤 (여러 곳을 함께 받으므로 모두 같이 씀)"""
    LIMIT = 12

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.reset(None)

    def reset(self, deadline: float | None) -> None:
        self.deadline = deadline
        self.fails = 0
        self.calls = 0
        self.why = ''

    def check(self) -> None:
        if not self.why and self.deadline is not None and time.monotonic() > self.deadline:
            self.why = '정한 시간이 다 됨'
        if self.why:
            raise Stopped(self.why)

    def note(self, ok: bool, err: object = '') -> None:
        with self.lock:
            self.calls += 1
            self.fails = 0 if ok else self.fails + 1
            if self.fails >= self.LIMIT and not self.why:
                self.why = redact(f'법령센터가 응답하지 않음 ({err})')


GATE = Gate()


def fetch(url: str, tries: int = 4) -> bytes:
    last = None
    for k in range(tries):
        GATE.check()
        try:
            req = urllib.request.Request(url, headers=HEAD)
            with urllib.request.urlopen(req, timeout=25) as r:
                data = r.read()
            GATE.note(True)
            time.sleep(0.3)  # 법령센터에 부담을 주지 않게
            return data
        except (OSError, http.client.HTTPException) as e:  # URLError·시간 넘김·연결 끊김·덜 받음
            last = e
            GATE.note(False, e)
            GATE.check()
            if k + 1 < tries:
                time.sleep(3 * 2 ** k)  # 3·6·12초
    raise RuntimeError(redact(f'받기 실패: {last}'))


def api(path: str, **q) -> ET.Element:
    q = {'OC': OC, 'type': 'XML', **q}
    root = ET.fromstring(fetch(API + path + '?' + urllib.parse.urlencode(q)))
    if root.tag == 'Response' or root.findtext('result'):
        raise RuntimeError(f"법령센터 거절: {root.findtext('result')} {root.findtext('msg') or ''}".strip())
    return root


def norm(s: str) -> str:
    return re.sub(r'[\s·ㆍ]', '', s or '')


def flat(s: str) -> str:
    return ' '.join((s or '').split())


def ordin_link(mst: str) -> str:
    return f'https://www.law.go.kr/LSW/ordinInfoP.do?ordinSeq={mst}'


# ───────────────────────── 조례 찾기 ─────────────────────────

def find_ordinance(name: str, org: str, queries: list[str], pattern: str) -> dict | None:
    """이름이 꼴(pattern, 띄어쓰기·가운뎃점 뺀 이름에 맞춤)에 맞고 지자체가 맞는 현행 조례"""
    pat = re.compile(pattern)
    seen: list[str] = []
    _LOCAL.candidates = []
    for q in queries:
        root = api('lawSearch.do', target='ordin', query=q, display=100)
        for it in root.findall('.//law'):
            nm = flat(it.findtext('자치법규명'))
            if norm(it.findtext('지자체기관명')) != norm(org):
                continue
            if not pat.fullmatch(norm(nm)):
                if nm not in seen:
                    seen.append(nm)
                continue
            return {
                'name': nm,
                'mst': flat(it.findtext('자치법규일련번호')),
                'id': flat(it.findtext('자치법규ID')),
                'effective': flat(it.findtext('시행일자')),
                'promulgated': flat(it.findtext('공포일자')),
            }
    _LOCAL.candidates = seen[:12]
    return None


_LOCAL = threading.local()


def last_candidates() -> list[str]:
    return getattr(_LOCAL, 'candidates', [])


def body(mst: str) -> ET.Element:
    return api('lawService.do', target='ordin', MST=mst)


def articles(root: ET.Element) -> list[dict]:
    out = []
    for jo in root.findall('.//조'):
        if (jo.findtext('조문여부') or '').strip() not in ('', 'Y'):
            continue
        text = flat(jo.findtext('조내용'))
        title = flat(jo.findtext('조제목'))
        m = re.match(r'(제\d+조(?:의\d+)?)', text)
        no = m.group(1) if m else f"제{(jo.findtext('조문번호') or '').lstrip('0')}조"
        if title or text:
            out.append({'no': no, 'title': title, 'text': text})
    return out


# ───────────────────────── 도시계획 조례: 용도지역별 건폐율·용적률 ─────────────────────────

# 호 하나: '3. 제1종일반주거지역 : 60퍼센트 이하(다만 …) 다만, …'
ITEM_START = re.compile(r'(?<!\S)(\d{1,2})\.(?!\d)\s*')
ITEM_RE = re.compile(
    r'^([가-힣0-9]+(?:[ ·ㆍ][가-힣0-9]+)*?지역)\s*[:：]\s*'
    r'(?:100분의\s*([\d,]+(?:\.\d+)?)|([\d,]+(?:\.\d+)?)\s*(?:퍼센트|%))'
    r'(?:\s*(이하|이상|이내|미만))?(.*)$',
    re.S,
)


def first_paragraph(text: str) -> str:
    """조문의 첫 항(①)만 — 뒤 항의 특례 숫자가 섞이지 않게"""
    m = re.search(r'\s②', text)
    return text[: m.start()] if m else text


def zone_values(text: str) -> dict:
    out: dict = {}
    # 개정·신설 표시(<개정 2022. 9. 15.>)의 '9.'가 호 번호로 잘못 읽히지 않게 먼저 뺌
    text = re.sub(r'<[^<>]*>|〈[^〈〉]*〉', ' ', first_paragraph(text))
    starts = list(ITEM_START.finditer(text))
    for k, s in enumerate(starts):
        item = text[s.end(): starts[k + 1].start() if k + 1 < len(starts) else len(text)].strip()
        m = ITEM_RE.match(item)
        if not m:
            continue
        zone = norm(m.group(1))
        if zone in out:
            continue
        # 덧붙임: 괄호·'다만' 글 (개정 표시는 뺌)
        note = re.sub(r'<[^>]*>|〈[^〉]*〉', '', m.group(5))
        note = flat(note).strip(' .,')
        if note.startswith('(') and note.endswith(')'):
            note = note[1:-1]
        note = note.replace(')', ') ', 1) if note.startswith('(') else note
        num = (m.group(2) or m.group(3)).replace(',', '')
        out[zone] = {'pct': float(num) if '.' in num else int(num), 'bound': m.group(4) or '이하', **({'note': note.strip()} if note.strip() else {})}
    return out


ZONES = {'제1종전용주거지역', '제2종전용주거지역', '제1종일반주거지역', '제2종일반주거지역', '제3종일반주거지역', '준주거지역',
         '중심상업지역', '일반상업지역', '근린상업지역', '유통상업지역', '전용공업지역', '일반공업지역', '준공업지역',
         '보전녹지지역', '생산녹지지역', '자연녹지지역', '보전관리지역', '생산관리지역', '계획관리지역', '농림지역', '자연환경보전지역'}


def urban_values(arts: list[dict], key: str) -> tuple[dict, list[str]]:
    """key = '건폐율' 또는 '용적률' — 용도지역·관리지역 등 조문에서 지역별 값"""
    vals: dict = {}
    used: list[str] = []
    cands = [a for a in arts if key in a['title']]
    cands.sort(key=lambda a: 0 if re.search(r'용도지역|용도구역|지역\s*안|지역에서', a['title']) else 1)
    for a in cands:
        t = a['title']
        got = zone_values(a['text'])
        if len(got) < 3:
            continue
        used.append(f"{a['no']}({t})")
        for z, v in got.items():
            if z in ZONES and z not in vals:
                vals[z] = {**v, 'article': a['no']}
    return vals, used


# ───────────────────────── 건축 조례: 대지 안의 공지(별표)·일조 ─────────────────────────

def hwpx_text(data: bytes) -> str | None:
    if data[:2] != b'PK':
        return None
    z = zipfile.ZipFile(io.BytesIO(data))
    parts = []
    for n in sorted(n for n in z.namelist() if re.match(r'Contents/section\d+\.xml$', n)):
        x = z.read(n).decode('utf-8', 'replace')
        x = re.sub(r'</hp:p>', '\n', x)
        x = re.sub(r'<[^>]+>', ' ', x)
        x = x.replace('&lt;', '<').replace('&gt;', '>').replace('&amp;', '&').replace('&quot;', '"')
        parts.append('\n'.join(' '.join(l.split()) for l in x.split('\n') if l.strip()))
    return '\n'.join(parts).strip() or None


def _cfb_streams(data: bytes) -> dict[str, bytes]:
    """OLE(복합 문서) 파일에서 스트림 이름 → 바이트 (hwp 5.0 묶음)"""
    import struct
    if data[:8] != b'\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1':
        return {}
    ssz = 1 << struct.unpack_from('<H', data, 0x1E)[0]
    msz = 1 << struct.unpack_from('<H', data, 0x20)[0]
    dir_start = struct.unpack_from('<I', data, 0x30)[0]
    cutoff = struct.unpack_from('<I', data, 0x38)[0]
    minifat_start, n_minifat = struct.unpack_from('<II', data, 0x3C)
    difat_start, n_difat = struct.unpack_from('<II', data, 0x44)
    END = 0xFFFFFFFE

    def sec(i: int) -> bytes:
        o = (i + 1) * ssz
        return data[o:o + ssz]

    fat_secs = [x for x in struct.unpack_from('<109I', data, 0x4C) if x < 0xFFFFFFFA]
    d = difat_start
    for _ in range(n_difat):
        if d >= 0xFFFFFFFA:
            break
        vals = struct.unpack('<%dI' % (ssz // 4), sec(d))
        fat_secs += [x for x in vals[:-1] if x < 0xFFFFFFFA]
        d = vals[-1]
    fat: list[int] = []
    for f in fat_secs:
        fat += struct.unpack('<%dI' % (ssz // 4), sec(f))

    def chain(start: int, table: list[int], limit: int = 1 << 20) -> list[int]:
        out = []
        while start != END and start < len(table) and len(out) < limit:
            out.append(start)
            start = table[start]
        return out

    def read(start: int) -> bytes:
        return b''.join(sec(i) for i in chain(start, fat))

    dirs = read(dir_start)
    entries = []
    for k in range(len(dirs) // 128):
        e = dirs[k * 128:(k + 1) * 128]
        nlen = struct.unpack_from('<H', e, 64)[0]
        name = e[:max(0, nlen - 2)].decode('utf-16-le', 'replace')
        typ = e[66]
        start, size = struct.unpack_from('<II', e, 116)
        entries.append((name, typ, start, size))
    root = next((x for x in entries if x[1] == 5), None)
    ministream = read(root[2]) if root else b''
    minifat: list[int] = []
    if n_minifat:
        mf = read(minifat_start)
        minifat = list(struct.unpack('<%dI' % (len(mf) // 4), mf))
    out = {}
    for name, typ, start, size in entries:
        if typ != 2:
            continue
        if size < cutoff:
            buf = b''.join(ministream[i * msz:(i + 1) * msz] for i in chain(start, minifat))
        else:
            buf = read(start)
        out[name] = buf[:size]
    return out


def hwp_text(data: bytes) -> str | None:
    """옛 한글(hwp 5.0) 본문 글 — 배포용(암호) 문서는 못 읽음"""
    import struct
    import zlib
    try:
        st = _cfb_streams(data)
        head = st.get('FileHeader', b'')
        if not head.startswith(b'HWP Document File'):
            return None
        props = struct.unpack_from('<I', head, 36)[0]
        if props & 0b110:  # 암호·배포용
            return None
        secs = sorted((n for n in st if re.fullmatch(r'Section\d+', n)), key=lambda n: int(n[7:]))
        paras: list[str] = []
        for n in secs:
            raw = st[n]
            body = zlib.decompress(raw, -15) if props & 1 else raw
            i = 0
            while i + 4 <= len(body):
                h = struct.unpack_from('<I', body, i)[0]
                i += 4
                tag, size = h & 0x3FF, (h >> 20) & 0xFFF
                if size == 0xFFF:
                    size = struct.unpack_from('<I', body, i)[0]
                    i += 4
                rec = body[i:i + size]
                i += size
                if tag != 67:  # HWPTAG_PARA_TEXT
                    continue
                chars = struct.unpack('<%dH' % (len(rec) // 2), rec[: len(rec) // 2 * 2])
                k, buf = 0, []
                while k < len(chars):
                    c = chars[k]
                    if c < 32:
                        if c in (10, 13):
                            buf.append('\n')
                        elif c in (30, 31):
                            buf.append(' ')
                        elif c in (0,) or 24 <= c <= 29:
                            pass
                        else:
                            k += 7  # 확장·인라인 조종 문자는 8글자 차지
                        k += 1
                        continue
                    # 짝을 이룬 서로게이트는 한 글자로, 짝 없는 반쪽은 버림 (JSON에 쓸 수 없음)
                    if 0xD800 <= c <= 0xDBFF and k + 1 < len(chars) and 0xDC00 <= chars[k + 1] <= 0xDFFF:
                        buf.append(chr(0x10000 + ((c - 0xD800) << 10) + (chars[k + 1] - 0xDC00)))
                        k += 2
                        continue
                    if not 0xD800 <= c <= 0xDFFF:
                        buf.append(chr(c))
                    k += 1
                t = ' '.join(''.join(buf).split())
                if t:
                    paras.append(t)
        return '\n'.join(paras) or None
    except Exception:
        return None


def section_of(text: str, no: int) -> str:
    """한 파일에 별표가 여럿 들어 있으면 [별표 no] 부분만
    머리는 줄 맨 앞의 '[별표 n]'만 — 본문의 '영 〔별표 5〕 제1호'(고창) 같은 참조에서 자르지 않게"""
    heads = [(m.start(), int(m.group(1))) for m in re.finditer(r'(?m)^\s*[\[(〔【]\s*별표\s*(\d+)\s*[\])〕】](?!\s*제\s*\d+\s*호)', text)]
    if len({n for _, n in heads}) < 2:
        return text
    for k, (pos, n) in enumerate(heads):
        if n == no:
            end = next((p for p, m in heads[k + 1:] if m != no), len(text))
            return text[pos:end].strip()
    return text


def unit_text(u: ET.Element, no: int) -> tuple[str | None, str | None]:
    """별표단위 하나의 글: (글, 못 읽은 까닭) — 본문 글이 없으면 첨부 파일(hwpx·hwp)을 받아 읽음"""
    txt = (u.findtext('별표내용') or '').strip()
    if txt:
        return txt, None
    url = (u.findtext('별표첨부파일명') or '').strip()
    kind = (u.findtext('별표첨부파일구분') or '').strip().lower()
    if not url.startswith('http'):
        return None, '별표 파일 주소가 없음'
    data = fetch(url)
    if kind == 'hwpx' or data[:2] == b'PK':
        t = hwpx_text(data)
        return (section_of(t, no), None) if t else (None, '별표 파일(hwpx)에서 글을 찾지 못함')
    if data[:4] == bytes([0xD0, 0xCF, 0x11, 0xE0]):
        t = hwp_text(data)
        return (section_of(t, no), None) if t else (None, '별표 파일(hwp)에서 글을 읽지 못함 (배포용·암호 문서일 수 있음)')
    return None, f'별표가 {kind or "알 수 없는"} 파일이라 글을 읽지 못함'


def unit_no(u: ET.Element) -> tuple[int, int] | None:
    """별표단위의 (번호, 가지번호) — 제목의 '[별표 3의2]'를 먼저, 없으면 번호 칸"""
    title = flat(u.findtext('별표제목'))
    tm = re.match(r'\[?\s*별표\s*(\d+)(?:\s*의\s*(\d+))?\s*\]?', title)
    if tm:
        return int(tm.group(1)), int(tm.group(2) or 0)
    try:
        return int(re.sub(r'\D', '', u.findtext('별표번호') or '') or -1), int(re.sub(r'\D', '', u.findtext('별표가지번호') or '') or 0)
    except ValueError:
        return None


def table_list(root: ET.Element) -> str:
    """진단용: 이 조례의 별표 번호·제목 (처음 12개)"""
    out = []
    for u in root.findall('.//별표단위'):
        out.append(f"{flat(u.findtext('별표번호'))}/{flat(u.findtext('별표가지번호'))} {flat(u.findtext('별표제목'))[:40]} ({flat(u.findtext('별표첨부파일구분'))})")
    return '; '.join(out[:12]) or '별표 없음'


def unit_raw(u: ET.Element) -> tuple[str | None, str | None]:
    """별표단위 하나의 글 전체 (여러 별표가 한 파일이면 나누지 않은 채로)"""
    txt = (u.findtext('별표내용') or '').strip()
    if txt:
        return txt, None
    url = (u.findtext('별표첨부파일명') or '').strip()
    if not url.startswith('http'):
        return None, '별표 파일 주소가 없음'
    data = fetch(url)
    if data[:2] == b'PK':
        t = hwpx_text(data)
        return (t, None) if t else (None, '별표 파일(hwpx)에서 글을 찾지 못함')
    if data[:4] == bytes([0xD0, 0xCF, 0x11, 0xE0]):
        t = hwp_text(data)
        return (t, None) if t else (None, '별표 파일(hwp)에서 글을 읽지 못함 (배포용·암호 문서일 수 있음)')
    return None, '별표가 hwp·hwpx가 아니라 글을 읽지 못함'


# 줄 맨 앞의 별표 머리: '[별표 3]', '〔별표 3의2〕', '【별표 4】', '별표 5' (짧은 줄)
# 괄호 없는 '별표 5'는 그 줄에 번호만 있거나 바로 '<개정'·'(제○조'·괄호가 올 때만 — '별표 5 제1호 각 목의 건축물'처럼 본문이 줄을 넘어 온 것은 아님(고창·순창)
TABLE_HEAD = re.compile(r'^\s*[\[〔【(]\s*별표\s*(\d+)(?:\s*의\s*(\d+))?\s*[\]〕】)](?!\s*제\s*\d+\s*호)|^\s*별표\s*(\d+)(?:\s*의\s*(\d+))?(?!\s*제\s*\d+\s*호)(?=\s|$|<|\()')


def split_tables(text: str) -> dict:
    """여러 별표가 든 글 → {(번호, 가지): {'title', 'text'}} (머리가 둘 이상일 때만)"""
    lines = text.split('\n')
    heads = []
    for i, ln in enumerate(lines):
        # 괄호 머리('[별표 7] [전문개정 …] <개정 …>' — 광양)는 길어도 머리, 괄호 없는 머리는 짧은 줄만
        if len(ln.strip()) > 90 and not re.match(r'^\s*[\[〔【(]\s*별표', ln):
            continue
        m = TABLE_HEAD.match(ln)
        if m:
            n = int(m.group(1) or m.group(3))
            b = int(m.group(2) or m.group(4) or 0)
            heads.append((i, n, b))
    if len({(n, b) for _, n, b in heads}) < 2:
        return {}
    out = {}
    for k, (i, n, b) in enumerate(heads):
        j = heads[k + 1][0] if k + 1 < len(heads) else len(lines)
        body = '\n'.join(lines[i:j]).strip()
        title = ' '.join(x.strip() for x in lines[i:i + 3] if x.strip())[:160]
        if (n, b) not in out:
            out[(n, b)] = {'title': title, 'text': body}
    return out


_ALL_TABLES: dict = {}


def all_tables(root: ET.Element) -> dict:
    """조례의 별표 전부 {(번호, 가지): {'title', 'text'}} — 한 번만 받음 (서식·별지만 든 파일은 뺌)
    캐시는 조문 트리 자체도 붙잡아 둠: id()만 쓰면 다 쓴 트리의 번호를 다른 조례가 물려받아 남의 별표가 나옴(2026-11-22 배포에서 보성)"""
    key = id(root)
    hit = _ALL_TABLES.get(key)
    if hit is not None and hit[0] is root:
        return hit[1]
    out: dict = {}
    for u in root.findall('.//별표단위'):
        title = flat(u.findtext('별표제목'))
        if re.search(r'서식|별지', title) and not re.search(r'별표', title):
            continue
        nb = unit_no(u)
        t, why = unit_raw(u)
        if not t:
            if nb and nb not in out:
                out[nb] = {'title': title, 'text': '', 'why': why}
            continue
        parts = split_tables(t)
        # 앞서 글을 못 읽은 번호(순창 '[별표 3] 주차방법…')가 뒤의 진짜 별표를 막지 않게: 글이 있는 쪽이 이김
        def put(k, v):
            if k not in out or not out[k].get('text'):
                out[k] = v
        if parts:
            for k, v in parts.items():
                put(k, v)
        elif nb:
            put(nb, {'title': title, 'text': section_of(t, nb[0])})
    _ALL_TABLES[key] = (root, out)
    return out


def table_text(root: ET.Element, no: int) -> tuple[str | None, str, str | None]:
    """별표 no의 글: (글, 제목, 못 읽은 까닭) — 한 파일에 여러 별표가 든 조례도 나눠서 찾음"""
    got = all_tables(root).get((no, 0))
    if got and got.get('text'):
        return got['text'], got['title'], None
    if got:
        return None, got['title'], got.get('why') or '글이 없음'
    for u in root.findall('.//별표단위'):
        title = flat(u.findtext('별표제목'))
        if re.search(r'서식|별지', title):
            continue
        tm = re.match(r'\[?\s*별표\s*(\d+)(?:\s*의\s*(\d+))?\s*\]?', title)
        if tm:
            n, branch = int(tm.group(1)), int(tm.group(2) or 0)
        else:
            try:
                n = int(re.sub(r'\D', '', u.findtext('별표번호') or '') or -1)
                branch = int(re.sub(r'\D', '', u.findtext('별표가지번호') or '') or 0)
            except ValueError:
                continue
        if n != no or branch:
            continue
        t, why = unit_text(u, no)
        return t, title, why
    return None, '', f'별표 {no}를 찾지 못함'


def refd_tables(root: ET.Element, text: str, limit: int = 20000) -> dict:
    """조문 글이 가리키는 별표('별표 3과 같다')의 글"""
    out = {}
    for m in re.finditer(r'별표\s*(\d+)(?!\s*의\s*\d)', text):
        n = int(m.group(1))
        if str(n) in out:
            continue
        t, title, why = table_text(root, n)
        out[str(n)] = {'title': title, 'text': (t or '')[:limit], **({'why': why} if why else {})}
    return out


def pick_articles(arts: list[dict], pattern: str, limit: int = 4000) -> list[dict]:
    return [{'article': a['no'], 'title': a['title'], 'text': a['text'][:limit]} for a in arts if re.search(pattern, a['title'])]


ZONE_USE_TITLE = re.compile(r'지역\s*안?\s*에서\s*건축\s*(할|하는)?\s*수\s*(있는|없는)|건축할\s*수\s*(있는|없는)\s*건축물|건축제한')


def zone_use_tables(root: ET.Element) -> tuple[list[dict], list[str]]:
    """도시계획 조례의 '○○지역안에서 건축할 수 있는(없는) 건축물' 별표들 (묶음 F2) — 제목이 '[별표 2]'뿐이면 글 첫머리로 가림"""
    out: list[dict] = []
    issues: list[str] = []
    for (n, b), v in sorted(all_tables(root).items()):
        head = v['title'] + ' ' + (v.get('text') or '')[:300]
        if not ZONE_USE_TITLE.search(head) or not re.search(r'지역', head):
            continue
        if v.get('text'):
            # 제목이 번호뿐이면 글 첫 줄들을 제목으로
            title = v['title'] if ZONE_USE_TITLE.search(v['title']) else ' '.join(v['text'].split('\n')[:3])[:160]
            out.append({'no': n, 'branch': b, 'title': title, 'text': v['text'][:20000]})
        else:
            issues.append(f"용도지역 건축제한 별표 {n}({v['title'][:30]}): {v.get('why')}")
    return out, issues


def building_values(root: ET.Element, arts: list[dict]) -> tuple[dict, list[str]]:
    out: dict = {}
    issues: list[str] = []
    for a in arts:
        if re.search(r'대지\s*안\S?\s*공지', a['title']):
            m = re.search(r'별표\s*(\d+)', a['text'])
            entry = {'article': a['no'], 'title': a['title'], 'text': a['text'][:1500]}
            if m:
                t, ttitle, why = table_text(root, int(m.group(1)))
                if not t:
                    alt = next((k[0] for k, v in all_tables(root).items() if v.get('text') and re.search(r'대지\s*안?\S?\s*공지|대지의\s*공지', v['title'] + v['text'][:200])), None)
                    if alt is not None and alt != int(m.group(1)):
                        t, ttitle, why = table_text(root, alt)
                entry['table'] = f'별표 {m.group(1)}' + (f' {ttitle}' if ttitle else '')
                if t:
                    entry['tableText'] = t[:12000]
                else:
                    issues.append(f"대지 안의 공지 {entry['table']}: {why}" + (f' — 별표 목록: {table_list(root)}' if '찾지 못함' in (why or '') else ''))
            out['setback'] = entry
            break
    else:
        issues.append('대지 안의 공지 조문을 찾지 못함')
    for a in arts:
        if '일조' in a['title']:
            out['sunlight'] = {'article': a['no'], 'title': a['title'], 'text': a['text'][:3000]}
            break
    # 묶음 F2: 조경·공개공지 조문과 그 조문이 가리키는 별표
    for key, pat in (('landscape', r'조경'), ('openSpace', r'공개\s*공지|공개\s*공간')):
        got = pick_articles(arts, pat)
        if got:
            out[key] = {'articles': got, 'tables': refd_tables(root, ' '.join(a['text'] for a in got))}
        else:
            issues.append(f"{'조경' if key == 'landscape' else '공개공지'} 조문을 찾지 못함")
    return out, issues


# ───────────────────────── 특별법 경과조치 (광주·전남 통합) ─────────────────────────

def transition_note() -> dict | None:
    root = api('lawSearch.do', target='law', query='전남광주통합특별시 설치를 위한 특별법', display=5)
    law = next((i for i in root.findall('.//law') if flat(i.findtext('법령명한글')) == '전남광주통합특별시 설치를 위한 특별법'), None)
    if law is None:
        return None
    mst = flat(law.findtext('법령일련번호'))
    b = api('lawService.do', target='law', MST=mst)
    found = []
    for e in b.iter():
        if e.tag not in ('부칙내용', '조문내용'):
            continue
        t = flat(''.join(e.itertext()))
        # 부칙은 한 덩어리로 오므로 '제n조(…)'마다 나눔
        for part in re.split(r'(?=제\d+조(?:의\d+)?\()', t):
            head = re.match(r'제\d+조(?:의\d+)?\(([^)]*)\)', part)
            title = head.group(1) if head else ''
            if re.search(r'조례|규칙', title) and re.search(r'경과|종전|효력|적용', title + part[:200]):
                found.append(part.strip())
            elif re.search(r'계획', title) and '경과' in title and len(part) > len(title) + 20:
                found.append(part.strip())
            elif '조례' in part and re.search(r'종전의\s*(광주광역시|전라남도)', part) and re.search(r'효력|본다', part):
                found.append(part.strip())
    found = sorted(set(found), key=len)[:4]
    return {
        'law': '전남광주통합특별시 설치를 위한 특별법',
        'effective': flat(law.findtext('시행일자')),
        'url': 'https://www.law.go.kr/법령/전남광주통합특별시설치를위한특별법',
        'excerpts': [t[:1200] for t in found],
    }


# ───────────────────────── 체크리스트가 근거로 드는 법령 조문 ─────────────────────────
# 앱의 체크리스트는 숫자 기준을 코드에 두되, 화면에는 지금 법령센터의 조문 글과 시행일을 함께 보여 준다(바뀌었는지 사람이 볼 수 있게).

LAW_ARTICLES = {
    '국토의 계획 및 이용에 관한 법률': ['제54조', '제76조', '제84조'],
    '국토의 계획 및 이용에 관한 법률 시행령': ['제71조', '제84조', '제85조'],
    '건축법': ['제2조', '제11조', '제42조', '제43조', '제44조', '제46조', '제47조', '제49조', '제51조', '제55조', '제56조', '제58조', '제60조', '제61조', '제64조'],
    '건축법 시행령': ['제2조', '제27조', '제27조의2', '제28조', '제31조', '제34조', '제35조', '제46조', '제80조의2', '제86조', '제119조'],
    # 묶음 E4: 나머지 법
    '주차장법': ['제19조'],
    '주차장법 시행령': ['제6조'],
    '장애인ㆍ노인ㆍ임산부 등의 편의증진 보장에 관한 법률': ['제7조'],
    '녹색건축물 조성 지원법': ['제14조'],
    '녹색건축물 조성 지원법 시행령': ['제10조'],
    '문화예술진흥법': ['제9조'],
    '문화예술진흥법 시행령': ['제12조'],
    '교육환경 보호에 관한 법률': ['제8조', '제9조'],
    '문화유산의 보존 및 활용에 관한 법률': ['제13조'],
    # 묶음 F2: 공동주택 진입도로·주차
    '주택건설기준 등에 관한 규정': ['제25조', '제27조'],
}

# 법령 별표 (용도별 기준 표 — 화면에서 고른 용도 줄을 뽑아 보여 줌)
LAW_TABLES = {
    '주차장법 시행령': [1],
    '장애인ㆍ노인ㆍ임산부 등의 편의증진 보장에 관한 법률 시행령': [1, 2],
    # 묶음 F2: 용도지역 안에서 건축할 수 있는 건축물(별표 2~22) · 대지 안의 공지 법 범위(별표 2)
    '국토의 계획 및 이용에 관한 법률 시행령': list(range(2, 23)),
    '건축법 시행령': [2],
}


def find_law(name: str):
    root = api('lawSearch.do', target='law', query=name, display=20)
    return next((i for i in root.findall('.//law') if norm(i.findtext('법령명한글')) == norm(name)), None)


def same_law(old: dict | None, mst: str, key: str, nos: list) -> bool:
    """지난번과 일련번호가 같고 찾는 조문·별표도 다 있으면 다시 받지 않음"""
    return bool(old and mst and old.get('mst') == mst and all(str(n) in (old.get(key) or {}) and str(n) not in map(str, old.get('missing') or []) for n in nos))


def law_tables(prev: dict | None = None) -> dict:
    out = {}
    for name, nos in LAW_TABLES.items():
        law = find_law(name)
        if law is None:
            out[name] = {'error': '법령을 찾지 못함'}
            continue
        mst = flat(law.findtext('법령일련번호'))
        if same_law((prev or {}).get(name), mst, 'tables', nos):
            out[name] = prev[name]
            continue
        b = api('lawService.do', target='law', MST=mst)
        tables = {}
        for u in b.iter('별표단위'):
            title = flat(u.findtext('별표제목'))
            if re.search(r'서식|별지', title):
                continue
            try:
                n = int(re.sub(r'\D', '', u.findtext('별표번호') or '') or -1)
                br = int(re.sub(r'\D', '', u.findtext('별표가지번호') or '') or 0)
            except ValueError:
                continue
            if n not in nos or br or str(n) in tables:
                continue
            text = (u.findtext('별표내용') or '').strip()
            if not text:
                # 첨부 파일 주소: 이름에 '파일'·'링크'가 든 칸 중 주소인 것
                url = next((c.text.strip() for c in u if c.text and c.text.strip().startswith('http') and re.search(r'파일|링크', c.tag)), '')
                if url:
                    data = fetch(url)
                    text = (hwpx_text(data) if data[:2] == b'PK' else hwp_text(data) if data[:4] == bytes([0xD0, 0xCF, 0x11, 0xE0]) else None) or ''
            tables[str(n)] = {'title': title, 'text': text[:40000]}
        out[name] = {'mst': mst, 'effective': flat(law.findtext('시행일자')), 'url': 'https://www.law.go.kr/법령/' + name.replace(' ', ''), 'tables': tables,
                     'missing': [n for n in nos if str(n) not in tables or not tables[str(n)]['text']]}
        print(f"{name} 별표: {len([t for t in tables.values() if t['text']])}/{len(nos)}")
    return out


def law_articles(prev: dict | None = None) -> dict:
    out = {}
    for name, nos in LAW_ARTICLES.items():
        root = api('lawSearch.do', target='law', query=name, display=20)
        law = next((i for i in root.findall('.//law') if norm(i.findtext('법령명한글')) == norm(name)), None)
        if law is None:
            out[name] = {'error': '법령을 찾지 못함'}
            continue
        mst = flat(law.findtext('법령일련번호'))
        if same_law((prev or {}).get(name), mst, 'articles', nos):
            out[name] = prev[name]
            continue
        b = api('lawService.do', target='law', MST=mst)
        arts = {}
        for jo in b.findall('.//조문단위'):
            if (jo.findtext('조문여부') or '').strip() not in ('', '조문'):
                continue
            no = (jo.findtext('조문번호') or '').strip()
            br = (jo.findtext('조문가지번호') or '').strip()
            key = f'제{no}조' + (f'의{br}' if br and br != '0' else '')
            if key not in nos:
                continue
            # 조문 글 = 조문내용 + 항·호·목 (번호·시행일 같은 칸은 빼고)
            text = flat(' '.join(''.join(e.itertext()) for e in jo.iter() if e.tag in ('조문내용', '항내용', '호내용', '목내용')))
            arts[key] = {'title': flat(jo.findtext('조문제목')), 'text': text[:6000]}
        out[name] = {
            'mst': mst,
            'effective': flat(law.findtext('시행일자')),
            'url': 'https://www.law.go.kr/법령/' + name.replace(' ', ''),
            'articles': arts,
            'missing': [n for n in nos if n not in arts],
        }
        print(f"{name}: 조문 {len(arts)}/{len(nos)} (시행 {out[name]['effective']})")
    return out


# ───────────────────────── 지자체 하나 ─────────────────────────

# 조례 갈래마다 (찾을 말, 이름 꼴) — 앞에 지자체 이름이 붙음
KINDS = {
    # 군은 '○○군 계획 조례'·'○○군 관리계획 조례'(장흥·무안)처럼 이름이 여러 꼴
    'urban': ('도시계획', ['도시계획 조례', '계획 조례', '군계획', '도시 군계획', '관리계획'], r'(?:도시|군|시|도시군|도시시|관리)?계획조례'),
    'building': ('건축', ['건축 조례', '건축조례'], r'건축조례'),
    # 묶음 F2: 주차장 조례 — 부설주차장 설치기준(조례로 강화한 별표)
    'parking': ('주차장', ['주차장 조례', '주차장'], r'(시|군)?주차장(설치및관리운영|설치및관리|설치및운영|의설치및관리|설치·관리)?(에관한)?조례'),
}


def find_kind(r: dict, kind: str) -> tuple[dict | None, list[str]]:
    """새 지자체 이름(newer)이 있으면 그것부터, 없으면 원래 이름으로. (찾은 조례, 못 찾았을 때 같은 지자체의 다른 조례 이름)"""
    _, queries, pattern = KINDS[kind]
    names: list[str] = []
    for who in ([r['newer']] if r.get('newer') else []) + [r]:
        got = find_ordinance(who['name'], who['org'], [f"{who['name']} {q}" for q in queries], re.escape(norm(who['name'])) + pattern)
        if got:
            return {**got, 'org': who['org']}, []
        names += last_candidates()
    return None, names[:12]


def region_entry(r: dict, prev: dict | None = None) -> dict:
    issues: list[str] = []
    entry = {k: v for k, v in r.items() if k not in ('org', 'newer')}

    found: dict = {}
    kept: list[str] = []
    for kind, (label, _, _) in KINDS.items():
        got, names = find_kind(r, kind)
        found[kind] = got
        if not got and (prev or {}).get(kind):
            # 이름이 바뀌거나 없어진 것 — 지난 조례를 버리지 않고 밝힘 (2026-12-20 표에서 광주 도시계획 조례가 말없이 빠졌음)
            old = prev[kind]
            kept.append(kind)
            issues.append(f"{label} 조례를 이번에 찾지 못해 지난 표의 '{old.get('name')}'(시행 {old.get('effective')})을 씀" + (f" (같은 지자체의 다른 조례: {', '.join(names)})" if names else ''))
        elif not got:
            issues.append(f'{label} 조례를 찾지 못함' + (f" (같은 지자체의 다른 조례: {', '.join(names)})" if names else ''))
    urban, building, parking = found['urban'], found['building'], found['parking']
    entry['org'] = (urban or building or {}).get('org') or (prev or {}).get('org') or r['org']

    # 셋 다 지난번과 같은 판이면 본문·별표를 다시 받지 않음
    if prev and all(found.values()) and not any('찾지 못해 지난 표의' in i for i in prev.get('issues', [])) and all((prev.get(k) or {}).get('mst') == (v or {}).get('mst') for k, v in found.items()):
        return {**{k: v for k, v in prev.items() if k not in ('stale', 'staleReason')}, 'reused': True}

    if urban:
        root = body(urban['mst'])
        arts = articles(root)
        bcr, used_b = urban_values(arts, '건폐율')
        far, used_f = urban_values(arts, '용적률')
        urban.update({'url': ordin_link(urban['mst']), 'bcr': bcr, 'far': far, 'from': used_b + used_f})
        # 묶음 F2: 용도지역별 건축할 수 있는(없는) 건축물 별표 · 경관/고도지구 조문
        zt, zi = zone_use_tables(root)
        urban['zoneUses'] = zt
        issues += zi
        if not zt:
            issues.append('용도지역 건축제한 별표를 찾지 못함 — 별표 목록: ' + table_list(root))
        sc = pick_articles(arts, r'경관지구|고도지구|미관지구')
        if sc:
            urban['scenic'] = {'articles': sc, 'tables': refd_tables(root, ' '.join(a['text'] for a in sc))}
        if not bcr:
            issues.append('용도지역별 건폐율을 조문에서 읽지 못함')
        if not far:
            issues.append('용도지역별 용적률을 조문에서 읽지 못함')
        entry['urban'] = urban

    if building:
        root = body(building['mst'])
        vals, more = building_values(root, articles(root))
        building.update({'url': ordin_link(building['mst']), **vals})
        issues += more
        entry['building'] = building

    if parking:
        root = body(parking['mst'])
        arts = articles(root)
        got = pick_articles(arts, r'부설주차장', 3000)
        parking.update({'url': ordin_link(parking['mst']), 'articles': got, 'tables': refd_tables(root, ' '.join(a['text'] for a in got), 30000)})
        if not got:
            issues.append('주차장 조례에서 부설주차장 조문을 찾지 못함')
        entry['parking'] = parking

    for kind in kept:
        entry[kind] = prev[kind]
    entry['issues'] = issues
    return entry


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    ap.add_argument('--prev', default='')
    ap.add_argument('--max-age-days', type=float, default=7)
    ap.add_argument('--keep', action='store_true', help='지난 표가 있으면 새로 받지 않음 (보통 배포)')
    ap.add_argument('--force', action='store_true')
    ap.add_argument('--only', default='', help='지자체 이름(쉼표) — 시험용')
    ap.add_argument('--budget-min', type=float, default=30, help='이 시간이 지나면 받은 데까지 저장하고 멈춤')
    a = ap.parse_args()
    # 멈추거나 시간이 넘어도 어디까지 했는지 기록에 남게
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(line_buffering=True)

    prev = None
    if a.prev and os.path.exists(a.prev):
        try:
            with open(a.prev, encoding='utf-8') as f:
                prev = json.load(f)
            if prev.get('version') != VERSION:
                prev = None
        except (ValueError, OSError):
            prev = None

    now = dt.datetime.now(dt.timezone.utc)

    def save(table: dict) -> None:
        with open(a.out, 'w', encoding='utf-8', errors='replace') as f:
            json.dump(table, f, ensure_ascii=False, separators=(',', ':'))

    if prev and a.keep and not a.force and not a.only:
        print(f"지난 표({prev['checkedAt'][:10]})를 그대로 씀")
        save(prev)
        return 0

    if not OC:
        print('LAW_OC가 없어 새로 받지 않음' + (' — 지난 표를 그대로 씀' if prev else ''))
        if prev:
            save(prev)
        return 0

    if prev and 'lawsCheckedAt' not in prev:
        # 예전 모양의 표: 받은 날이 표에 하나뿐 — 지자체와 법령에 나눠 적음
        prev['lawsCheckedAt'] = prev['checkedAt']
        for r in prev.get('regions', []):
            if not r.get('stale'):
                r.setdefault('checkedAt', prev['checkedAt'])

    prev_by_id = {r['id']: r for r in (prev or {}).get('regions', [])}
    only = {x.strip() for x in a.only.split(',') if x.strip()}
    wanted = [r for r in REGIONS if not only or r['name'] in only]

    def seen_at(r: dict) -> str:
        return (prev_by_id.get(r['id']) or {}).get('checkedAt') or ''

    def young(at: str) -> bool:
        return bool(at) and (now - dt.datetime.fromisoformat(at)).total_seconds() / 86400 < a.max_age_days

    # 오래된 곳부터 — 도중에 멈춰도 다음번에 남은 곳을 먼저 받게
    todo = sorted((r for r in wanted if a.force or a.only or not young(seen_at(r))), key=seen_at)
    # 법령(조문·별표·특별법)을 받은 날도 따로 — 지자체만 새로 받고 법령은 옛것인데 다 새것처럼 보이지 않게
    laws_at = (prev or {}).get('lawsCheckedAt') or ''
    need_laws = a.force or not young(laws_at)
    if prev and not todo and not need_laws:
        print('모두 새것 — 그대로 씀')
        save(prev)
        return 0
    GATE.reset(time.monotonic() + a.budget_min * 60)
    print(f'받을 곳 {len(todo)}곳 (넉넉잡아 {a.budget_min:g}분)')

    # 지자체 넷씩 함께 받음 (요청마다 0.3초 쉬는 것은 그대로) — 한 곳이 실패해도 나머지는 계속
    lock = threading.Lock()

    def one(r: dict) -> dict:
        try:
            e = region_entry(r, prev_by_id.get(r['id']))
            reused = e.pop('reused', False)
            e['checkedAt'] = now.isoformat(timespec='seconds')
            if reused:
                with lock:
                    print(f"{r['org']}: 바뀐 것 없음")
                return e
            with lock:
                print(f"{r['org']}: 건폐율 {len(e.get('urban', {}).get('bcr', {}))} · 용적률 {len(e.get('urban', {}).get('far', {}))} · 공지 {'있음' if e.get('building', {}).get('setback', {}).get('tableText') else '없음'}"
                  f" · 용도 별표 {len(e.get('urban', {}).get('zoneUses', []))} · 조경 {'있음' if e.get('building', {}).get('landscape') else '없음'} · 주차 {'있음' if e.get('parking') else '없음'} · 문제 {len(e['issues'])}")
                for i in e['issues']:
                    print('   -', i[:600])
            return e
        except Exception as ex:  # 한 곳이 실패해도 나머지는 계속
            msg = redact(str(ex))
            with lock:
                print(f"{r['org']}: 실패 — {msg}")
            old = prev_by_id.get(r['id'])
            return {**old, 'stale': True, 'staleReason': msg} if old else {**{k: v for k, v in r.items() if k != 'newer'}, 'issues': [f'받지 못함: {msg}'], 'stale': True}

    with ThreadPoolExecutor(max_workers=4) as pool:
        got = {r['id']: e for r, e in zip(todo, pool.map(one, todo))}
    # 순서는 REGIONS 그대로, 받지 않은 곳은 지난 표 그대로
    regions = [got.get(r['id']) or prev_by_id[r['id']] for r in wanted]

    old = prev or {}
    law_parts = {'transition': old.get('transition'), 'laws': old.get('laws'), 'lawTables': old.get('lawTables')}
    law_fails: list[str] = []
    if need_laws:
        for key, label, get in (('transition', '특별법 경과조치', transition_note), ('laws', '법령 조문', lambda: law_articles(old.get('laws'))),
                                ('lawTables', '법령 별표', lambda: law_tables(old.get('lawTables')))):
            try:
                law_parts[key] = get()
            except Exception as ex:
                law_fails.append(label)
                print(f'{label} 받기 실패:', redact(str(ex)))
        if not law_fails:
            laws_at = now.isoformat(timespec='seconds')

    out = {
        'version': VERSION,
        # 표의 받은 날 = 가장 오래된 것의 받은 날 (일부만 새로 받고 다 새것처럼 보이지 않게)
        'checkedAt': min([x['checkedAt'] for x in regions if x.get('checkedAt')] + ([laws_at] if laws_at else []), default=now.isoformat(timespec='seconds')),
        'lawsCheckedAt': laws_at,
        'source': SOURCE,
        **law_parts,
        'regions': regions,
    }
    save(out)
    ok = sum(1 for x in got.values() if not x.get('stale'))
    if law_fails:
        print(f"::warning::{'·'.join(law_fails)}을(를) 받지 못해 지난 것을 씀")
    lost = [f"{x['name']}: {i.split(' (같은')[0]}" for x in got.values() for i in x.get('issues', []) if re.search(r'^(도시계획|건축|주차장) 조례를', i)]
    if lost:
        print(f"::warning::찾지 못한 조례 — {' / '.join(lost)}")
    print(f'받을 {len(todo)}곳 중 {ok}곳 확인함 · 법령센터를 {GATE.calls}번 부름 → {a.out}')
    if GATE.why or ok < len(todo):
        # GitHub 실행 화면에 노란 알림으로
        print(f"::warning::조례 표 {len(todo) - ok}곳을 받지 못해 지난 표를 씀 — {GATE.why or '위 기록 참고'}")
    return 0


if __name__ == '__main__':
    sys.exit(main())
