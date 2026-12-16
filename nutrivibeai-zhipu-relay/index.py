# -*- coding: utf-8 -*-
"""NutriVibe AI Zhipu (GLM) relay for Aliyun Function Compute 3.0 HTTP trigger.

The API key is read only from the server environment variable ZHIPU_API_KEY.
Never log the key or return upstream error bodies to the browser.
This relay is dedicated to NutriVibe; do not reuse other products' endpoints.
"""
from __future__ import annotations

import base64
import concurrent.futures
import json
import os
import random
import re
import socket
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict

ZHIPU_URL = "https://open.bigmodel.cn/api/paas/v4/chat/completions"
TEXT_MODEL = "glm-4-flash-250414"
TEXT_FALLBACK = "glm-4-flash"
VISION_MODEL = "glm-4v-flash"

ALLOWED_ORIGINS = {"https://macshi716.github.io"}
LOCAL_HOSTS = {"localhost", "127.0.0.1"}

UPSTREAM_TIMEOUT = 60
MAX_BODY_BYTES = 6 * 1024 * 1024
MAX_IMAGE_BYTES = 4 * 1024 * 1024
MAX_FIELD = {
    "ingredients": 2000,
    "preferences": 500,
    "restrictions": 500,
}
MAX_PROMPT_CHARS = 8000
MAX_PINNED = 21
MAX_AVOID = 40
MAX_EXPIRING = 40
MAX_INGREDIENT_NAME = 40

# Recipe generation fans out into parallel one-recipe calls: one long call for three
# recipes took about 30 s, each short call finishes in a fraction of that.
RECIPE_FANOUT = 3
RECIPE_TIMEOUT = 30
RECIPE_MAX_TOKENS = 1100
LOCALES = ("ko", "zh", "en")

# Weekly plan: one call per two meals (about 11 calls for a week) instead of one 8192-token call for 21 meals,
# which ran past two minutes and fell back. Calls are short, so a 429 or a bad answer is
# retried once inside a time budget; a chunk that still fails is simply left for the browser
# to fill from the built-in library.
PLAN_CHUNK = 2
# All chunks at once is fastest (about 35 s); a burst can still draw a 429, which is retried with backoff.
PLAN_MAX_WORKERS = 11
PLAN_TIMEOUT = 45
# Hard stop for the whole weekly plan so the function (120 s limit) always answers in time.
PLAN_DEADLINE_S = 95
PLAN_MAX_TOKENS = 1300
# A swap sends SWAP_CANDIDATES short one-dish calls at once (the second asks for a less obvious dish) and
# answers with the first good one, so a repeated dish rarely needs another round. Two dishes in one call
# was too slow in Korean (over 26 s). The whole swap must answer inside the app's 60 s request timeout.
SWAP_CANDIDATES = 2
SWAP_TIMEOUT = 38
SWAP_DEADLINE_S = 50
SWAP_MAX_ROUNDS = 2
SWAP_MIN_CALL_S = 10
SWAP_MAX_TOKENS = 1100
RETRY_BUDGET_S = 40
# Slots left empty by the first wave (same dish picked twice, a failed call) get one more round of
# calls that know which dishes are taken, only while enough of the time budget remains.
TOPUP_START_BEFORE_S = 50
TOPUP_TIMEOUT = 35
RETRY_REASONS = ("parse", "language", "repeat", "http_429")
# Parallel calls that hit a 429 together must not all come back at the same moment.
BACKOFF_JITTER_S = 1.5
# A swap may take a third round when the upstream was only busy (429) or every dish was already on the plan.
SWAP_BUSY_ROUNDS = 3

RATE_LIMIT = 12
RATE_WINDOW_S = 60
VISION_RATE_LIMIT = 6

ALLOWED_IMAGE_TYPES = {
    "image/jpeg": "jpeg",
    "image/jpg": "jpeg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
}

SYSTEM_RECIPE = (
    "당신은 NutriVibe의 한국 가정식 레시피 도우미입니다. "
    "항상 정중한 높임말로 답하십시오. "
    "사용자가 제공한 기피 및 알레르기 식재료(메밀을 포함한 모든 명시 항목)는 어떤 경우에도 사용하지 마십시오. "
    "사용자가 명시하지 않은 알레르기를 임의로 기본 적용하지 마십시오. "
    "보유 식재료를 우선 활용한 한국 가정식을 제안하십시오. "
    "영양 수치는 참고용 추정치일 뿐이며, 의료적 진단, 치료, 처방이나 질병 조언을 하지 마십시오. "
    "건강 관련 안내는 필요 시 의료 전문가와 상담하라는 짧은 면책만 하십시오. "
    "지정된 JSON만 출력하고, JSON 밖의 설명이나 마크다운 코드 블록은 넣지 마십시오."
)

SYSTEM_VISION = (
    "당신은 NutriVibe의 식재료 인식 도우미입니다. "
    "사진에 실제로 보이는 식재료만 요청한 언어의 일반 명칭으로 식별하십시오. "
    "한 이름 안에서 한글과 영문 등 문자 체계를 섞지 마십시오. "
    "의학적 진단이나 식품 안전 판정을 하지 마십시오. "
    "사용자가 기피 또는 알레르기로 명시한 재료는 목록에 넣지 마십시오. "
    "명시되지 않은 알레르기를 임의로 적용하지 마십시오. "
    '반드시 {"ingredients":["재료명"]} 형식의 JSON만 출력하십시오. '
    '식재료가 없으면 {"ingredients":[]}를 출력하십시오.'
)

# Ingredient names come back in the app's UI language (zh / en / ko), one script per name.
VISION_PROMPT = {
    "ko": "이 사진에 보이는 식재료만 한국어 일반 명칭으로 나열하십시오. 영문을 섞지 마십시오.",
    "zh": "请只列出这张照片里能看到的食材，用简体中文常用名称（例如 西兰花、胡萝卜、鸡蛋），不要使用韩文或英文。",
    "en": "List only the food ingredients visible in this photo, using common English names (for example broccoli, carrot, egg). Do not use Korean or Chinese.",
}
VISION_AVOID = {
    "ko": " 다음 기피 및 알레르기 재료는 목록에 넣지 마십시오: {}.",
    "zh": " 不要列出以下忌口或过敏食材：{}。",
    "en": " Do not list these avoided or allergy ingredients: {}.",
}

_hits: dict[str, list[float]] = defaultdict(list)
# Why the last upstream call on this thread failed (status code or kind only, never a body).
_detail = threading.local()


def _parse_event(event):
    if isinstance(event, (bytes, bytearray)):
        event = event.decode("utf-8")
    if isinstance(event, str):
        event = json.loads(event)
    return event or {}


def _method(evt):
    http = (evt.get("requestContext") or {}).get("http") or {}
    return str(http.get("method") or evt.get("httpMethod") or "").upper()


def _headers(evt):
    raw = evt.get("headers") or {}
    return {str(k).lower(): v for k, v in raw.items()}


def _origin(evt):
    return str(_headers(evt).get("origin") or "")


