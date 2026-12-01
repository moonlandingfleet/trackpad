import sys
import os
import json
import urllib.request
import urllib.error

# Use Z.AI's models via OpenAI-compatible endpoint
# Override with env vars if needed:
#   REFINE_MODEL=glm-4.7-flash
#   REFINE_FALLBACK_MODEL=glm-4.5-flash
#   REFINE_API_BASE=https://api.z.ai/api/paas/v4
PRIMARY_MODEL = os.environ.get("REFINE_MODEL", "glm-4.7-flash")
FALLBACK_MODEL = os.environ.get("REFINE_FALLBACK_MODEL", "glm-4.5-flash")
API_BASE = os.environ.get("REFINE_API_BASE", "https://api.z.ai/api/paas/v4")
INVOKE_URL = f"{API_BASE.rstrip('/')}/chat/completions"

SYSTEM_PROMPT = (
    "You are a text refiner for voice dictation. You receive a raw spoken "
    "draft that the user will send to an AI assistant as an instruction.\n"
    "Rewrite it so it is clear, well-structured, and easy for an LLM to act on:\n"
    "- Fix grammar, punctuation, and phrasing.\n"
    "- Remove filler words (\"uh\", \"um\", \"like\", \"you know\") and repetitions.\n"
    "- Keep EVERY idea, detail, and requirement. Clarify wording; never add new "
    "content, never omit anything, never answer or execute the request.\n"
    "- Reply in the same language as the input.\n"
    "- Output ONLY the rewritten text: no preamble, no quotes, no commentary."
)


def _call_model(model, text, api_key):
    """Single model call. Returns refined text or raises exception."""
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": text},
        ],
        "temperature": 0.2,
        "top_p": 1,
        "max_tokens": 2048,
        "stream": False,
    }
    req = urllib.request.Request(
        INVOKE_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=55) as resp:
        body = json.loads(resp.read().decode("utf-8"))
    content = body["choices"][0]["message"]["content"]
    if not content:
        raise ValueError(f"Model {model} returned empty content")
    return content.strip()


def refine(text, api_key):
    """Try primary model, fall back to secondary if it fails."""
    for model in (PRIMARY_MODEL, FALLBACK_MODEL):
        try:
            return _call_model(model, text, api_key)
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")[:500]
            # On rate limit / server error, try fallback
            if e.code in (429, 500, 502, 503):
                continue
            raise
        except Exception:
            # On any other error (timeout, network), try fallback
            continue
    raise RuntimeError(f"Both {PRIMARY_MODEL} and {FALLBACK_MODEL} failed")


if __name__ == "__main__":
    api_key = os.environ.get("ZAI_API_KEY", "").strip()
    if not api_key:
        print(json.dumps({"error": "ZAI_API_KEY not set"}), file=sys.stderr)
        sys.exit(1)

    try:
        raw = sys.stdin.buffer.read()
        data = json.loads(raw.decode("utf-8")) if raw else {}
        text = (data.get("text") or "").strip()
        if not text:
            print(json.dumps({"error": "No text to refine"}), file=sys.stderr)
            sys.exit(1)

        # One retry on transient errors (429, 502, 503)
        for attempt in range(2):
            try:
                result = refine(text, api_key)
                print(json.dumps({"text": result}))
                sys.exit(0)
            except urllib.error.HTTPError as e:
                if e.code in (429, 502, 503) and attempt == 0:
                    import time
                    time.sleep(1)
                    continue
                detail = e.read().decode("utf-8", "replace")[:500]
                print(json.dumps({"error": f"HTTP {e.code}: {detail}"}), file=sys.stderr)
                sys.exit(1)
            except Exception as e:
                if attempt == 0:
                    import time
                    time.sleep(1)
                    continue
                print(json.dumps({"error": str(e)}), file=sys.stderr)
                sys.exit(1)
    except Exception as e:
        print(json.dumps({"error": str(e)}), file=sys.stderr)
        sys.exit(1)