# -*- coding: utf-8 -*-
"""Handler tests that never call the upstream API and never need a key."""
from __future__ import annotations

import base64
import json
import os
import unittest
from unittest import mock

import index


ORIGIN = "https://macshi716.github.io"


def event(method="POST", origin=ORIGIN, body=None, ip="203.0.113.10"):
    raw = "" if body is None else json.dumps(body, ensure_ascii=False)
    return {
        "requestContext": {"http": {"method": method, "sourceIp": ip}},
        "headers": {"Origin": origin, "Content-Type": "application/json"},
        "body": raw,
        "isBase64Encoded": False,
    }


def call(evt):
    result = index.handler(evt, None)
    payload = result.get("body") or ""
    data = json.loads(payload) if payload else None
    return result["statusCode"], result.get("headers") or {}, data


class RelayTests(unittest.TestCase):
    def setUp(self):
        index._hits.clear()
        self.environ = mock.patch.dict("os.environ", {"ZHIPU_API_KEY": ""}, clear=False)
        self.environ.start()

    def tearDown(self):
        self.environ.stop()
        index._hits.clear()

    def test_options_cors(self):
        status, headers, _ = call(event("OPTIONS"))
        self.assertEqual(status, 204)
        self.assertEqual(headers.get("Access-Control-Allow-Origin"), ORIGIN)

    def test_options_rejects_other_origin(self):
        status, headers, _ = call(event("OPTIONS", origin="https://evil.example"))
        self.assertEqual(status, 403)
        self.assertNotIn("Access-Control-Allow-Origin", headers)

    def test_localhost_origin_allowed(self):
        status, headers, data = call(event(origin="http://localhost:3000", body={"task": "recipes"}))
        self.assertEqual(headers.get("Access-Control-Allow-Origin"), "http://localhost:3000")
        self.assertEqual(status, 400)
        self.assertEqual(data["error"], "bad_request")

    def test_loopback_origin_allowed(self):
        status, headers, _ = call(event(origin="http://127.0.0.1:4173", body={"task": "recipes", "ingredients": "두부", "servings": 2, "cookMinutes": 20}))
        self.assertEqual(headers.get("Access-Control-Allow-Origin"), "http://127.0.0.1:4173")
        self.assertEqual(status, 503)

    def test_rejects_github_io_path_as_origin(self):
        # Origins never include a path; a spoofed value must not pass.
        status, headers, _ = call(event(origin="https://macshi716.github.io/NutriVibeAI", body={"task": "recipes"}))
        self.assertEqual(status, 403)
        self.assertNotIn("Access-Control-Allow-Origin", headers)

    def test_rejects_disallowed_origin_on_post(self):
        status, _, data = call(event(origin="https://example.com", body={"task": "recipes"}))
        self.assertEqual(status, 403)
        self.assertEqual(data["error"], "origin_not_allowed")

    def test_get_forbidden(self):
        status, _, data = call(event("GET"))
        self.assertEqual(status, 403)
        self.assertEqual(data["error"], "method_not_allowed")

    def test_bad_json(self):
        evt = event()
        evt["body"] = "{not-json"
        status, _, data = call(evt)
        self.assertEqual(status, 400)
        self.assertEqual(data["error"], "bad_request")

    def test_unknown_task(self):
        status, _, data = call(event(body={"task": "ask", "question": "hi"}))
        self.assertEqual(status, 400)
        self.assertEqual(data["error"], "bad_request")

    def test_missing_key_is_not_configured(self):
        status, _, data = call(event(body={"task": "recipes", "ingredients": "두부, 달걀", "servings": 2, "cookMinutes": 20}))
        self.assertEqual(status, 503)
        self.assertEqual(data["error"], "not_configured")
        self.assertNotIn("ZHIPU", json.dumps(data))

    def test_payload_too_large(self):
        evt = event()
        evt["body"] = "x" * (index.MAX_BODY_BYTES + 1)
        status, _, data = call(evt)
        self.assertEqual(status, 413)
        self.assertEqual(data["error"], "payload_too_large")

    def test_rate_limit(self):
        body = {"task": "recipes", "ingredients": "두부", "servings": 2, "cookMinutes": 20}
        last = None
        for i in range(index.RATE_LIMIT + 1):
            last = call(event(body=body, ip="198.51.100.7"))
        self.assertEqual(last[0], 429)
        self.assertEqual(last[2]["error"], "rate_limited")

    def test_vision_rejects_oversize_image(self):
        big = base64.b64encode(b"\x00" * (index.MAX_IMAGE_BYTES + 1)).decode("ascii")
        status, _, data = call(event(body={"task": "vision", "image": "data:image/jpeg;base64," + big}))
        self.assertEqual(status, 400)
        self.assertEqual(data["error"], "bad_request")

    def test_vision_rejects_svg(self):
        svg = base64.b64encode(b"<svg xmlns='http://www.w3.org/2000/svg'></svg>").decode("ascii")
        status, _, data = call(event(body={"task": "vision", "mimeType": "image/svg+xml", "image": svg}))
        self.assertEqual(status, 400)

    def test_chat_does_not_forward_upstream_body(self):
        class FakeError(Exception):
            code = 500
            def read(self):
                return b'{"error":{"message":"secret-upstream-trace"}}'

        def fake_urlopen(*args, **kwargs):
            raise index.urllib.error.HTTPError(
                url="https://open.bigmodel.cn/api/paas/v4/chat/completions",
                code=500,
                msg="err",
                hdrs=None,
                fp=__import__("io").BytesIO(b'{"error":{"message":"secret-upstream-trace"}}'),
            )

        with mock.patch.dict("os.environ", {"ZHIPU_API_KEY": "dummy-key"}):
            with mock.patch("index.urllib.request.urlopen", side_effect=fake_urlopen):
                status, _, data = call(event(body={
                    "task": "recipes",
                    "ingredients": "두부, 달걀",
                    "servings": 2,
                    "cookMinutes": 20,
                }))
        self.assertEqual(status, 502)
        self.assertEqual(data, {"error": "upstream"})
        blob = json.dumps(data)
        self.assertNotIn("secret-upstream-trace", blob)
        self.assertNotIn("dummy-key", blob)

    def test_successful_recipes_uses_primary_then_parses(self):
        payload = {
            "choices": [{
                "message": {
                    "content": json.dumps({
                        "recipes": [{
                            "title": "두부조림",
                            "description": "간단한 반찬입니다.",
                            "ingredients": [{"name": "두부", "amount": "200g"}],
                            "steps": ["두부를 굽습니다.", "양념에 조립니다."],
                            "cookMinutes": 15,
                            "servings": 2,
                            "nutrition": {"calories": 200, "protein": 12, "carbs": 8, "fat": 10},
                        }]
                    }, ensure_ascii=False)
                }
            }]
        }

        class FakeResp:
            def read(self):
                return json.dumps(payload).encode("utf-8")
            def __enter__(self):
                return self
            def __exit__(self, *args):
                return False

        with mock.patch.dict("os.environ", {"ZHIPU_API_KEY": "dummy-key"}):
            with mock.patch("index.urllib.request.urlopen", return_value=FakeResp()):
                status, _, data = call(event(body={
                    "task": "recipes",
                    "ingredients": "두부",
                    "servings": 2,
                    "cookMinutes": 20,
                }))
        self.assertEqual(status, 200)
        self.assertEqual(data["provider"], "zhipu")
        self.assertEqual(data["recipes"][0]["title"], "두부조림")
        self.assertFalse(data["usedMock"])