def _client_ip(evt):
    headers = _headers(evt)
    forwarded = str(headers.get("x-forwarded-for") or "").split(",")[0].strip()
    if forwarded:
        return forwarded[:80]
    http = (evt.get("requestContext") or {}).get("http") or {}
    source = http.get("sourceIp") or evt.get("sourceIp") or headers.get("x-real-ip") or "unknown"
    return str(source)[:80]


def _body_raw(evt):
    raw = evt.get("body")
    if raw is None:
        return b""
    if isinstance(raw, (bytes, bytearray)):
        data = bytes(raw)
    else:
        data = str(raw).encode("utf-8")
    if evt.get("isBase64Encoded") and data:
        try:
            data = base64.b64decode(data)
        except Exception:
            return None
    return data


def _origin_allowed(origin):
    if origin in ALLOWED_ORIGINS:
        return True
    try:
        parsed = urllib.parse.urlparse(origin)
    except Exception:
        return False
    if parsed.scheme != "http" or parsed.hostname not in LOCAL_HOSTS:
        return False
    if parsed.path not in ("", "/") or parsed.params or parsed.query or parsed.fragment or parsed.username:
        return False
    return True


def _cors(origin):
    headers = {
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "86400",
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": "inline",
    }
    if _origin_allowed(origin):
        headers["Access-Control-Allow-Origin"] = origin
        headers["Vary"] = "Origin"
    return headers


def _resp(status, origin, payload):
    return {
        "statusCode": status,
        "headers": _cors(origin),
        "isBase64Encoded": False,
        "body": json.dumps(payload, ensure_ascii=False),
    }


def _rate_limited(ip, limit):
    now = time.time()
    window = _hits[ip]
    _hits[ip] = [t for t in window if now - t < RATE_WINDOW_S]
    if len(_hits[ip]) >= limit:
        return True
    _hits[ip].append(now)
    if len(_hits) > 5000:
        _hits.clear()
    return False


def _clip(value, limit):
    text = value if isinstance(value, str) else ""
    return text.strip()[:limit]


def _locale_of(data, raw=None):
    """UI language requested by the browser. Anything unknown means Korean."""
    for source in (data, raw):
        if isinstance(source, dict) and source.get("locale") in LOCALES:
            return source["locale"]
    return "ko"


def _read_conditions(data):
    raw = data.get("conditions") if isinstance(data.get("conditions"), dict) else data
    if not isinstance(raw, dict):
        return None
    try:
        servings = int(raw.get("servings") or 0)
        cook = int(raw.get("cookMinutes") or 0)
    except (TypeError, ValueError):
        return None
    if servings < 1 or servings > 12 or cook < 5 or cook > 180:
        return None

    def optional_goal(value, lo, hi):
        if value is None or value == "":
            return None
        try:
            number = int(value)
        except (TypeError, ValueError):
            return False
        if number < lo or number > hi:
            return False
        return number

    calories = optional_goal(raw.get("goalCalories"), 500, 8000)
    protein = optional_goal(raw.get("goalProtein"), 1, 400)
    if calories is False or protein is False:
        return None

    expiring = raw.get("expiringIngredients")
    if data.get("expiringIngredients") is not None:
        expiring = data.get("expiringIngredients")
    names = []
    if isinstance(expiring, list):
        for item in expiring:
            if isinstance(item, str):
                name = item.strip()[:MAX_INGREDIENT_NAME]
                if name:
                    names.append(name)
            if len(names) >= MAX_EXPIRING:
                break

    conditions = {
        "ingredients": _clip(raw.get("ingredients"), MAX_FIELD["ingredients"]),
        "preferences": _clip(raw.get("preferences"), MAX_FIELD["preferences"]),
        "restrictions": _clip(raw.get("restrictions"), MAX_FIELD["restrictions"]),
        "servings": servings,
        "cookMinutes": cook,
        "goalCalories": calories,
        "goalProtein": protein,
        "prioritizeExpiring": raw.get("prioritizeExpiring") is True,
        "expiringIngredients": names,
        "locale": _locale_of(data, raw),
    }
    total = len(conditions["ingredients"]) + len(conditions["preferences"]) + len(conditions["restrictions"])
    if total > MAX_PROMPT_CHARS:
        return None
    return conditions


def _slot_label(slot):
    return {"breakfast": "아침", "lunch": "점심", "dinner": "저녁"}.get(slot, slot)


def _slot_share(slot):
    return {"breakfast": 0.25, "lunch": 0.35, "dinner": 0.4}.get(slot, 0.33)


SYSTEM_RECIPE_BY_LOCALE = {
    "ko": SYSTEM_RECIPE,
    "zh": (
        "你是 NutriVibe 的家常菜食谱助手。"
        "全部内容只使用简体中文，自然、口语化，不要出现韩文。"
        "用户列出的忌口和过敏食材（包括荞麦在内的所有明确项目）在任何情况下都不能使用。"
        "不要擅自加入用户没有提到的过敏项。"
        "优先使用用户手头已有的食材，不要编造用户没有的主料。"
        "营养数值只是参考估算，不做医疗诊断、治疗或处方，也不给疾病建议。"
        "只输出指定的 JSON，JSON 之外不要有说明，也不要用 Markdown 代码块。"
    ),
    "en": (
        "You are NutriVibe's home-cooking recipe assistant. "
        "Write everything in natural English only, with no Korean or Chinese text. "
        "Never use any ingredient the user lists as avoided or allergic (including buckwheat when listed). "
        "Do not invent allergies the user did not state. "
        "Build the dish around the ingredients the user already has and do not invent main ingredients they lack. "
        "Nutrition numbers are rough reference estimates only; give no medical diagnosis, treatment or disease advice. "
        "Output only the requested JSON, with no text outside it and no markdown code fences."
    ),
}

