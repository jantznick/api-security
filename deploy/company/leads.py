#!/usr/bin/env python3
"""Tell the company chat about new "Contact sales" messages.

Runs on the company's own machine and asks the live app for new leads; the app never calls in.
  leads.py            post new leads, once each
  leads.py --dry-run  print what would be posted, change nothing
Settings, from ~/.config/apiglimpse-prod.env: COMPANY_API_TOKEN, and COMPANY_API_URL when the
app is not at https://api.apiglimpse.com. A name containing "test" is still posted.
"""
import json, os, re, subprocess, sys, urllib.request

ENV = os.path.expanduser(os.environ.get("AG_PROD_ENV", "~/.config/apiglimpse-prod.env"))
STATE = os.environ.get("AG_LEADS_STATE", "/mnt/media/b/glimpse/data/leads-seen.json")
CHAT = os.path.expanduser("~/.local/bin/house-chat")


def settings():
    out = {}
    with open(ENV) as f:
        for line in f:
            k, eq, v = line.strip().removeprefix("export ").partition("=")
            if eq and not k.startswith("#"):
                out[k.strip()] = v.strip().strip("'\"")
    return out


def clean(text, limit):
    """A stranger wrote this: one line, no control characters, no live links, a fixed length."""
    text = re.sub(r"\s+", " ", re.sub(r"[^\S ]|[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069]", " ", str(text or "")))
    text = re.sub(r"(?i)\b(https?)://", r"\1 //", text).strip()
    return text if len(text) <= limit else text[: limit - 3] + "..."


def message(lead):
    who = clean(lead["name"], 80)
    if lead.get("company"):
        who += ", " + clean(lead["company"], 80)
    # The one live link, made by the app, stands before anything a stranger typed.
    url = str(lead.get("url") or "")
    page = f" {url}" if re.fullmatch(r"https://[\w.-]+/admin/leads/[\w-]+", url) else ""
    return (f"New sales message on API Glimpse:{page}\nFrom {who} ({clean(lead['email'], 120)}). "
            f"They wrote: \"{clean(lead.get('message'), 400)}\"")


def main():
    dry = "--dry-run" in sys.argv[1:]
    env = settings()
    token = env.get("COMPANY_API_TOKEN")
    if not token:
        sys.exit("COMPANY_API_TOKEN is not set")
    try:
        with open(STATE) as f:
            state = json.load(f)
    except FileNotFoundError:
        state = {"since": "1970-01-01T00:00:00.000Z", "ids": []}
    base = env.get("COMPANY_API_URL", "https://api.apiglimpse.com").rstrip("/")
    req = urllib.request.Request(f"{base}/api/company/leads?since={state['since']}",
                                 headers={"Authorization": f"Bearer {token}", "User-Agent": "leads"})
    with urllib.request.urlopen(req, timeout=30) as r:
        leads = json.load(r)["leads"]
    for lead in leads:
        if lead["id"] in state["ids"]:
            continue
        if dry:
            print(message(lead))
            continue
        subprocess.run([CHAT, "post", "--to", "glimpse", "-"], input=message(lead), text=True, check=True)
        # Saved after each one, so a crash repeats at most the lead it was on.
        if lead["createdAt"] != state["since"]:
            state = {"since": lead["createdAt"], "ids": []}
        state["ids"].append(lead["id"])
        with open(STATE + ".new", "w") as f:
            json.dump(state, f)
        os.replace(STATE + ".new", STATE)


if __name__ == "__main__":
    main()