def _has_han(text):
    return any("\u4e00" <= ch <= "\u9fff" for ch in text)


def _recipe_json(title, name="牛肉", step="把牛肉炒熟。", amount="200g", description=None):
    if description is None:
        description = "简单的家常菜。" if _has_han(title + name + step) else "간단한 가정식입니다."
    return json.dumps({
        "recipes": [{
            "title": title,
            "description": description,
            "ingredients": [{"name": name, "amount": amount}],
            "steps": [step, "装盘。" if _has_han(title + name + step) else ("Serve." if description.isascii() else "접시에 담습니다.")],
            "cookMinutes": 15,
            "servings": 2,
            "nutrition": {"calories": 400, "protein": 30, "carbs": 20, "fat": 15},
        }]
    }, ensure_ascii=False)


class RecipeLocaleTests(unittest.TestCase):
    BODY = {"task": "recipes", "ingredients": "牛肉, 青菜, 米饭, 面条", "servings": 2, "cookMinutes": 20}

    def setUp(self):
        index._hits.clear()
        self.environ = mock.patch.dict("os.environ", {"ZHIPU_API_KEY": "dummy-key"}, clear=False)
        self.environ.start()

    def tearDown(self):
        self.environ.stop()
        index._hits.clear()

    def run_recipes(self, replies, locale=None):
        """replies: list of (text, err) returned per call, in call order."""
        calls = []
        lock = __import__("threading").Lock()

        def fake_chat(messages, models, max_tokens, temperature, **kwargs):
            with lock:
                calls.append({"messages": messages, "max_tokens": max_tokens, "kwargs": kwargs})
                n = len(calls) - 1
            return replies[n % len(replies)]

        body = dict(self.BODY)
        if locale is not None:
            body["locale"] = locale
        with mock.patch.object(index, "_chat", side_effect=fake_chat):
            status, _, data = call(event(body=body))
        return status, data, calls

    def test_zh_prompt_and_system_are_chinese_and_fan_out(self):
        status, data, calls = self.run_recipes([(_recipe_json("牛肉炒青菜"), None)], locale="zh")
        self.assertEqual(status, 200)
        self.assertEqual(len(calls), index.RECIPE_FANOUT)
        for c in calls:
            system, user = c["messages"][0]["content"], c["messages"][1]["content"]
            self.assertIn("简体中文", system)
            self.assertIn("牛肉, 青菜, 米饭, 面条", user)
            self.assertIn("20 分钟", user)
            self.assertIn("2 人", user)
            self.assertIsNone(index._HANGUL.search(user))
            self.assertLessEqual(c["max_tokens"], index.RECIPE_MAX_TOKENS)
        prompts = {c["messages"][1]["content"] for c in calls}
        self.assertEqual(len(prompts), index.RECIPE_FANOUT)
        self.assertEqual(data["locale"], "zh")

    def test_default_locale_is_korean_formal(self):
        status, data, calls = self.run_recipes([(_recipe_json("소고기볶음", "소고기", "소고기를 볶습니다."), None)])
        self.assertEqual(status, 200)
        self.assertEqual(data["locale"], "ko")
        user = calls[0]["messages"][1]["content"]
        self.assertIn("보유 식재료", user)
        self.assertIn("합쇼체", user)
        self.assertIn("높임말", calls[0]["messages"][0]["content"])

    def test_unknown_locale_falls_back_to_korean(self):
        status, data, _ = self.run_recipes([(_recipe_json("소고기볶음", "소고기", "소고기를 볶습니다."), None)], locale="fr")
        self.assertEqual(status, 200)
        self.assertEqual(data["locale"], "ko")

    def test_en_prompt(self):
        status, data, calls = self.run_recipes([(_recipe_json("Beef stir-fry", "beef", "Stir-fry the beef.", description="A simple home dish."), None)], locale="en")
        self.assertEqual(status, 200)
        self.assertIn("English", calls[0]["messages"][0]["content"])
        self.assertIn("Ingredients on hand", calls[0]["messages"][1]["content"])

    def test_wrong_language_recipe_is_dropped(self):
        # zh request answered in Korean by every call -> nothing usable
        status, data, _ = self.run_recipes([(_recipe_json("소고기볶음", "소고기", "소고기를 볶습니다."), None)], locale="zh")
        self.assertEqual(status, 502)
        self.assertEqual(data, {"error": "upstream"})

    def test_korean_with_han_characters_is_dropped(self):
        status, _, _ = self.run_recipes([(_recipe_json("牛肉볶음", "소고기", "소고기를 볶습니다."), None)], locale="ko")
        self.assertEqual(status, 502)

    def test_duplicates_are_merged(self):
        status, data, _ = self.run_recipes([(_recipe_json("牛肉炒青菜"), None)], locale="zh")
        self.assertEqual(status, 200)
        self.assertEqual([r["title"] for r in data["recipes"]], ["牛肉炒青菜"])

    def test_partial_failure_still_returns_recipes(self):
        replies = [
            (_recipe_json("牛肉炒青菜"), None),
            (None, "upstream"),
            (_recipe_json("青菜牛肉汤面", "面条", "煮面条。"), None),
        ]
        status, data, calls = self.run_recipes(replies, locale="zh")
        self.assertEqual(status, 200)
        self.assertEqual(len(calls), 3)
        self.assertEqual(sorted(r["title"] for r in data["recipes"]), sorted(["牛肉炒青菜", "青菜牛肉汤面"]))
        self.assertEqual(data["provider"], "zhipu")
        self.assertFalse(data["usedMock"])

    def test_all_failed_is_generic_error(self):
        status, data, _ = self.run_recipes([(None, "upstream")], locale="zh")
        self.assertEqual((status, data), (502, {"error": "upstream"}))

    def test_not_configured_maps_to_503(self):
        status, data, _ = self.run_recipes([(None, "not_configured")], locale="zh")
        self.assertEqual((status, data), (503, {"error": "not_configured"}))

    def test_recipe_calls_use_short_timeout_without_fallback_on_timeout(self):
        _, _, calls = self.run_recipes([(_recipe_json("牛肉炒青菜"), None)], locale="zh")
        for c in calls:
            self.assertEqual(c["kwargs"].get("timeout"), index.RECIPE_TIMEOUT)
            self.assertFalse(c["kwargs"].get("retry_on_timeout"))

    def test_timeout_does_not_try_fallback_model(self):
        urls = []

        def slow(req, timeout=None):
            urls.append(json.loads(req.data.decode("utf-8"))["model"])
            raise TimeoutError("slow")

        with mock.patch("index.urllib.request.urlopen", side_effect=slow):
            text, err = index._chat([{"role": "user", "content": "x"}], ["a", "b"], 10, 0.1, timeout=1, retry_on_timeout=False)
        self.assertEqual((text, err), (None, "upstream"))
        self.assertEqual(urls, ["a"])
        urls.clear()
        with mock.patch("index.urllib.request.urlopen", side_effect=slow):
            index._chat([{"role": "user", "content": "x"}], ["a", "b"], 10, 0.1, timeout=1)
        self.assertEqual(urls, ["a", "b"])


