import sys
import os
import json
import riva.client

# Parakeet-tdt-0.6b-v3 — multilingual ASR (25 European languages).
# The model auto-detects the spoken language; language_code is only a hint.
FUNCTION_ID = "2b940e91-a70e-4483-a958-d50408b96589"

# Client sends bare 2-letter codes; this endpoint only serves specific locale
# variants (en-US is rejected, en-GB is served), so map to documented ones.
DEFAULT_REGIONS = {
    "en": "en-GB",
    "es": "es-ES",
}


def normalize_language(lang):
    lang = (lang or "").strip() or "en-US"
    if "-" not in lang:
        return DEFAULT_REGIONS.get(lang.lower(), lang)
    return lang


def transcribe(audio_data, api_key, language="en-US"):
    auth = riva.client.Auth(
        uri="grpc.nvcf.nvidia.com:443",
        use_ssl=True,
        metadata_args=[
            ["function-id", FUNCTION_ID],
            ["authorization", f"Bearer {api_key}"],
        ],
    )
    asr_service = riva.client.ASRService(auth)

    config = riva.client.RecognitionConfig(
        encoding=riva.client.AudioEncoding.LINEAR_PCM,
        sample_rate_hertz=16000,
        language_code=language,
        max_alternatives=1,
        enable_automatic_punctuation=True,
    )

    response = asr_service.offline_recognize(audio_data, config)
    results = []
    if response.results:
        for result in response.results:
            for alt in result.alternatives:
                results.append(alt.transcript)
    print(json.dumps({"text": " ".join(results)}))


if __name__ == "__main__":
    api_key = os.environ.get("NVIDIA_API_KEY", "").strip()
    if not api_key:
        print(json.dumps({"error": "NVIDIA_API_KEY not set"}), file=sys.stderr)
        sys.exit(1)

    source = sys.argv[1] if len(sys.argv) > 1 else "-"
    language = normalize_language(sys.argv[2] if len(sys.argv) > 2 else "en")

    try:
        if source == "-":
            audio_data = sys.stdin.buffer.read()
        else:
            with open(source, "rb") as f:
                audio_data = f.read()

        if not audio_data:
            print(json.dumps({"error": "No audio data received"}), file=sys.stderr)
            sys.exit(1)

        transcribe(audio_data, api_key, language)
    except Exception as e:
        print(json.dumps({"error": str(e)}), file=sys.stderr)
        sys.exit(1)
