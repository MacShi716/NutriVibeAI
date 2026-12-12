# -*- coding: utf-8 -*-
"""Handler tests that never call the upstream API and never need a key."""
from __future__ import annotations

import base64
import json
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


if __name__ == "__main__":
    unittest.main()