class JsonRepairTests(unittest.TestCase):
    GOOD = '{"recipes":[{"title":"牛肉青菜汤","description":"汤。","ingredients":[{"name":"牛肉","amount":"200g"}],"steps":["煮。"],"cookMinutes":15,"servings":2,"nutrition":{"calories":200,"protein":20,"carbs":15,"fat":10}}]}'

    def test_valid_json_is_untouched(self):
        self.assertEqual(index._extract_json(self.GOOD)["recipes"][0]["title"], "牛肉青菜汤")

    def test_one_extra_closing_brace_is_repaired(self):
        bad = self.GOOD.replace('"fat":10}}]}', '"fat":10}}}]}')
        self.assertRaises(ValueError, json.loads, bad)
        self.assertEqual(len(index._parse_recipes(bad)), 1)

    def test_missing_closers_are_added(self):
        bad = self.GOOD[:-3]
        self.assertEqual(len(index._parse_recipes(bad)), 1)

    def test_braces_inside_strings_are_kept(self):
        text = '{"recipes":[{"title":"a}b","description":"x{","ingredients":[{"name":"盐","amount":"1g"}],"steps":["s"]}}]}'
        recipes = index._parse_recipes(text)
        self.assertEqual(recipes[0]["title"], "a}b")
        self.assertEqual(recipes[0]["description"], "x{")

    def test_garbage_still_fails(self):
        self.assertIsNone(index._extract_json("sorry, no recipe"))
        self.assertEqual(index._parse_recipes('{"recipes":[{"title":"x"'), [])


SAMPLE = {
    "ko": {"ing": "소고기, 청경채, 밥, 국수", "title": "소고기볶음", "name": "소고기", "step": "소고기를 볶습니다.", "desc": "간단한 가정식입니다."},
    "zh": {"ing": "牛肉, 青菜, 米饭, 面条", "title": "牛肉炒青菜", "name": "牛肉", "step": "把牛肉炒熟。", "desc": "简单的家常菜。"},
    "en": {"ing": "beef, bok choy, rice, noodles", "title": "Beef stir-fry", "name": "beef", "step": "Stir-fry the beef.", "desc": "A simple home dish."},
}


def _meal(locale, n, slot=None):
    sample = SAMPLE[locale]
    meal = {
        "title": "%s %d" % (sample["title"], n),
        "description": sample["desc"],
        "ingredients": [{"name": sample["name"], "amount": "200g"}],
        "steps": [sample["step"]],
        "cookMinutes": 15,
        "servings": 2,
        "nutrition": {"calories": 400, "protein": 30, "carbs": 20, "fat": 15},
    }
    if slot:
        meal["slot"] = slot
    return meal


ALL_NAMES = {
    "ko": {"아침": "breakfast", "점심": "lunch", "저녁": "dinner"},
    "zh": {"早餐": "breakfast", "午餐": "lunch", "晚餐": "dinner"},
    "en": {"breakfast": "breakfast", "lunch": "lunch", "dinner": "dinner"},
}


def _requested(prompt, locale):
    """(date, slot) pairs listed at the end of a weekly prompt."""
    import re as _re

    pairs = []
    for line in prompt.splitlines():
        m = _re.match(r"^- (\d{4}-\d{2}-\d{2}) (\S+)", line)
        if m and m.group(2) in ALL_NAMES[locale]:
            pairs.append((m.group(1), ALL_NAMES[locale][m.group(2)]))
    return pairs