_RECIPE_TEXT = {
    "ko": {
        "intro": "아래 조건을 바탕으로 한국 가정식 레시피 1개를 JSON으로 생성하십시오.",
        "have": "- 보유 식재료: {}",
        "servings": "- 식사 인원: {}명",
        "minutes": "- 조리 시간: {}분 이내(총 조리 시간이 이 값을 넘지 않게 하십시오)",
        "goal_cal": "- 목표 일일 열량: {} kcal (이 끼니는 하루 권장 열량의 약 30% 수준)",
        "goal_pro": "- 목표 일일 단백질: {} g (이 끼니는 하루 목표의 약 30% 수준)",
        "expiring": "- 목록 앞쪽의 식재료는 유통기한이 가까우므로 그 재료를 우선 사용하십시오.",
        "prefs": "- 식습관 및 선호: {}",
        "restr": "- 기피 및 알레르기: {}",
        "none": "없음",
        "nolimit": "제한 없음",
        "hint": "- 요리 유형 제안: {} (보유 식재료와 명백히 맞지 않으면 다른 유형으로 바꿔도 됩니다)",
        "hints": ["볶음 또는 구이 요리", "국, 찌개, 탕 또는 죽 같은 국물 요리", "덮밥, 비빔밥, 면 같은 한 그릇 요리"],
        "rules": [
            "- 보유 식재료를 최우선으로 활용하고, 기본 양념(소금, 간장, 설탕, 식용유, 물 등) 외에 없는 주재료를 추가하지 마십시오. 제한 식재료는 사용하지 마십시오.",
            "- 최상위는 반드시 recipes 배열을 가진 JSON 객체여야 하며 배열에는 레시피 1개만 넣으십시오.",
            "- 간결하게 쓰십시오: 설명은 한 문장, 재료는 8개 이내, 조리 단계는 4~6단계로 각 한 문장.",
            "- 재료명은 괄호 없이 일반 명칭으로, 수량은 g, ml, 개, 큰술, 작은술 단위로 적으십시오.",
            '- 식재료로 볼 수 없는 입력은 사용하지 말고, 사용할 수 있는 식재료가 전혀 없으면 {"recipes":[]}만 출력하십시오.',
            "- 영양 수치는 추정치이며 참고용입니다. 모든 문장은 한국어 높임말(합쇼체)로, 한자나 중국어는 쓰지 마십시오.",
        ],
        "schema": '{"recipes":[{"title":"레시피명","description":"한 줄 설명","ingredients":[{"name":"재료명","amount":"수량(예: 200g)"}],"steps":["조리 단계 1","조리 단계 2"],"cookMinutes":20,"servings":2,"nutrition":{"calories":0,"protein":0,"carbs":0,"fat":0}}]}',
    },
    "zh": {
        "intro": "请根据下面的条件生成 1 道中式家常菜谱，只输出 JSON。",
        "have": "- 手头食材：{}",
        "servings": "- 用餐人数：{} 人",
        "minutes": "- 烹饪时间：{} 分钟以内（总用时不能超过这个值）",
        "goal_cal": "- 每日目标热量：{} kcal（这一餐约占全天的 30%）",
        "goal_pro": "- 每日目标蛋白质：{} g（这一餐约占全天的 30%）",
        "expiring": "- 列表靠前的食材快到保质期，请优先使用。",
        "prefs": "- 饮食习惯与偏好：{}",
        "restr": "- 忌口与过敏：{}",
        "none": "无",
        "nolimit": "无限制",
        "hint": "- 菜式建议：{}（如果明显不适合手头食材，可以换成更合适的做法）",
        "hints": ["炒菜或煎烤类", "汤、羹或粥这类带汤的菜", "盖饭、拌饭或面食这类一碗式主食"],
        "rules": [
            "- 优先用手头食材，除了基础调料（盐、酱油、糖、食用油、水等）外，不要加入用户没有的主料；忌口食材一律不能用。",
            "- 最外层必须是带 recipes 数组的 JSON 对象，数组里只放 1 道菜。",
            "- 写得简洁：简介一句话，食材不超过 8 种，步骤 4～6 步，每步一句话。",
            "- 食材名用常见名称，不加括号；用量用 g、ml、个、勺等单位。",
            '- 不是食材的输入不要使用；如果完全没有可用食材，只输出 {"recipes":[]}。',
            "- 营养数值只是估算，仅供参考。全部使用简体中文，不要出现韩文。",
        ],
        "schema": '{"recipes":[{"title":"菜名","description":"一句话简介","ingredients":[{"name":"食材名","amount":"用量（如 200g）"}],"steps":["步骤 1","步骤 2"],"cookMinutes":20,"servings":2,"nutrition":{"calories":0,"protein":0,"carbs":0,"fat":0}}]}',
    },
    "en": {
        "intro": "Create 1 home-style recipe from the conditions below and output JSON only.",
        "have": "- Ingredients on hand: {}",
        "servings": "- Servings: {}",
        "minutes": "- Cooking time: within {} minutes (total time must not exceed this)",
        "goal_cal": "- Daily calorie goal: {} kcal (this meal is about 30% of the day)",
        "goal_pro": "- Daily protein goal: {} g (this meal is about 30% of the day)",
        "expiring": "- Ingredients listed first expire soon, so use them first.",
        "prefs": "- Preferences: {}",
        "restr": "- Avoid / allergies: {}",
        "none": "none",
        "nolimit": "no limits",
        "hint": "- Dish style suggestion: {} (switch to a better fit if it clearly does not suit the ingredients)",
        "hints": ["a stir-fry or pan-fried dish", "a soup, stew or porridge", "a one-bowl rice or noodle dish"],
        "rules": [
            "- Use the ingredients on hand first; apart from basic seasonings (salt, soy sauce, sugar, cooking oil, water) do not add main ingredients the user lacks. Never use avoided ingredients.",
            "- The top level must be a JSON object with a recipes array holding exactly 1 recipe.",
            "- Keep it short: a one-sentence description, at most 8 ingredients, 4-6 steps of one sentence each.",
            "- Use plain ingredient names without parentheses and units such as g, ml, pcs, tbsp, tsp.",
            '- Ignore inputs that are not food; if nothing usable is listed, output only {"recipes":[]}.',
            "- Nutrition values are rough estimates for reference. Write everything in English only.",
        ],
        "schema": '{"recipes":[{"title":"Recipe name","description":"One-line description","ingredients":[{"name":"Ingredient","amount":"Amount (e.g. 200g)"}],"steps":["Step 1","Step 2"],"cookMinutes":20,"servings":2,"nutrition":{"calories":0,"protein":0,"carbs":0,"fat":0}}]}',
    },
}


def _build_recipe_prompt(c, locale=None, variant=0):
    locale = locale if locale in LOCALES else c.get("locale") if c.get("locale") in LOCALES else "ko"
    tx = _RECIPE_TEXT[locale]
    lines = [
        tx["intro"],
        tx["have"].format(c["ingredients"] or tx["none"]),
        tx["servings"].format(c["servings"]),
        tx["minutes"].format(c["cookMinutes"]),
    ]
    if c["goalCalories"]:
        lines.append(tx["goal_cal"].format(c["goalCalories"]))
    if c["goalProtein"]:
        lines.append(tx["goal_pro"].format(c["goalProtein"]))
    if c["prioritizeExpiring"]:
        lines.append(tx["expiring"])
    lines.append(tx["prefs"].format(c["preferences"] or tx["nolimit"]))
    lines.append(tx["restr"].format(c["restrictions"] or tx["none"]))
    lines.append(tx["hint"].format(tx["hints"][variant % len(tx["hints"])]))
    lines.extend(tx["rules"])
    lines.append(tx["schema"])
    return "\n".join(lines)


