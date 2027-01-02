#!/usr/bin/env python3
"""
Reusable deploy script for physics-alevel-api Cloudflare Worker.
Reads CLOUDFLARE_API_TOKEN from environment (never hardcoded).
Uses multipart upload to attach D1 (DB), R2 (MEDIA), and plain-text vars.
"""
import json
import os
import sys
import urllib.error
import urllib.request
import uuid

sys.dont_write_bytecode = True

ACCOUNT_ID = "e2c6594d24d738aa242e4c2f826eb716"
SCRIPT_NAME = "physics-alevel-api"
D1_DATABASE_ID = "5492e9b4-58a0-4872-8665-3ea1ca8cb1ee"
R2_BUCKET_NAME = "physics-alevel-media"
PUBLIC_BASE_URL = "https://physics-alevel-api.chawanon4555.workers.dev"
API_BASE = f"https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}"


def cf_request(method, path, body=None, content_type="application/json", tok=""):
    req = urllib.request.Request(
        API_BASE + path,
        data=body,
        method=method,
        headers={
            "Authorization": f"Bearer {tok}",
            "Content-Type": content_type,
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Cloudflare API {method} {path} -> HTTP {e.code}: {raw}")


def build_multipart(metadata, worker_js_bytes):
    boundary = "----CFWorkerBoundary" + uuid.uuid4().hex
    parts = []
    # metadata part
    parts.append(
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="metadata"\r\n'
        f"Content-Type: application/json\r\n\r\n"
        f"{json.dumps(metadata)}\r\n".encode("utf-8")
    )
    # worker.js ES module part
    parts.append(
        (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="worker.js"; filename="worker.js"\r\n'
            f"Content-Type: application/javascript+module\r\n\r\n"
        ).encode("utf-8")
        + worker_js_bytes
        + b"\r\n"
    )
    parts.append(f"--{boundary}--\r\n".encode("utf-8"))
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


def main():
    tok = os.environ.get("CLOUDFLARE_API_TOKEN", "").strip()
    if not tok:
        raise SystemExit("Missing CLOUDFLARE_API_TOKEN env var")

    worker_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "src", "worker.js")
    with open(worker_path, "rb") as f:
        worker_js = f.read()

    metadata = {
        "main_module": "worker.js",
        "compatibility_date": "2026-12-01",
        "bindings": [
            {"type": "d1", "name": "DB", "id": D1_DATABASE_ID},
            {"type": "r2_bucket", "name": "MEDIA", "bucket_name": R2_BUCKET_NAME},
            {"type": "plain_text", "name": "API_VERSION", "text": "4.1.0-cf-shield"},
            {
                "type": "plain_text",
                "name": "GOOGLE_CLIENT_ID",
                "text": "607778394685-gjc03hjpoe67oulnld26oq89a8h6d3ao.apps.googleusercontent.com",
            },
            {"type": "plain_text", "name": "DEFAULT_ADMIN_EMAILS", "text": "chawanon4555@gmail.com"},
            {"type": "plain_text", "name": "PUBLIC_BASE_URL", "text": PUBLIC_BASE_URL},
            {"type": "plain_text", "name": "SESSION_TTL_DAYS", "text": "30"},
        ],
    }

    mp_body, mp_ct = build_multipart(metadata, worker_js)
    st, res = cf_request("PUT", f"/workers/scripts/{SCRIPT_NAME}", mp_body, mp_ct, tok)
    print(f"Deploy script: HTTP {st} success={res.get('success')}")
    assert res.get("success"), res

    # Set SESSION_SECRET if provided via env or --init-secret
    sec = os.environ.get("WORKER_SESSION_SECRET", "").strip()
    if sec:
        payload = json.dumps({"name": "SESSION_SECRET", "text": sec, "type": "secret_text"}).encode("utf-8")
        st2, res2 = cf_request("PUT", f"/workers/scripts/{SCRIPT_NAME}/secrets", payload, "application/json", tok)
        print(f"Set SESSION_SECRET: HTTP {st2} success={res2.get('success')}")
        assert res2.get("success"), res2

    # Ensure workers.dev subdomain route is enabled
    sub_body = json.dumps({"enabled": True}).encode("utf-8")
    st3, res3 = cf_request("POST", f"/workers/scripts/{SCRIPT_NAME}/subdomain", sub_body, "application/json", tok)
    print(f"Enable workers.dev route: HTTP {st3} success={res3.get('success')}")
    assert res3.get("success"), res3
    print(f"LIVE URL: {PUBLIC_BASE_URL}")


if __name__ == "__main__":
    main()