class PlanSwapBase(unittest.TestCase):
    START = "2026-12-14"

    def setUp(self):
        index._hits.clear()
        self.environ = mock.patch.dict("os.environ", {"ZHIPU_API_KEY": "dummy-key"}, clear=False)
        self.environ.start()
        self.sleep = mock.patch("index.time.sleep")
        self.sleep.start()
        # Tests wait for every candidate so call counts do not leak into the next test.
        self.release = mock.patch("index._release_pool", side_effect=lambda pool: pool.shutdown(wait=True))
        self.release.start()

    def tearDown(self):
        self.release.stop()
        self.sleep.stop()
        self.environ.stop()
        index._hits.clear()

    def plan_body(self, locale, **extra):
        body = {
            "task": "meal_plan",
            "startDate": self.START,
            "locale": locale,
            "conditions": {"ingredients": SAMPLE[locale]["ing"], "servings": 2, "cookMinutes": 20, "locale": locale},
            "pinned": [],
        }
        body.update(extra)
        return body

    def swap_body(self, locale, **extra):
        body = {
            "task": "swap",
            "slot": "lunch",
            "avoidTitles": [],
            "locale": locale,
            "conditions": {"ingredients": SAMPLE[locale]["ing"], "servings": 2, "cookMinutes": 20, "locale": locale},
        }
        body.update(extra)
        return body

    def run_chat(self, body, responder):
        calls = []
        lock = __import__("threading").Lock()

        def fake_chat(messages, models, max_tokens, temperature, **kwargs):
            with lock:
                calls.append({"messages": messages, "max_tokens": max_tokens, "kwargs": kwargs})
                n = len(calls) - 1
            return responder(n, messages[1]["content"], messages[0]["content"])

        with mock.patch.object(index, "_chat", side_effect=fake_chat):
            status, _, data = call(event(body=body))
        return status, data, calls