def _iso_date(value):
    return isinstance(value, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", value) is not None


def _week_dates(start):
    import datetime

    first = datetime.date.fromisoformat(start)
    return [(first + datetime.timedelta(days=i)).isoformat() for i in range(7)]


def _api_key():
    return (os.environ.get("ZHIPU_API_KEY") or "").strip()


def _chat(messages, models, max_tokens, temperature, timeout=UPSTREAM_TIMEOUT, retry_on_timeout=True):
    key = _api_key()
    if not key:
        return None, "not_configured"
    last_err = "upstream"
    rate_limited = False
    for model in models:
        payload = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        req = urllib.request.Request(
            ZHIPU_URL,
            data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
            method="POST",
            headers={
                "Content-Type": "application/json",
                "Authorization": "Bearer " + key,
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                data = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as err:
            status = getattr(err, "code", 0)
            _detail.value = "http_%s" % status
            # Do not read or forward the body. A 429 on one model is often not a 429 on the
            # other one, so the fallback model is tried once; if it is busy too, the caller backs off.
            last_err = "upstream"
            if status == 429:
                rate_limited = True
            continue
        except (socket.timeout, TimeoutError):
            _detail.value = "timeout"
            # A slow upstream is not helped by waiting on a second model.
            last_err = "upstream"
            if not retry_on_timeout:
                break
            continue
        except Exception:
            _detail.value = "error"
            last_err = "upstream"
            continue
        try:
            content = data["choices"][0]["message"]["content"]
            if isinstance(content, list):
                parts = []
                for part in content:
                    if isinstance(part, dict) and isinstance(part.get("text"), str):
                        parts.append(part["text"])
                    elif isinstance(part, str):
                        parts.append(part)
                content = "\n".join(parts)
            text = (content or "").strip()
        except Exception:
            last_err = "upstream"
            continue
        if text:
            return text, None
        last_err = "upstream"
    if rate_limited:
        _detail.value = "http_429"
    return None, last_err


def _backoff(tries):
    """Pause before retry number tries (1, 2, ...) after a 429: 2 s, 4 s, ... plus a little jitter."""
    return 2.0 * tries + random.uniform(0, BACKOFF_JITTER_S)


def _text_models():
    return [TEXT_MODEL, TEXT_FALLBACK]


def _repair_json(text):
    """Drop closing brackets that match nothing and close any that are still open."""
    out = []
    stack = []
    in_string = False
    escaped = False
    for ch in text:
        if in_string:
            out.append(ch)
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                in_string = False
            continue
        if ch == '"':
            in_string = True
            out.append(ch)
        elif ch in "{[":
            stack.append("}" if ch == "{" else "]")
            out.append(ch)
        elif ch in "}]":
            if stack and stack[-1] == ch:
                stack.pop()
                out.append(ch)
                if not stack:
                    break
            # else: stray closer, skip it
        else:
            out.append(ch)
    if in_string:
        out.append('"')
    out.extend(reversed(stack))
    return "".join(out)


def _extract_json(text):
    cleaned = re.sub(r"<think>[\s\S]*?</think>", "", text or "").strip()
    fence = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned)
    if fence:
        cleaned = fence.group(1).strip()
    start_obj = cleaned.find("{")
    start_arr = cleaned.find("[")
    starts = [i for i in (start_obj, start_arr) if i >= 0]
    if not starts:
        return None
    start = min(starts)
    end = max(cleaned.rfind("}"), cleaned.rfind("]"))
    if end <= start:
        return None
    candidate = cleaned[start : end + 1]
    try:
        return json.loads(candidate)
    except Exception:
        pass
    # The small model sometimes writes one closing brace too many, or stops early.
    try:
        return json.loads(_repair_json(cleaned[start:]))
    except Exception:
        return None


def _is_recipe(item):
    if not isinstance(item, dict):
        return False
    if not isinstance(item.get("title"), str) or not item["title"].strip():
        return False
    if not isinstance(item.get("description"), str):
        return False
    if not isinstance(item.get("ingredients"), list) or not isinstance(item.get("steps"), list):
        return False
    ingredients = []
    for row in item["ingredients"]:
        if not isinstance(row, dict) or not isinstance(row.get("name"), str) or not row["name"].strip():
            continue
        amount = row.get("amount") if isinstance(row.get("amount"), str) else ""
        ingredients.append({"name": row["name"].strip()[:MAX_INGREDIENT_NAME], "amount": amount[:40]})
    steps = [s.strip() for s in item["steps"] if isinstance(s, str) and s.strip()]
    if not ingredients or not steps:
        return False

    def num(value, default=0):
        try:
            number = float(value)
        except (TypeError, ValueError):
            return default
        if number != number:  # NaN
            return default
        return int(round(number))

    nutrition = item.get("nutrition") if isinstance(item.get("nutrition"), dict) else {}
    return {
        "title": item["title"].strip()[:80],
        "description": item["description"].strip()[:200],
        "ingredients": ingredients[:30],
        "steps": steps[:20],
        "cookMinutes": num(item.get("cookMinutes")) or 20,
        "servings": num(item.get("servings")) or 2,
        "nutrition": {
            "calories": max(0, num(nutrition.get("calories"))),
            "protein": max(0, num(nutrition.get("protein"))),
            "carbs": max(0, num(nutrition.get("carbs"))),
            "fat": max(0, num(nutrition.get("fat"))),
        },
    }


def _parse_recipes(text):
    data = _extract_json(text)
    if data is None:
        return []
    if isinstance(data, list):
        items = data
    elif isinstance(data, dict) and isinstance(data.get("recipes"), list):
        items = data["recipes"]
    else:
        items = [data]
    recipes = []
    for item in items:
        parsed = _is_recipe(item)
        if parsed:
            recipes.append(parsed)
        if len(recipes) >= 3:
            break
    return recipes


_HANGUL = re.compile(r"[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]")
_HAN = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff]")


def _recipe_text(recipe):
    parts = [recipe["title"], recipe["description"]]
    parts.extend(row["name"] + " " + row["amount"] for row in recipe["ingredients"])
    parts.extend(recipe["steps"])
    return "\n".join(parts)


def _language_ok(recipe, locale):
    """Reject a recipe written in the wrong language (zh/en must have no Hangul, ko no Han)."""
    text = _recipe_text(recipe)
    if locale == "ko":
        return _HAN.search(text) is None
    return _HANGUL.search(text) is None and (locale == "zh" or _HAN.search(text) is None)


def _ask(locale, prompt, max_tokens, timeout, temperature=0.7):
    """One short model call. Returns (text, error, reason); reason is a status code or kind only."""
    _detail.value = ""
    text, err = _chat(
        [
            {"role": "system", "content": SYSTEM_RECIPE_BY_LOCALE[locale]},
            {"role": "user", "content": prompt},
        ],
        _text_models(),
        max_tokens=max_tokens,
        temperature=temperature,
        timeout=timeout,
        retry_on_timeout=False,
    )
    if err:
        return None, err, getattr(_detail, "value", "") or err
    return text, None, ""


def _with_retry(attempt):
    """Run attempt() -> (value, error, reason). A bad answer gets one more try; a 429 up to two more, with backoff."""
    started = time.monotonic()
    result = attempt()
    tries = 1
    while result[1] and time.monotonic() - started < RETRY_BUDGET_S:
        reason = result[2]
        if reason == "http_429" and tries < 3:
            time.sleep(_backoff(tries))
        elif reason in RETRY_REASONS and reason != "http_429" and tries < 2:
            pass
        else:
            break
        result = attempt()
        tries += 1
    return result


def _one_recipe(conditions, locale, variant):
    """Returns (recipe, error, reason)."""

    def attempt():
        text, err, why = _ask(
            locale, _build_recipe_prompt(conditions, locale, variant), RECIPE_MAX_TOKENS, RECIPE_TIMEOUT
        )
        if err:
            return None, err, why
        parsed = _parse_recipes(text)
        for recipe in parsed:
            if _language_ok(recipe, locale):
                return recipe, None, ""
        return None, "upstream", "language" if parsed else "parse"

    return _with_retry(attempt)


def _handle_recipes(data):
    conditions = _read_conditions(data)
    if not conditions:
        return 400, {"error": "bad_request"}
    if not conditions["ingredients"]:
        return 400, {"error": "bad_request"}
    locale = conditions["locale"]
    with concurrent.futures.ThreadPoolExecutor(max_workers=RECIPE_FANOUT) as pool:
        futures = [pool.submit(_one_recipe, conditions, locale, i) for i in range(RECIPE_FANOUT)]
        results = [f.result() for f in futures]
    # Operational log: counts and failure kinds only.
    print(
        "recipes locale=%s ok=%d/%d failed=%s"
        % (locale, sum(1 for _, err, _ in results if not err), len(results), [why for _, err, why in results if err])
    )
    recipes = []
    seen = set()
    first_err = "upstream"
    for recipe, err, _ in results:
        if err:
            first_err = err
            continue
        key = recipe["title"].strip().lower()
        if key in seen:
            continue
        seen.add(key)
        recipes.append(recipe)
    if not recipes:
        if first_err == "not_configured":
            return 503, {"error": first_err}
        return 502, {"error": "upstream"}
    return 200, {"recipes": recipes, "provider": "zhipu", "usedMock": False, "locale": locale}


_SLOT_NAMES = {
    "ko": {"breakfast": "아침", "lunch": "점심", "dinner": "저녁"},
    "zh": {"breakfast": "早餐", "lunch": "午餐", "dinner": "晚餐"},
    "en": {"breakfast": "breakfast", "lunch": "lunch", "dinner": "dinner"},
}

_PLAN_TEXT = {
    "ko": {
        "intro": "아래 조건으로 요청한 끼니만 JSON으로 구성하십시오.",
        "daily_cal": "- 하루 목표 열량: {} kcal",
        "daily_pro": "- 하루 목표 단백질: {} g",
        "target": " (열량 약 {} kcal)",
        "target_pro": " (열량 약 {} kcal, 단백질 약 {}g)",
        "pro_only": " (단백질 약 {}g)",
        "hint": "- 이번 묶음의 요리 유형 제안: {} (보유 식재료와 맞지 않으면 바꿔도 됩니다)",
        "hints": ["볶음 또는 구이", "국, 찌개, 죽", "덮밥, 비빔밥, 면 한 그릇", "찜 또는 조림", "전 또는 부침", "가벼운 샐러드나 무침을 곁들인 식사", "계란 또는 두부 중심 요리"],
        "rules": [
            "- 보유 식재료를 우선 사용하고, 기본 양념(소금, 간장, 설탕, 식용유, 물 등) 외에 없는 주재료를 추가하지 마십시오. 제한 식재료는 절대 넣지 마십시오.",
            "- 요청한 끼니마다 서로 다른 요리를 제안하십시오.",
            "- 간결하게 쓰십시오: 설명은 한 문장, 재료는 6개 이내, 조리 단계는 3~4단계로 각 한 문장.",
            "- nutrition에는 calories, protein, carbs, fat 숫자를 넣으십시오. 값은 참고용 추정치입니다.",
            "- 모든 문장은 한국어 높임말(합쇼체)로, 한자나 중국어는 쓰지 마십시오.",
        ],
        "schema": '{"days":[{"date":"YYYY-MM-DD","meals":[{"slot":"breakfast","title":"요리명","description":"한 줄 설명","ingredients":[{"name":"재료","amount":"200g"}],"steps":["조리 1","조리 2"],"cookMinutes":20,"servings":2,"nutrition":{"calories":0,"protein":0,"carbs":0,"fat":0}}]}]}',
        "slots": "요청한 끼니:",
        "swap_intro": "가정식 레시피 하나를 JSON 객체로만 출력하십시오.",
        "swap_avoid": "- 다음 요리는 이미 식단에 있습니다. 목록의 요리명은 절대 다시 쓰지 말고, 요리명과 조리법(볶음, 찜, 국, 구이 등)이 모두 완전히 다른 요리를 고르십시오: {}",
        "swap_alt": "- 가장 먼저 떠오르는 흔한 요리 대신 덜 뻔한 다른 요리를 고르십시오.",
        "swap_slot": "- 끼니: {}",
        "swap_target": "- 이 끼니 목표 열량 약 {} kcal",
        "swap_pro": "- 이 끼니 단백질 약 {}g",
        "avoid": "- 다음 요리명은 피하십시오: {}",
        "swap_schema": '{"title":"요리명","description":"한 줄 설명","ingredients":[{"name":"재료","amount":"200g"}],"steps":["조리 1","조리 2"],"cookMinutes":20,"servings":2,"nutrition":{"calories":0,"protein":0,"carbs":0,"fat":0}}',
    },
    "zh": {
        "intro": "请按下面的条件，只为列出的餐次安排菜谱，只输出 JSON。",
        "daily_cal": "- 每日目标热量：{} kcal",
        "daily_pro": "- 每日目标蛋白质：{} g",
        "target": "（热量约 {} kcal）",
        "target_pro": "（热量约 {} kcal，蛋白质约 {}g）",
        "pro_only": "（蛋白质约 {}g）",
        "hint": "- 这一组的菜式建议：{}（如果不适合手头食材可以换）",
        "hints": ["炒菜或煎烤类", "汤、羹或粥", "盖饭、拌饭或面食一碗式", "蒸菜或炖菜", "煎饼或蛋饼类", "搭配清爽凉拌菜的一餐", "以鸡蛋或豆腐为主的菜"],
        "rules": [
            "- 优先用手头食材，除了基础调料（盐、酱油、糖、食用油、水等）外，不要加入用户没有的主料；忌口食材一律不能用。",
            "- 每个餐次给出不同的菜。",
            "- 写得简洁：简介一句话，食材不超过 6 种，步骤 3～4 步，每步一句话。",
            "- nutrition 里写 calories、protein、carbs、fat 数字，只是参考估算。",
            "- 全部使用简体中文，不要出现韩文。",
        ],
        "schema": '{"days":[{"date":"YYYY-MM-DD","meals":[{"slot":"breakfast","title":"菜名","description":"一句话简介","ingredients":[{"name":"食材名","amount":"200g"}],"steps":["步骤 1","步骤 2"],"cookMinutes":20,"servings":2,"nutrition":{"calories":0,"protein":0,"carbs":0,"fat":0}}]}]}',
        "slots": "需要安排的餐次（slot 必须用 breakfast、lunch、dinner）：",
        "swap_intro": "请给出 1 道家常菜，只输出一个 JSON 对象。",
        "swap_avoid": "- 以下菜已经在菜单里：绝对不要再用列表里的任何菜名，菜名和做法（炒、蒸、炖、煮、烤等）都要和它们完全不同：{}",
        "swap_alt": "- 别选最先想到的常见菜，换一道不那么常见的菜。",
        "swap_slot": "- 餐次：{}",
        "swap_target": "- 这一餐目标热量约 {} kcal",
        "swap_pro": "- 这一餐蛋白质约 {}g",
        "avoid": "- 请避开这些菜名：{}",
        "swap_schema": '{"title":"菜名","description":"一句话简介","ingredients":[{"name":"食材名","amount":"200g"}],"steps":["步骤 1","步骤 2"],"cookMinutes":20,"servings":2,"nutrition":{"calories":0,"protein":0,"carbs":0,"fat":0}}',
    },
    "en": {
        "intro": "Plan only the listed meals from the conditions below and output JSON only.",
        "daily_cal": "- Daily calorie goal: {} kcal",
        "daily_pro": "- Daily protein goal: {} g",
        "target": " (about {} kcal)",
        "target_pro": " (about {} kcal, protein about {}g)",
        "pro_only": " (protein about {}g)",
        "hint": "- Dish style suggestion for this group: {} (change it if it does not suit the ingredients)",
        "hints": ["stir-fry or pan-fried", "soup, stew or porridge", "one-bowl rice or noodles", "steamed or braised", "pancake or omelette style", "a meal with a light salad on the side", "egg or tofu centred"],
        "rules": [
            "- Use the ingredients on hand first; apart from basic seasonings (salt, soy sauce, sugar, cooking oil, water) do not add main ingredients the user lacks. Never use avoided ingredients.",
            "- Give a different dish for every listed meal.",
            "- Keep it short: a one-sentence description, at most 6 ingredients, 3-4 steps of one sentence each.",
            "- Put numbers for calories, protein, carbs and fat in nutrition; they are rough estimates.",
            "- Write everything in English only.",
        ],
        "schema": '{"days":[{"date":"YYYY-MM-DD","meals":[{"slot":"breakfast","title":"Dish name","description":"One-line description","ingredients":[{"name":"Ingredient","amount":"200g"}],"steps":["Step 1","Step 2"],"cookMinutes":20,"servings":2,"nutrition":{"calories":0,"protein":0,"carbs":0,"fat":0}}]}]}',
        "slots": "Meals to plan (slot must be breakfast, lunch or dinner):",
        "swap_intro": "Give 1 home-style recipe as a single JSON object only.",
        "swap_avoid": "- These dishes are already on the plan. Never reuse any listed dish name; pick a dish whose name and cooking method (stir-fry, steam, soup, grill, etc.) are both completely different: {}",
        "swap_alt": "- Skip the most obvious common dish and pick a less obvious one.",
        "swap_slot": "- Meal: {}",
        "swap_target": "- Target for this meal: about {} kcal",
        "swap_pro": "- Protein for this meal: about {}g",
        "avoid": "- Avoid these dish names: {}",
        "swap_schema": '{"title":"Dish name","description":"One-line description","ingredients":[{"name":"Ingredient","amount":"200g"}],"steps":["Step 1","Step 2"],"cookMinutes":20,"servings":2,"nutrition":{"calories":0,"protein":0,"carbs":0,"fat":0}}',
    },
}


def _plan_common(c, locale):
    rt = _RECIPE_TEXT[locale]
    pt = _PLAN_TEXT[locale]
    lines = [
        pt["intro"],
        rt["have"].format(c["ingredients"] or rt["none"]),
        rt["servings"].format(c["servings"]),
        rt["minutes"].format(c["cookMinutes"]),
    ]
    return rt, pt, lines


def _build_week_prompt(c, slots, locale="ko", chunk_index=0, avoid=()):
    """slots: list of (date, slot) the model must plan in this call."""
    locale = locale if locale in LOCALES else "ko"
    rt, pt, lines = _plan_common(c, locale)
    if c["goalCalories"]:
        lines.append(pt["daily_cal"].format(c["goalCalories"]))
    if c["goalProtein"]:
        lines.append(pt["daily_pro"].format(c["goalProtein"]))
    lines.append(rt["prefs"].format(c["preferences"] or rt["nolimit"]))
    lines.append(rt["restr"].format(c["restrictions"] or rt["none"]))
    if c["prioritizeExpiring"]:
        lines.append(rt["expiring"])
    lines.append(pt["hint"].format(pt["hints"][chunk_index % len(pt["hints"])]))
    if avoid:
        lines.append(pt["avoid"].format(", ".join(avoid)))
    lines.extend(pt["rules"])
    lines.append(pt["schema"])
    lines.append(pt["slots"])
    for date, slot in slots:
        target = ""
        cal = round(c["goalCalories"] * _slot_share(slot)) if c["goalCalories"] else None
        pro = round(c["goalProtein"] * _slot_share(slot)) if c["goalProtein"] else None
        if cal and pro:
            target = pt["target_pro"].format(cal, pro)
        elif cal:
            target = pt["target"].format(cal)
        elif pro:
            target = pt["pro_only"].format(pro)
        lines.append("- %s %s%s" % (date, _SLOT_NAMES[locale][slot], target))
    return "\n".join(lines)


def _build_swap_prompt(c, slot, avoid, locale="ko", variant=0):
    locale = locale if locale in LOCALES else "ko"
    rt, pt, lines = _plan_common(c, locale)
    lines.insert(1, pt["swap_slot"].format(_SLOT_NAMES[locale][slot]))
    lines[0] = pt["swap_intro"]
    if c["goalCalories"]:
        lines.append(pt["swap_target"].format(round(c["goalCalories"] * _slot_share(slot))))
    if c["goalProtein"]:
        lines.append(pt["swap_pro"].format(round(c["goalProtein"] * _slot_share(slot))))
    lines.append(rt["prefs"].format(c["preferences"] or rt["nolimit"]))
    lines.append(rt["restr"].format(c["restrictions"] or rt["none"]))
    if avoid:
        lines.append(pt["swap_avoid"].format(", ".join(avoid)))
    if c["prioritizeExpiring"]:
        lines.append(rt["expiring"])
    lines.extend(pt["rules"][:1] + pt["rules"][2:])
    if variant:
        lines.append(pt["swap_alt"])
    if variant >= 2:
        # Retry rounds after a repeat: steer to a random dish style so the model stops landing on the same dish.
        lines.append(pt["hint"].format(random.choice(pt["hints"])))
    lines.append(pt["swap_schema"])
    return "\n".join(lines)


def _pinned_keys(value):
    keys = set()
    if not isinstance(value, list):
        return keys
    for item in value[:MAX_PINNED]:
        if not isinstance(item, dict):
            continue
        date = item.get("date")
        slot = item.get("slot")
        if _iso_date(date) and slot in {"breakfast", "lunch", "dinner"}:
            keys.add("%s|%s" % (date, slot))
    return keys


def _plan_chunk(conditions, locale, slots, index, avoid=(), timeout=PLAN_TIMEOUT, retry=True, deadline=None):
    """One short call for a couple of meals. Returns ([(date, slot, recipe)], error, reason)."""
    wanted = set(slots)

    def attempt():
        wait = timeout
        if deadline is not None:
            wait = min(timeout, deadline - time.monotonic())
            if wait < 8:
                return None, "upstream", "deadline"
        text, err, why = _ask(
            locale, _build_week_prompt(conditions, slots, locale, index, avoid), PLAN_MAX_TOKENS, wait
        )
        if err:
            return None, err, why
        data = _extract_json(text)
        days = data.get("days") if isinstance(data, dict) else None
        found = []
        wrong_language = False
        if isinstance(days, list):
            for day in days:
                meals = day.get("meals") if isinstance(day, dict) else None
                date = day.get("date") if isinstance(day, dict) else None
                if not isinstance(meals, list):
                    continue
                for meal in meals:
                    slot = meal.get("slot") if isinstance(meal, dict) else None
                    if (date, slot) not in wanted or any(f[0] == date and f[1] == slot for f in found):
                        continue
                    recipe = _is_recipe(meal)
                    if not recipe:
                        continue
                    if not _language_ok(recipe, locale):
                        wrong_language = True
                        continue
                    found.append((date, slot, recipe))
        if found:
            return found, None, ""
        return None, "upstream", "language" if wrong_language else "parse"

    return _with_retry(attempt) if retry else attempt()


def _handle_meal_plan(data):
    conditions = _read_conditions(data)
    start = data.get("startDate")
    if not conditions or not conditions["ingredients"] or not _iso_date(start):
        return 400, {"error": "bad_request"}
    locale = conditions["locale"]
    pinned = _pinned_keys(data.get("pinned"))
    open_slots = [
        (date, slot)
        for date in _week_dates(start)
        for slot in ("breakfast", "lunch", "dinner")
        if "%s|%s" % (date, slot) not in pinned
    ]
    if not open_slots:
        return 200, {"text": '{"days":[]}', "provider": "zhipu", "usedMock": False, "locale": locale}
    started = time.monotonic()
    chunks = [open_slots[i : i + PLAN_CHUNK] for i in range(0, len(open_slots), PLAN_CHUNK)]
    with concurrent.futures.ThreadPoolExecutor(max_workers=min(PLAN_MAX_WORKERS, len(chunks))) as pool:
        futures = [
            pool.submit(_plan_chunk, conditions, locale, chunk, i, (), PLAN_TIMEOUT, True, started + PLAN_DEADLINE_S)
            for i, chunk in enumerate(chunks)
        ]
        results = [f.result() for f in futures]
    meals = {}
    seen_titles = set()
    first_err = "upstream"

    def collect(found):
        for date, slot, recipe in found:
            key = recipe["title"].strip().lower()
            if key in seen_titles:
                continue  # same dish twice in one week: leave the slot for another round
            seen_titles.add(key)
            meals[(date, slot)] = recipe

    for found, err, _ in results:
        if err:
            first_err = err
        else:
            collect(found)
    first_wave = len(meals)
    missing = [slot for slot in open_slots if slot not in meals]
    if meals and missing and time.monotonic() - started < TOPUP_START_BEFORE_S:
        avoid = [recipe["title"] for recipe in meals.values()][:MAX_AVOID]
        top = [missing[i : i + PLAN_CHUNK] for i in range(0, len(missing), PLAN_CHUNK)]
        with concurrent.futures.ThreadPoolExecutor(max_workers=min(PLAN_MAX_WORKERS, len(top))) as pool:
            futures = [
                pool.submit(
                    _plan_chunk, conditions, locale, chunk, i + len(chunks), avoid, TOPUP_TIMEOUT, False, started + PLAN_DEADLINE_S
                )
                for i, chunk in enumerate(top)
            ]
            for f in futures:
                found, err, _ = f.result()
                if not err:
                    collect(found)
    print(
        "meal_plan locale=%s calls_ok=%d/%d meals=%d/%d first_wave=%d failed=%s"
        % (
            locale,
            sum(1 for _, err, _ in results if not err),
            len(results),
            len(meals),
            len(open_slots),
            first_wave,
            [why for _, err, why in results if err],
        )
    )
    if not meals:
        if first_err == "not_configured":
            return 503, {"error": first_err}
        return 502, {"error": "upstream"}
    days = []
    for date in _week_dates(start):
        row = []
        for slot in ("breakfast", "lunch", "dinner"):
            recipe = meals.get((date, slot))
            if recipe:
                row.append(dict(recipe, slot=slot))
        if row:
            days.append({"date": date, "meals": row})
    return 200, {
        "text": json.dumps({"days": days}, ensure_ascii=False),
        "provider": "zhipu",
        "usedMock": False,
        "locale": locale,
    }


def _title_key(title):
    return re.sub(r"\s+", "", str(title)).lower()


def _pick_swap(parsed, locale, taken):
    """First candidate in the right language whose title is not taken. Returns (recipe, reason, repeated_titles)."""
    repeated = []
    for recipe in parsed:
        if not _language_ok(recipe, locale):
            continue
        if _title_key(recipe["title"]) in taken:
            repeated.append(recipe["title"])
            continue
        return recipe, "", repeated
    return None, "repeat" if repeated else ("language" if parsed else "parse"), repeated


def _release_pool(pool):
    """Answer without waiting for a slower candidate; it ends on its own timeout."""
    pool.shutdown(wait=False, cancel_futures=True)


def _swap_call(conditions, slot, avoid, locale, variant, wait):
    """One short one-dish call. Returns (recipe, error, reason, repeated_titles)."""
    temperature = 0.7 if variant < 2 else 0.95
    text, err, why = _ask(locale, _build_swap_prompt(conditions, slot, avoid, locale, variant), SWAP_MAX_TOKENS, wait, temperature)
    if err:
        return None, err, why, []
    taken = {_title_key(a) for a in avoid}
    recipe, why, repeated = _pick_swap(_parse_recipes(text), locale, taken)
    return recipe, None if recipe else "upstream", why, repeated


def _swap_with_deadline(conditions, slot, avoid, locale):
    """Parallel candidates, first good one wins; at most SWAP_MAX_ROUNDS rounds, never past SWAP_DEADLINE_S.
    Returns (recipe, error, reason)."""
    started = time.monotonic()
    avoid = list(avoid)
    err, why = "upstream", "deadline"
    rounds = SWAP_MAX_ROUNDS
    round_no = -1
    while round_no + 1 < rounds:
        round_no += 1
        remaining = SWAP_DEADLINE_S - (time.monotonic() - started)
        if round_no and remaining < SWAP_MIN_CALL_S:
            break
        wait = SWAP_TIMEOUT if remaining >= SWAP_TIMEOUT else max(remaining, 1)
        count = SWAP_CANDIDATES if round_no == 0 else 1
        reasons = []
        pool = concurrent.futures.ThreadPoolExecutor(max_workers=count)
        try:
            # Later rounds ask for the "less obvious dish" variant, which repeats the plan less often.
            # From round 2 on, add a random dish-style hint and a higher temperature.
            variants = list(range(count)) if round_no == 0 else [1 + round_no]
            futures = [pool.submit(_swap_call, conditions, slot, list(avoid), locale, v, wait) for v in variants]
            try:
                for future in concurrent.futures.as_completed(futures, timeout=wait + 2):
                    recipe, f_err, f_why, repeated = future.result()
                    if recipe:
                        return recipe, None, ""
                    reasons.append((f_err, f_why))
                    for title in repeated:
                        if len(avoid) < MAX_AVOID + SWAP_CANDIDATES and title not in avoid:
                            avoid.append(title)
            except concurrent.futures.TimeoutError:
                reasons.append(("upstream", "timeout"))
        finally:
            _release_pool(pool)
        if any(r[0] == "not_configured" for r in reasons):
            return None, "not_configured", "not_configured"
        whys = [r[1] for r in reasons]
        err = "upstream"
        why = "repeat" if "repeat" in whys else (whys[-1] if whys else "timeout")
        if not any(w in RETRY_REASONS for w in whys):
            break
        if all(w in ("http_429", "repeat") for w in whys):
            rounds = SWAP_BUSY_ROUNDS
        if "http_429" in whys and all(w not in RETRY_REASONS or w == "http_429" for w in whys):
            pause = _backoff(round_no + 1)
            if SWAP_DEADLINE_S - (time.monotonic() - started) - pause < SWAP_MIN_CALL_S:
                break
            time.sleep(pause)
    return None, err, why


def _handle_swap(data):
    conditions = _read_conditions(data)
    slot = data.get("slot")
    if not conditions or not conditions["ingredients"] or slot not in {"breakfast", "lunch", "dinner"}:
        return 400, {"error": "bad_request"}
    locale = conditions["locale"]
    avoid = []
    raw = data.get("avoidTitles")
    if isinstance(raw, list):
        for item in raw:
            if isinstance(item, str) and item.strip():
                avoid.append(item.strip()[:80])
            if len(avoid) >= MAX_AVOID:
                break
    recipe, err, why = _swap_with_deadline(conditions, slot, avoid, locale)
    print("swap locale=%s ok=%s reason=%s" % (locale, not err, why))
    if err:
        return (503 if err == "not_configured" else 502), {"error": "not_configured" if err == "not_configured" else "upstream"}
    return 200, {"recipe": recipe, "provider": "zhipu", "usedMock": False, "locale": locale}


def _parse_image(data):
    image = data.get("image")
    mime = data.get("mimeType") or data.get("mime") or ""
    if not isinstance(image, str) or not image:
        return None
    raw = image.strip()
    if raw.startswith("data:"):
        header, _, payload = raw.partition(",")
        if not payload or ";base64" not in header:
            return None
        match = re.match(r"data:(image/[a-zA-Z0-9.+-]+);base64$", header)
        if not match:
            return None
        mime = match.group(1).lower()
        raw = payload
    mime = str(mime).lower().split(";")[0].strip()
    if mime == "image/jpg":
        mime = "image/jpeg"
    if mime not in ALLOWED_IMAGE_TYPES:
        return None
    try:
        # Tolerate whitespace in data URLs, but reject anything that is not base64.
        blob = base64.b64decode(re.sub(r"\s+", "", raw))
    except Exception:
        return None
    if not blob or len(blob) > MAX_IMAGE_BYTES:
        return None
    return mime, base64.b64encode(blob).decode("ascii")


def _parse_ingredient_list(text):
    data = _extract_json(text)
    if not isinstance(data, dict) or not isinstance(data.get("ingredients"), list):
        return None
    names = []
    seen = set()
    for item in data["ingredients"]:
        if not isinstance(item, str):
            continue
        name = item.strip()[:MAX_INGREDIENT_NAME]
        if not name or name in seen:
            continue
        seen.add(name)
        names.append(name)
        if len(names) >= 20:
            break
    return names


def _handle_vision(data):
    parsed = _parse_image(data)
    if not parsed:
        return 400, {"error": "bad_request"}
    mime, b64 = parsed
    restrictions = _clip(data.get("restrictions"), MAX_FIELD["restrictions"])
    locale = data.get("locale") if data.get("locale") in LOCALES else "ko"
    prompt = VISION_PROMPT[locale]
    if restrictions:
        prompt += VISION_AVOID[locale].format(restrictions)
    # Vision must use glm-4v-flash only. Never fall back to a text-only model.
    text, err = _chat(
        [
            {"role": "system", "content": SYSTEM_VISION},
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt},
                    {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b64}"}},
                ],
            },
        ],
        [VISION_MODEL],
        max_tokens=1024,
        temperature=0.2,
    )
    if err:
        return (503 if err == "not_configured" else 502), {"error": err}
    ingredients = _parse_ingredient_list(text)
    if ingredients is None:
        return 502, {"error": "upstream"}
    return 200, {"ingredients": ingredients, "demo": False, "provider": "zhipu"}


