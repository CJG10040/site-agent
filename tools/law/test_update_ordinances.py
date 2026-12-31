"""조례 표 받기 시험 — 법령센터를 부르지 않고 가짜 응답으로 (2026-12-31: 응답이 없을 때 60분을 넘겨 아무것도 저장하지 못하던 것)
돌리기: python -m unittest discover -s tools/law"""

import contextlib
import datetime as dt
import io
import json
import os
import sys
import tempfile
import time
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(__file__))
import update_ordinances as U  # noqa: E402




def ago(days: float) -> str:
    return (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=days)).isoformat(timespec='seconds')


def table(days=10.0) -> dict:
    regions = [{**{k: v for k, v in r.items()}, 'checkedAt': ago(days), 'issues': [],
                **{k: {'mst': f"{r['id']}-{k}", 'name': k} for k in ('urban', 'building', 'parking')}} for r in U.REGIONS]
    return {'version': U.VERSION, 'checkedAt': ago(days), 'source': '', 'transition': {'law': 'x'}, 'laws': {'a': 1}, 'lawTables': {'b': 1}, 'regions': regions}


class Refresh(unittest.TestCase):
    def run_main(self, prev: dict, args=(), **patches):
        with tempfile.TemporaryDirectory() as d:
            p, o = os.path.join(d, 'prev.json'), os.path.join(d, 'out.json')
            with open(p, 'w', encoding='utf-8') as f:
                json.dump(prev, f)
            log = io.StringIO()
            base = {'OC': 'test', 'transition_note': lambda: {'law': 'x'}, 'law_articles': lambda prev=None: prev, 'law_tables': lambda prev=None: prev}
            with contextlib.ExitStack() as st:
                for k, v in {**base, **patches}.items():
                    st.enter_context(mock.patch.object(U, k, v))
                st.enter_context(mock.patch.object(U.time, 'sleep', lambda s: None))
                st.enter_context(mock.patch.object(sys, 'argv', ['x', '--out', o, '--prev', p, *args]))
                st.enter_context(contextlib.redirect_stdout(log))
                self.assertEqual(U.main(), 0)
            with open(o, encoding='utf-8') as f:
                return json.load(f), log.getvalue()

    def finder(self, changed=()):
        """지난 표와 같은 일련번호를 돌려주는 찾기 (changed에 든 지자체만 새 번호)"""
        def find(name, org, queries, pattern):
            r = next((x for x in U.REGIONS if x['org'] == org), None)
            if r is None:
                return None  # 통합특별시가 아직 새로 만들지 않은 조례
            k = 'parking' if '주차장' in pattern else 'building' if '건축조례' in pattern else 'urban'
            return {'mst': f"{r['id']}-{k}" + ('-new' if r['name'] in changed else ''), 'name': k, 'id': '', 'effective': '', 'promulgated': ''}
        return find

    def test_no_answer_stops_soon_and_keeps_table(self):
        calls = []

        def dead(*a, **k):
            calls.append(1)
            raise TimeoutError('timed out')
        prev = table()
        with mock.patch.object(U.urllib.request, 'urlopen', dead):
            out, log = self.run_main(prev, ['--force'], transition_note=U.transition_note, law_articles=U.law_articles, law_tables=U.law_tables)
        self.assertLess(len(calls), 20)  # 예전에는 37곳 × 5번 넘게
        self.assertEqual([r['urban'] for r in out['regions']], [r['urban'] for r in prev['regions']])
        self.assertTrue(all(r['stale'] for r in out['regions']))
        self.assertEqual(out['laws'], prev['laws'])
        self.assertEqual(out['checkedAt'], prev['checkedAt'])
        self.assertIn('::warning::', log)

    def test_unchanged_not_downloaded_again(self):
        got = []

        def body(mst):
            got.append(mst)
            return U.ET.fromstring('<a/>')
        out, log = self.run_main(table(), ['--force'], find_ordinance=self.finder({'순천시'}), body=body)
        self.assertEqual(sorted(got), ['jn-순천시-building-new', 'jn-순천시-parking-new', 'jn-순천시-urban-new'])
        self.assertEqual([r['id'] for r in out['regions']], [r['id'] for r in U.REGIONS])
        self.assertNotIn('reused', json.dumps(out))
        self.assertGreater(out['checkedAt'], ago(1))
        self.assertNotIn('::warning::', log)

    def test_out_of_time_saves_what_it_got_then_resumes(self):
        find = self.finder()
        done = []

        def slow(name, org, queries, pattern):
            U.GATE.check()
            if '주차장' in pattern:
                done.append(name)
                if len(done) == 10:
                    U.GATE.why = '정한 시간이 다 됨'
            return find(name, org, queries, pattern)
        first, log = self.run_main(table(), ['--max-age-days', '5'], find_ordinance=slow)
        ok = [r['name'] for r in first['regions'] if not r.get('stale')]
        self.assertTrue(6 <= len(ok) < 20, ok)
        self.assertIn('::warning::', log)
        self.assertLess(first['checkedAt'], ago(9))  # 덜 받은 표는 옛 날짜로
        asked = []

        def rest(name, *a):
            asked.append(name)
            return find(name, *a)
        second, _ = self.run_main(first, ['--max-age-days', '5'], find_ordinance=rest)
        self.assertEqual(set(asked) & set(ok), set())
        self.assertFalse(any(r.get('stale') or r.get('staleReason') for r in second['regions']))
        self.assertGreater(second['checkedAt'], ago(1))

    def test_new_city_ordinance_first_and_lost_one_kept(self):
        find = self.finder()

        def renamed(name, org, queries, pattern):
            gwangju = org in ('전남광주통합특별시', '(구)광주광역시')
            if gwangju and '계획조례' in pattern:
                return {'mst': 'NEW', 'name': '전남광주통합특별시 도시계획 조례', 'id': '', 'effective': '20261217', 'promulgated': ''} if name == '전남광주통합특별시' else None
            if gwangju and '주차장' in pattern:
                return None
            return find(name, org, queries, pattern)
        prev = table()
        del prev['regions'][0]['urban']
        out, log = self.run_main(prev, ['--force'], find_ordinance=renamed, body=lambda mst: U.ET.fromstring('<a/>'))
        g = out['regions'][0]
        self.assertEqual((g['urban']['mst'], g['org']), ('NEW', '전남광주통합특별시'))
        self.assertEqual(g['parking']['mst'], 'gwangju-parking')
        self.assertIn('지난 표의', ' '.join(g['issues']))
        self.assertNotIn('newer', g)
        self.assertIn('::warning::찾지 못한 조례 — 광주광역시: 주차장 조례를', log)

    def test_fresh_table_calls_nothing(self):
        def no(*a, **k):
            raise AssertionError('부르면 안 됨')
        prev = table(1)
        out, _ = self.run_main(prev, ['--max-age-days', '5'], find_ordinance=no, transition_note=no, law_articles=no, law_tables=no)
        self.assertEqual({k: v for k, v in out.items() if k != 'lawsCheckedAt'}, prev)
        self.assertEqual(out['lawsCheckedAt'], prev['checkedAt'])

    def test_first_run_cut_short_is_continued(self):
        """지난 표 없이 일부만 받은 표: 받지 못한 곳이 있으면 다음에 이어받고, 결과에 찾기용 칸이 남지 않음"""
        find = self.finder()

        def some(name, org, queries, pattern):
            if org.endswith(('목포시', '여수시')) or '광주광역시' in org:
                raise RuntimeError('끊김')
            return find(name, org, queries, pattern)
        first, _ = self.run_main({'version': -1}, find_ordinance=some, body=lambda mst: U.ET.fromstring('<a/>'))
        self.assertEqual([r['name'] for r in first['regions'] if not r.get('checkedAt')], ['광주광역시', '목포시', '여수시'])
        self.assertNotIn('newer', json.dumps(first))
        asked = set()

        def rest(name, *a):
            asked.add(name)
            return find(name, *a)
        second, _ = self.run_main(first, ['--max-age-days', '5'], find_ordinance=rest, body=lambda mst: U.ET.fromstring('<a/>'))
        self.assertEqual(asked, {'전남광주통합특별시', '광주광역시', '목포시', '여수시'})
        self.assertTrue(all(r.get('checkedAt') for r in second['regions']))

    def test_laws_failing_keeps_old_date_and_retries(self):
        def no(*a, **k):
            raise RuntimeError('끊김')
        prev = table()
        first, log = self.run_main(prev, ['--max-age-days', '5'], find_ordinance=self.finder(), law_tables=no)
        self.assertEqual(first['checkedAt'], prev['checkedAt'])
        self.assertEqual(first['lawTables'], prev['lawTables'])
        self.assertIn('::warning::법령 별표', log)
        second, _ = self.run_main(first, ['--max-age-days', '5'], find_ordinance=no)  # 지자체는 새것이라 안 부르고 법령만
        self.assertGreater(second['checkedAt'], ago(1))

    def test_first_run_without_laws_retries_them(self):
        def no(*a, **k):
            raise RuntimeError('끊김')
        first, _ = self.run_main({'version': -1}, find_ordinance=self.finder(), body=lambda mst: U.ET.fromstring('<a/>'), law_tables=no)
        self.assertIsNone(first['lawTables'])
        second, _ = self.run_main(first, ['--max-age-days', '5'], find_ordinance=no, law_tables=lambda prev=None: {'b': 2})
        self.assertEqual(second['lawTables'], {'b': 2})

    def test_old_table_shape_keeps_old_date_when_one_fails(self):
        prev = table()
        for r in prev['regions']:
            del r['checkedAt']
        find = self.finder()

        def one_fails(name, *a):
            if name == '목포시':
                raise RuntimeError('끊김')
            return find(name, *a)
        out, _ = self.run_main(prev, ['--max-age-days', '5'], find_ordinance=one_fails)
        self.assertEqual(out['checkedAt'], prev['checkedAt'])

    def test_ordinary_deploy_keeps_table(self):
        def no(*a, **k):
            raise AssertionError('부르면 안 됨')
        prev = table(400)
        out, _ = self.run_main(prev, ['--max-age-days', '5', '--keep'], find_ordinance=no, transition_note=no, law_articles=no, law_tables=no)
        self.assertEqual(out, prev)

    def test_deadline(self):
        U.GATE.reset(time.monotonic() - 1)
        with self.assertRaises(U.Stopped):
            U.fetch('https://example.invalid/')
        U.GATE.reset(None)

    def test_same_law(self):
        old = {'mst': '1', 'articles': {'제2조': {}}, 'missing': []}
        self.assertTrue(U.same_law(old, '1', 'articles', ['제2조']))
        self.assertFalse(U.same_law(old, '2', 'articles', ['제2조']))
        self.assertFalse(U.same_law(old, '1', 'articles', ['제2조', '제3조']))


if __name__ == '__main__':
    unittest.main()
