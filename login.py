#!/usr/bin/env python3
"""Store a Navidrome login in the app's settings on the Bar.

Usage: login.py [BAR_ADDRESS]. Asks for the URL, user and password, checks them,
and saves a salted hash. The password itself is not stored anywhere.
"""
import getpass
import hashlib
import json
import secrets
import sys
import urllib.parse
import urllib.request

bar = sys.argv[1] if len(sys.argv) > 1 else "10.0.4.20"
api = "http://%s/api/apps/settings?app_id=app.local.navidrome" % bar


def call(request):
    with urllib.request.urlopen(request, timeout=15) as response:
        return json.load(response)


url = input("Navidrome URL (as the Bar reaches it): ").strip().rstrip("/")
user = input("User: ").strip()
salt = secrets.token_hex(8)
token = hashlib.md5((getpass.getpass("Password: ") + salt).encode()).hexdigest()
query = urllib.parse.urlencode({"u": user, "t": token, "s": salt, "v": "1.16.1",
                                "c": "busybar", "f": "json"})
reply = call("%s/rest/ping?%s" % (url, query))["subsonic-response"]
if reply["status"] != "ok":
    raise SystemExit("Navidrome refused: %s" % reply.get("error", {}).get("message"))
document = call(api)
document["values"].update(url=url, user=user, token=token, salt=salt)
call(urllib.request.Request(api, data=json.dumps(document).encode(), method="PUT",
                            headers={"Content-Type": "application/json"}))
print("Saved on the Bar. Restart the Now Playing app.")