class MealPlanLocaleTests(PlanSwapBase):
    def respond_ok(self, locale, counter=None):
        def responder(n, prompt, system):
            days = {}
            for i, (date, slot) in enumerate(_requested(prompt, locale)):
                days.setdefault(date, []).append(_meal(locale, hash((date, slot)) % 100000, slot))
            text = json.dumps({"days": [{"date": d, "meals": m} for d, m in days.items()]}, ensure_ascii=False)
            return text, None

        return responder

    def test_repeated_429_backs_off_and_gives_up_after_three_tries(self):
        ok = self.respond_ok("zh")
        counts = {}
        lock = __import__("threading").Lock()

        def responder(n, prompt, system):
            first = _requested(prompt, "zh")[0]
            with lock:
                counts[first] = counts.get(first, 0) + 1
                seen = counts[first]
            if first[0] == self.START and first[1] == "breakfast":
                index._detail.value = "http_429"
                return None, "upstream"
            return ok(n, prompt, system)

        status, data, calls = self.run_chat(self.plan_body("zh"), responder)
        self.assertEqual(status, 200)
        # three tries in the first wave, then the top-up round asks once more (no retry there)
        self.assertEqual(counts[(self.START, "breakfast")], 4)
        pauses = [c.args[0] for c in index.time.sleep.call_args_list][:2]
        self.assertTrue(2.0 <= pauses[0] <= 2.0 + index.BACKOFF_JITTER_S, pauses)
        self.assertTrue(4.0 <= pauses[1] <= 4.0 + index.BACKOFF_JITTER_S, pauses)

    def test_all_chunks_run_together_up_to_the_worker_limit(self):
        import threading

        state = {"now": 0, "peak": 0}
        lock = threading.Lock()
        ok = self.respond_ok("zh")

        def responder(n, prompt, system):
            with lock:
                state["now"] += 1
                state["peak"] = max(state["peak"], state["now"])
            threading.Event().wait(0.05)
            with lock:
                state["now"] -= 1
            return ok(n, prompt, system)

        status, _, calls = self.run_chat(self.plan_body("zh"), responder)
        self.assertEqual(status, 200)
        self.assertLessEqual(state["peak"], index.PLAN_MAX_WORKERS)
        self.assertGreater(state["peak"], 1)

    def test_each_locale_fans_out_short_calls_and_covers_the_week(self):
        for locale in ("ko", "zh", "en"):
            with self.subTest(locale=locale):
                index._hits.clear()
                status, data, calls = self.run_chat(self.plan_body(locale), self.respond_ok(locale))
                self.assertEqual(status, 200)
                self.assertEqual(data["locale"], locale)
                self.assertEqual(data["provider"], "zhipu")
                self.assertFalse(data["usedMock"])
                self.assertEqual(len(calls), -(-21 // index.PLAN_CHUNK))
                asked = []
                for c in calls:
                    self.assertLessEqual(c["max_tokens"], index.PLAN_MAX_TOKENS)
                    self.assertEqual(c["kwargs"].get("timeout"), index.PLAN_TIMEOUT)
                    self.assertFalse(c["kwargs"].get("retry_on_timeout"))
                    pairs = _requested(c["messages"][1]["content"], locale)
                    self.assertLessEqual(len(pairs), index.PLAN_CHUNK)
                    asked.extend(pairs)
                self.assertEqual(len(asked), 21)
                self.assertEqual(len(set(asked)), 21)
                plan = json.loads(data["text"])
                self.assertEqual(len(plan["days"]), 7)
                self.assertEqual([d["date"] for d in plan["days"]], index._week_dates(self.START))
                titles = []
                for day in plan["days"]:
                    self.assertEqual([m["slot"] for m in day["meals"]], ["breakfast", "lunch", "dinner"])
                    for m in day["meals"]:
                        for key in ("title", "description", "ingredients", "steps", "cookMinutes", "servings", "nutrition"):
                            self.assertIn(key, m)
                        titles.append(m["title"])
                self.assertEqual(len(set(titles)), 21)

    def test_prompts_and_system_use_the_requested_language(self):
        expect = {
            "ko": ("합쇼체", "높임말", "아침", "보유 식재료"),
            "zh": ("简体中文", "简体中文", "早餐", "手头食材"),
            "en": ("English", "English", "breakfast", "Ingredients on hand"),
        }
        for locale, (rule_word, system_word, slot_word, have_word) in expect.items():
            with self.subTest(locale=locale):
                index._hits.clear()
                _, _, calls = self.run_chat(self.plan_body(locale), self.respond_ok(locale))
                prompt = calls[0]["messages"][1]["content"]
                system = calls[0]["messages"][0]["content"]
                self.assertIn(rule_word, prompt)
                self.assertIn(system_word, system)
                self.assertIn(slot_word, prompt)
                self.assertIn(have_word, prompt)
                self.assertIn(SAMPLE[locale]["ing"], prompt)
                self.assertIn("20", prompt)
                if locale != "ko":
                    self.assertIsNone(index._HANGUL.search(prompt))
                    self.assertIsNone(index._HANGUL.search(system))
                if locale == "en":
                    self.assertIsNone(index._HAN.search(prompt))
                # every chunk gets a different style hint and its own meals
                self.assertEqual(len({c["messages"][1]["content"] for c in calls}), len(calls))

    def test_default_and_unknown_locale_are_korean(self):
        for top in (None, "fr"):
            index._hits.clear()
            body = self.plan_body("ko")
            body["conditions"].pop("locale")
            body.pop("locale")
            if top:
                body["locale"] = top
            status, data, calls = self.run_chat(body, self.respond_ok("ko"))
            self.assertEqual(status, 200)
            self.assertEqual(data["locale"], "ko")
            self.assertIn("높임말", calls[0]["messages"][0]["content"])

    def test_pinned_slots_are_not_requested(self):
        pinned = [{"date": self.START, "slot": "breakfast"}, {"date": self.START, "slot": "lunch"}]
        status, data, calls = self.run_chat(self.plan_body("zh", pinned=pinned), self.respond_ok("zh"))
        self.assertEqual(status, 200)
        asked = [p for c in calls for p in _requested(c["messages"][1]["content"], "zh")]
        self.assertEqual(len(asked), 19)
        self.assertNotIn((self.START, "breakfast"), asked)
        self.assertNotIn((self.START, "lunch"), asked)
        self.assertEqual(len(calls), -(-19 // index.PLAN_CHUNK))
        first_day = json.loads(data["text"])["days"][0]
        self.assertEqual([m["slot"] for m in first_day["meals"]], ["dinner"])

    def test_everything_pinned_needs_no_model_call(self):
        pinned = [{"date": d, "slot": s} for d in index._week_dates(self.START) for s in ("breakfast", "lunch", "dinner")]
        status, data, calls = self.run_chat(self.plan_body("zh", pinned=pinned[:21]), self.respond_ok("zh"))
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(data["text"]), {"days": []})
        self.assertEqual(calls, [])

    def test_wrong_language_meals_are_dropped(self):
        for locale, other in (("zh", "ko"), ("en", "ko"), ("en", "zh"), ("ko", "zh")):
            with self.subTest(locale=locale, other=other):
                index._hits.clear()

                def responder(n, prompt, system, other=other, locale=locale):
                    days = {}
                    for date, slot in _requested(prompt, locale):
                        days.setdefault(date, []).append(_meal(other, n, slot))
                    return json.dumps({"days": [{"date": d, "meals": m} for d, m in days.items()]}, ensure_ascii=False), None

                status, data, _ = self.run_chat(self.plan_body(locale), responder)
                self.assertEqual((status, data), (502, {"error": "upstream"}))

    def test_partial_failure_returns_the_days_that_worked(self):
        ok = self.respond_ok("zh")
        failed = set()

        def responder(n, prompt, system):
            pairs = _requested(prompt, "zh")
            if pairs[0][0] in index._week_dates(self.START)[2:5]:
                failed.update(pairs)
                return None, "upstream"
            return ok(n, prompt, system)

        status, data, _ = self.run_chat(self.plan_body("zh"), responder)
        self.assertEqual(status, 200)
        got = {(d["date"], m["slot"]) for d in json.loads(data["text"])["days"] for m in d["meals"]}
        self.assertTrue(failed)
        self.assertTrue(got)
        self.assertTrue(got.isdisjoint(failed))
        self.assertEqual(len(got) + len(failed), 21)

    def test_duplicate_titles_across_days_keep_only_the_first(self):
        def responder(n, prompt, system):
            days = {}
            for date, slot in _requested(prompt, "zh"):
                days.setdefault(date, []).append(_meal("zh", 1, slot))  # same title everywhere
            return json.dumps({"days": [{"date": d, "meals": m} for d, m in days.items()]}, ensure_ascii=False), None

        status, data, _ = self.run_chat(self.plan_body("zh"), responder)
        self.assertEqual(status, 200)
        meals = [m for d in json.loads(data["text"])["days"] for m in d["meals"]]
        self.assertEqual(len(meals), 1)

    def test_meals_for_unrequested_slots_are_ignored(self):
        def responder(n, prompt, system):
            return json.dumps({"days": [{"date": "2030-01-01", "meals": [_meal("zh", n, "lunch")]}]}, ensure_ascii=False), None

        status, _, _ = self.run_chat(self.plan_body("zh"), responder)
        self.assertEqual(status, 502)

    def test_429_is_retried_once_after_a_pause(self):
        ok = self.respond_ok("zh")
        state = {"first": True}

        def responder(n, prompt, system):
            pairs = _requested(prompt, "zh")
            if pairs[0][0] == self.START and state["first"]:
                state["first"] = False
                index._detail.value = "http_429"
                return None, "upstream"
            return ok(n, prompt, system)

        status, data, calls = self.run_chat(self.plan_body("zh"), responder)
        self.assertEqual(status, 200)
        self.assertEqual(len(calls), -(-21 // index.PLAN_CHUNK) + 1)
        self.assertEqual(len(json.loads(data["text"])["days"]), 7)
        pause = index.time.sleep.call_args.args[0]
        self.assertTrue(2.0 <= pause <= 2.0 + index.BACKOFF_JITTER_S, pause)

    def test_calls_stop_at_the_deadline_and_the_plan_still_answers(self):
        clock = {"t": 0.0}
        lock = __import__("threading").Lock()

        def fake_monotonic():
            with lock:
                clock["t"] += 12.0
                return clock["t"]

        with mock.patch("index.time.monotonic", side_effect=fake_monotonic):
            status, data, calls = self.run_chat(self.plan_body("zh"), self.respond_ok("zh"))
        self.assertEqual(status, 200)
        self.assertLess(len(calls), 11)  # calls that would start past the deadline are skipped
        for c in calls:
            self.assertGreaterEqual(c["kwargs"]["timeout"], 8)
            self.assertLessEqual(c["kwargs"]["timeout"], index.PLAN_TIMEOUT)

    def test_timeouts_are_not_retried(self):
        ok = self.respond_ok("zh")
        state = {"first": True}

        def responder(n, prompt, system):
            pairs = _requested(prompt, "zh")
            if pairs[0][0] == self.START and state["first"]:
                state["first"] = False
                index._detail.value = "timeout"
                return None, "upstream"
            return ok(n, prompt, system)

        status, data, calls = self.run_chat(self.plan_body("zh"), responder)
        self.assertEqual(status, 200)
        # first wave: the failed call is not retried; one top-up call fills its two slots
        self.assertEqual(len(calls), -(-21 // index.PLAN_CHUNK) + 1)
        meals = [m for d in json.loads(data["text"])["days"] for m in d["meals"]]
        self.assertEqual(len(meals), 21)

    def duplicate_then_unique(self, locale="zh"):
        """First wave answers every call with the same title; calls that list taken dishes get new ones."""
        counter = {"n": 100}
        lock = __import__("threading").Lock()

        def responder(n, prompt, system):
            days = {}
            for date, slot in _requested(prompt, locale):
                if "牛肉炒青菜 1" in prompt:  # top-up prompt carries the avoid list
                    with lock:
                        counter["n"] += 1
                        k = counter["n"]
                else:
                    k = 1
                days.setdefault(date, []).append(_meal(locale, k, slot))
            return json.dumps({"days": [{"date": d, "meals": m} for d, m in days.items()]}, ensure_ascii=False), None

        return responder

    def test_slots_lost_to_duplicates_are_topped_up_with_an_avoid_list(self):
        status, data, calls = self.run_chat(self.plan_body("zh"), self.duplicate_then_unique())
        self.assertEqual(status, 200)
        meals = [m for d in json.loads(data["text"])["days"] for m in d["meals"]]
        self.assertEqual(len(meals), 21)
        self.assertEqual(len({m["title"] for m in meals}), 21)
        first_wave = -(-21 // index.PLAN_CHUNK)
        top_up = calls[first_wave:]
        self.assertTrue(top_up)
        # 20 slots were lost, asked again in short calls that name the dish already taken
        asked = [p for c in top_up for p in _requested(c["messages"][1]["content"], "zh")]
        self.assertEqual(len(asked), 20)
        for c in top_up:
            self.assertIn("牛肉炒青菜 1", c["messages"][1]["content"])
            self.assertEqual(c["kwargs"].get("timeout"), index.TOPUP_TIMEOUT)

    def test_top_up_is_skipped_when_the_first_wave_was_slow(self):
        with mock.patch.object(index, "TOPUP_START_BEFORE_S", -1):
            status, data, calls = self.run_chat(self.plan_body("zh"), self.duplicate_then_unique())
        self.assertEqual(status, 200)
        self.assertEqual(len(calls), -(-21 // index.PLAN_CHUNK))
        meals = [m for d in json.loads(data["text"])["days"] for m in d["meals"]]
        self.assertEqual(len(meals), 1)

    def test_top_up_failure_keeps_the_first_wave(self):
        base = self.duplicate_then_unique()

        def responder(n, prompt, system):
            if "牛肉炒青菜 1" in prompt:
                return None, "upstream"
            return base(n, prompt, system)

        status, data, _ = self.run_chat(self.plan_body("zh"), responder)
        self.assertEqual(status, 200)
        meals = [m for d in json.loads(data["text"])["days"] for m in d["meals"]]
        self.assertEqual(len(meals), 1)

    def test_extra_closing_brace_in_a_day_is_repaired(self):
        def responder(n, prompt, system):
            days = {}
            for date, slot in _requested(prompt, "zh"):
                days.setdefault(date, []).append(_meal("zh", hash((date, slot)) % 100000, slot))
            text = json.dumps({"days": [{"date": d, "meals": m} for d, m in days.items()]}, ensure_ascii=False)
            return text.replace('"fat": 15}}', '"fat": 15}}}', 1), None

        status, data, _ = self.run_chat(self.plan_body("zh"), responder)
        self.assertEqual(status, 200)
        self.assertEqual(len(json.loads(data["text"])["days"]), 7)

    def test_validation_errors_and_missing_key(self):
        body = self.plan_body("zh", startDate="not-a-date")
        self.assertEqual(self.run_chat(body, lambda *a: (None, "upstream"))[0], 400)
        body = self.plan_body("zh")
        body["conditions"]["ingredients"] = ""
        self.assertEqual(self.run_chat(body, lambda *a: (None, "upstream"))[0], 400)
        status, data, _ = self.run_chat(self.plan_body("zh"), lambda *a: (None, "not_configured"))
        self.assertEqual((status, data), (503, {"error": "not_configured"}))
        self.assertNotIn("dummy-key", json.dumps(data))


class SwapLocaleTests(PlanSwapBase):
    def responder_ok(self, locale, n=1):
        return lambda i, prompt, system: (json.dumps(_meal(locale, n), ensure_ascii=False), None)

    def test_each_locale_prompt_result_and_parallel_candidates(self):
        expect = {"ko": ("점심", "합쇼체"), "zh": ("午餐", "简体中文"), "en": ("lunch", "English")}
        for locale, (slot_word, rule_word) in expect.items():
            with self.subTest(locale=locale):
                index._hits.clear()
                status, data, calls = self.run_chat(self.swap_body(locale), self.responder_ok(locale))
                self.assertEqual(status, 200)
                self.assertEqual(len(calls), index.SWAP_CANDIDATES)
                self.assertEqual(data["locale"], locale)
                self.assertEqual(data["provider"], "zhipu")
                self.assertEqual(data["recipe"]["title"], "%s 1" % SAMPLE[locale]["title"])
                prompt, system = calls[0]["messages"][1]["content"], calls[0]["messages"][0]["content"]
                self.assertIn(slot_word, prompt)
                self.assertIn(SAMPLE[locale]["ing"], prompt)
                self.assertIn(rule_word, prompt + system)
                self.assertLessEqual(calls[0]["max_tokens"], index.SWAP_MAX_TOKENS)
                self.assertEqual(calls[0]["kwargs"].get("timeout"), index.SWAP_TIMEOUT)
                if locale != "ko":
                    self.assertIsNone(index._HANGUL.search(prompt))

    def test_avoid_titles_and_goals_are_in_the_prompt(self):
        body = self.swap_body("zh", avoidTitles=["牛肉炒青菜", "麻婆豆腐"])
        body["conditions"].update({"goalCalories": 2000, "goalProtein": 100})
        _, _, calls = self.run_chat(body, self.responder_ok("zh"))
        prompt = calls[0]["messages"][1]["content"]
        self.assertIn("牛肉炒青菜, 麻婆豆腐", prompt)
        self.assertIn("700", prompt)  # lunch share 0.35 of 2000 kcal
        self.assertIn("35g", prompt)

    def test_wrong_language_is_rejected(self):
        for locale, other in (("zh", "ko"), ("en", "ko"), ("en", "zh"), ("ko", "zh")):
            with self.subTest(locale=locale, other=other):
                index._hits.clear()
                status, data, calls = self.run_chat(self.swap_body(locale), self.responder_ok(other))
                self.assertEqual((status, data), (502, {"error": "upstream"}))
                self.assertEqual(len(calls), index.SWAP_CANDIDATES + 1)  # one more round of one call

    def test_repeating_an_avoided_title_is_logged_as_repeat_and_retried(self):
        body = self.swap_body("zh", avoidTitles=["牛肉炒青菜 1"])
        with mock.patch("builtins.print") as printed:
            status, _, calls = self.run_chat(body, self.responder_ok("zh"))
        self.assertEqual(status, 502)
        # every dish already on the plan: two more one-dish rounds with the "less obvious" prompt
        self.assertEqual(len(calls), index.SWAP_CANDIDATES + 2)
        self.assertIn("reason=repeat", " ".join(str(c.args[0]) for c in printed.call_args_list))

    def test_unparseable_answer_is_retried_then_succeeds(self):
        replies = ["no json here", "no json here", json.dumps(_meal("en", 3))]
        status, data, calls = self.run_chat(self.swap_body("en"), lambda n, p, s: (replies[n], None))
        self.assertEqual(status, 200)
        self.assertEqual(len(calls), 3)

    def test_extra_closing_brace_is_repaired_without_retry(self):
        text = json.dumps(_meal("zh", 4), ensure_ascii=False) + "}"
        status, data, calls = self.run_chat(self.swap_body("zh"), lambda n, p, s: (text, None))
        self.assertEqual(status, 200)
        self.assertEqual(len(calls), index.SWAP_CANDIDATES)

    def test_recipes_wrapper_is_accepted(self):
        text = json.dumps({"recipes": [_meal("zh", 5)]}, ensure_ascii=False)
        status, data, _ = self.run_chat(self.swap_body("zh"), lambda n, p, s: (text, None))
        self.assertEqual((status, data["recipe"]["title"]), (200, "牛肉炒青菜 5"))

    def test_upstream_error_timeout_and_missing_key(self):
        status, data, calls = self.run_chat(self.swap_body("zh"), lambda *a: (None, "upstream"))
        self.assertEqual((status, data, len(calls)), (502, {"error": "upstream"}, index.SWAP_CANDIDATES))
        status, data, _ = self.run_chat(self.swap_body("zh"), lambda *a: (None, "not_configured"))
        self.assertEqual((status, data), (503, {"error": "not_configured"}))

    def test_bad_slot_and_empty_ingredients(self):
        self.assertEqual(self.run_chat(self.swap_body("zh", slot="brunch"), self.responder_ok("zh"))[0], 400)
        body = self.swap_body("zh")
        body["conditions"]["ingredients"] = ""
        self.assertEqual(self.run_chat(body, self.responder_ok("zh"))[0], 400)

    def test_default_locale_is_korean(self):
        body = self.swap_body("ko")
        body.pop("locale")
        body["conditions"].pop("locale")
        status, data, calls = self.run_chat(body, self.responder_ok("ko"))
        self.assertEqual((status, data["locale"]), (200, "ko"))
        self.assertIn("높임말", calls[0]["messages"][0]["content"])


class SwapCandidateTests(PlanSwapBase):
    responder_ok = SwapLocaleTests.responder_ok

    def by_variant(self, locale, plain, alt):
        def responder(n, prompt, system):
            return (json.dumps(_meal(locale, alt if ALT_MARK[locale] in prompt else plain), ensure_ascii=False), None)
        return responder

    def test_one_candidate_repeats_the_other_wins_in_the_first_round(self):
        for locale in ("ko", "zh", "en"):
            with self.subTest(locale=locale):
                index._hits.clear()
                body = self.swap_body(locale, avoidTitles=["%s 1" % SAMPLE[locale]["title"]])
                with mock.patch("builtins.print") as printed:
                    status, data, calls = self.run_chat(body, self.by_variant(locale, 1, 2))
                self.assertEqual(status, 200)
                self.assertEqual(len(calls), index.SWAP_CANDIDATES)  # no second round
                self.assertEqual(data["recipe"]["title"], "%s 2" % SAMPLE[locale]["title"])
                self.assertIn("ok=True", " ".join(str(c.args[0]) for c in printed.call_args_list))

    def test_candidates_run_in_parallel_and_the_second_asks_for_a_less_obvious_dish(self):
        _, _, calls = self.run_chat(self.swap_body("ko"), self.responder_ok("ko"))
        prompts = [c["messages"][1]["content"] for c in calls]
        self.assertEqual(len(prompts), index.SWAP_CANDIDATES)
        self.assertEqual(sum(ALT_MARK["ko"] in p for p in prompts), index.SWAP_CANDIDATES - 1)

    def test_avoid_match_ignores_spaces_and_case(self):
        body = self.swap_body("en", avoidTitles=[("%s1" % SAMPLE["en"]["title"]).upper().replace(" ", "")])
        status, data, calls = self.run_chat(body, self.by_variant("en", 1, 2))
        self.assertEqual((status, len(calls)), (200, 2))
        self.assertEqual(data["recipe"]["title"], "%s 2" % SAMPLE["en"]["title"])

    def test_retry_round_adds_repeated_titles_to_the_avoid_list(self):
        replies = [1, 1, 3]
        body = self.swap_body("ko", avoidTitles=["%s 1" % SAMPLE["ko"]["title"]])
        status, data, calls = self.run_chat(body, lambda n, p, s: (json.dumps(_meal("ko", replies[n]), ensure_ascii=False), None))
        self.assertEqual((status, len(calls)), (200, 3))
        self.assertEqual(data["recipe"]["title"], "%s 3" % SAMPLE["ko"]["title"])

    def test_prompt_has_strong_avoid_and_no_wrong_script(self):
        body = self.swap_body("ko", avoidTitles=["계란밥", "소고기 장조림"])
        _, _, calls = self.run_chat(body, self.responder_ok("ko"))
        prompt = calls[0]["messages"][1]["content"]
        self.assertIn("절대 다시 쓰지", prompt)
        self.assertIn("조리법", prompt)
        self.assertIn("계란밥, 소고기 장조림", prompt)
        self.assertIsNone(index._HAN.search(prompt))
        for locale in ("zh", "en"):
            _, _, calls = self.run_chat(self.swap_body(locale, avoidTitles=["x"]), self.responder_ok(locale))
            for c in calls:
                self.assertIsNone(index._HANGUL.search(c["messages"][1]["content"]))

    def test_swap_time_budget_stays_inside_the_app_timeout(self):
        self.assertLess(index.SWAP_DEADLINE_S, 60)
        self.assertLessEqual(index.SWAP_TIMEOUT + 2, index.SWAP_DEADLINE_S)
        self.assertLessEqual(index.SWAP_MAX_ROUNDS, 2)
        self.assertGreaterEqual(index.SWAP_CANDIDATES, 2)

    def test_no_second_round_after_the_deadline(self):
        clock = iter([0.0, 0.0])
        with mock.patch("index.time.monotonic", side_effect=lambda: next(clock, 45.0)):
            status, data, calls = self.run_chat(self.swap_body("zh", avoidTitles=["牛肉炒青菜 1"]), self.responder_ok("zh"))
        self.assertEqual((status, len(calls)), (502, index.SWAP_CANDIDATES))

    def test_second_round_timeout_is_cut_to_the_remaining_budget(self):
        clock = iter([0.0, 0.0])
        with mock.patch("index.time.monotonic", side_effect=lambda: next(clock, 30.0)):
            _, _, calls = self.run_chat(self.swap_body("zh", avoidTitles=["牛肉炒青菜 1"]), self.responder_ok("zh"))
        self.assertEqual(len(calls), index.SWAP_CANDIDATES + 2)
        self.assertEqual(calls[0]["kwargs"].get("timeout"), index.SWAP_TIMEOUT)
        self.assertLessEqual(calls[-1]["kwargs"].get("timeout"), index.SWAP_DEADLINE_S - 30)


class UpstreamBusyTests(unittest.TestCase):
    def test_429_on_the_main_model_tries_the_fallback_model(self):
        import io
        import urllib.error

        seen = []

        def fake_urlopen(req, timeout=None):
            model = json.loads(req.data.decode("utf-8"))["model"]
            seen.append(model)
            if model == index.TEXT_MODEL:
                raise urllib.error.HTTPError(req.full_url, 429, "busy", {}, io.BytesIO(b""))
            body = json.dumps({"choices": [{"message": {"content": "ok"}}]}).encode("utf-8")
            resp = mock.MagicMock()
            resp.__enter__.return_value.read.return_value = body
            return resp

        with mock.patch.dict(os.environ, {"ZHIPU_API_KEY": "test"}), mock.patch("index.urllib.request.urlopen", fake_urlopen):
            text, err = index._chat([{"role": "user", "content": "x"}], index._text_models(), 10, 0.1)
        self.assertEqual((text, err), ("ok", None))
        self.assertEqual(seen, [index.TEXT_MODEL, index.TEXT_FALLBACK])

    def test_both_models_busy_reports_http_429(self):
        import io
        import urllib.error

        def fake_urlopen(req, timeout=None):
            raise urllib.error.HTTPError(req.full_url, 429, "busy", {}, io.BytesIO(b""))

        with mock.patch.dict(os.environ, {"ZHIPU_API_KEY": "test"}), mock.patch("index.urllib.request.urlopen", fake_urlopen):
            index._detail.value = ""
            text, err = index._chat([{"role": "user", "content": "x"}], index._text_models(), 10, 0.1)
        self.assertEqual(text, None)
        self.assertEqual(index._detail.value, "http_429")

    def test_backoff_grows_and_has_bounded_jitter(self):
        for tries in (1, 2, 3):
            pause = index._backoff(tries)
            self.assertTrue(2.0 * tries <= pause <= 2.0 * tries + index.BACKOFF_JITTER_S)


ALT_MARK = {"ko": "덜 뻔한", "zh": "不那么常见", "en": "less obvious"}


if __name__ == "__main__":
    unittest.main()


class SwapRetryHintTests(unittest.TestCase):
    def _cond(self):
        return index._read_conditions({"ingredients": "tofu, egg", "locale": "en", "servings": 2, "cookMinutes": 20})

    def test_retry_variant_adds_a_dish_style_hint(self):
        c = self._cond()
        base = index._build_swap_prompt(c, "lunch", ["Tofu Stir-Fry"], "en", 1)
        retry = index._build_swap_prompt(c, "lunch", ["Tofu Stir-Fry"], "en", 2)
        hints = index._PLAN_TEXT["en"]["hints"]
        self.assertNotIn("Dish style suggestion", base)
        self.assertIn("Dish style suggestion", retry)
        if hints:
            self.assertTrue(any(h in retry for h in hints))