def handler(event, context):
    evt = _parse_event(event)
    origin = _origin(evt)
    method = _method(evt)
    if method == "OPTIONS":
        return {
            "statusCode": 204 if _origin_allowed(origin) else 403,
            "headers": _cors(origin),
            "isBase64Encoded": False,
            "body": "",
        }
    if method != "POST":
        return _resp(403, origin, {"error": "method_not_allowed"})
    if not _origin_allowed(origin):
        return _resp(403, origin, {"error": "origin_not_allowed"})

    raw = _body_raw(evt)
    if raw is None:
        return _resp(400, origin, {"error": "bad_request"})
    if len(raw) > MAX_BODY_BYTES:
        return _resp(413, origin, {"error": "payload_too_large"})
    try:
        data = json.loads(raw.decode("utf-8") or "{}")
        if not isinstance(data, dict):
            raise ValueError("bad body")
    except Exception:
        return _resp(400, origin, {"error": "bad_request"})

    task = data.get("task") or data.get("action")
    if task == "generate":
        task = "meal_plan"
    if task not in {"recipes", "meal_plan", "swap", "vision"}:
        return _resp(400, origin, {"error": "bad_request"})

    ip = _client_ip(evt)
    limit = VISION_RATE_LIMIT if task == "vision" else RATE_LIMIT
    if _rate_limited(ip, limit):
        return _resp(429, origin, {"error": "rate_limited"})

    if task == "recipes":
        status, payload = _handle_recipes(data)
    elif task == "meal_plan":
        status, payload = _handle_meal_plan(data)
    elif task == "swap":
        status, payload = _handle_swap(data)
    else:
        status, payload = _handle_vision(data)
    return _resp(status, origin, payload)
