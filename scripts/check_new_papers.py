#!/usr/bin/env python3
"""
Weekly discovery script for APR Statistics (Defects4J).

Checks four sources for genuinely new or updated APR works:
  1. arXiv API (cs.SE papers mentioning Defects4J / program repair)
  2. OpenAlex API (recent Defects4J APR publications)
  3. GitHub API for watched repositories (detecting newly pushed results)
  4. Local `manual_download/` directory (detecting newly added archives)

Pure Python standard library (zero third-party dependencies).
"""
import argparse
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_JSON = os.path.join(ROOT, "data", "d4j_data.json")
TOOL_LINKS_JSON = os.path.join(ROOT, "scripts", "tool_links.json")
STATE_JSON = os.path.join(ROOT, "scripts", "tracking_state.json")
MANUAL_DIR = os.path.join(ROOT, "manual_download")

USER_AGENT = "APR-Statistics-Weekly-Monitor/1.0 (+https://github.com/hejy47/apr-statistics)"
ARXIV_ID_RE = re.compile(r"(?:arxiv\.org/(?:abs|pdf|html)/|arxiv:)(\d{4}\.\d{4,5})", re.I)
URL_RE = re.compile(r"https?://[^\s)\]>\"',;]+")


def fetch_text(url, timeout=20, extra_headers=None):
    headers = {"User-Agent": USER_AGENT}
    if extra_headers:
        headers.update(extra_headers)
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", errors="replace")


def norm_title(t):
    return re.sub(r"[^a-z0-9]+", "", str(t or "").lower())


def load_known_index():
    known_arxiv = set()
    known_titles = set()
    known_names = set()

    def harvest_urls(obj):
        if isinstance(obj, str):
            for m in ARXIV_ID_RE.findall(obj):
                known_arxiv.add(m)
        elif isinstance(obj, dict):
            for v in obj.values():
                harvest_urls(v)
        elif isinstance(obj, list):
            for v in obj:
                harvest_urls(v)

    if os.path.exists(TOOL_LINKS_JSON):
        tl = json.load(open(TOOL_LINKS_JSON, "r", encoding="utf-8"))
        harvest_urls(tl)
        for v in tl.values():
            if isinstance(v, dict) and v.get("paperTitle"):
                known_titles.add(norm_title(v["paperTitle"]))

    if os.path.exists(DATA_JSON):
        d = json.load(open(DATA_JSON, "r", encoding="utf-8"))
        harvest_urls(d.get("supplementedWorks", []))
        harvest_urls(d.get("auditedNotAdded", []))
        for w in d.get("supplementedWorks", []):
            if w.get("paperTitle"):
                known_titles.add(norm_title(w["paperTitle"]))
            if w.get("name"):
                known_names.add(w["name"].lower())
        for w in d.get("auditedNotAdded", []):
            if w.get("name"):
                known_names.add(w["name"].lower())

    state = {}
    if os.path.exists(STATE_JSON):
        state = json.load(open(STATE_JSON, "r", encoding="utf-8"))
        for aid in state.get("knownArxivIds", []):
            known_arxiv.add(re.sub(r"v\d+$", "", str(aid).strip()))
        for t in state.get("knownTitles", []):
            known_titles.add(norm_title(t))

    return known_arxiv, known_titles, known_names, state


def query_arxiv(since_dt, max_results=60):
    query = 'cat:cs.SE AND (all:"Defects4J" OR (ti:"program repair" AND abs:"Defects4J"))'
    params = urllib.parse.urlencode({
        "search_query": query,
        "start": 0,
        "max_results": max_results,
        "sortBy": "submittedDate",
        "sortOrder": "descending",
    })
    url = f"https://export.arxiv.org/api/query?{params}"
    xml_txt = fetch_text(url, timeout=25)
    root = ET.fromstring(xml_txt)
    ns = {"a": "http://www.w3.org/2005/Atom"}
    results = []
    for entry in root.findall("a:entry", ns):
        raw_id = entry.find("a:id", ns).text.strip()
        m = ARXIV_ID_RE.search(raw_id)
        aid = m.group(1) if m else raw_id.rsplit("/", 1)[-1]
        aid = re.sub(r"v\d+$", "", aid)
        pub_s = entry.find("a:published", ns).text.strip()
        upd_s = entry.find("a:updated", ns).text.strip()
        pub_dt = datetime.fromisoformat(pub_s.replace("Z", "+00:00"))
        upd_dt = datetime.fromisoformat(upd_s.replace("Z", "+00:00"))
        if max(pub_dt, upd_dt) < since_dt:
            continue
        title = " ".join((entry.find("a:title", ns).text or "").split())
        summary = " ".join((entry.find("a:summary", ns).text or "").split())
        c_el = entry.find("{http://arxiv.org/schemas/atom}comment")
        comment = " ".join((c_el.text or "").split()) if c_el is not None and c_el.text else ""
        authors = [a.find("a:name", ns).text.strip() for a in entry.findall("a:author", ns)]
        # Filter to papers that actually mention repair/fixing/patching + Defects4J
        blob = f"{title} {summary} {comment}".lower()
        if "defects4j" not in blob:
            continue
        if not any(k in blob for k in ("repair", "patch", "bug fix", "bug-fix", "fixing", "apr")):
            continue
        artifact_urls = sorted({
            u.rstrip(".,)") for u in URL_RE.findall(f"{summary} {comment}")
            if any(h in u.lower() for h in ("github.com", "zenodo.org", "4open.science", "figshare.com", "osf.io", "gitlab.com"))
        })
        results.append({
            "source": "arxiv",
            "arxivId": aid,
            "url": f"https://arxiv.org/abs/{aid}",
            "published": pub_s[:10],
            "updated": upd_s[:10],
            "title": title,
            "firstAuthor": authors[0] if authors else "",
            "comment": comment,
            "artifactUrls": artifact_urls,
            "abstractSnippet": summary[:320],
        })
    return results


def query_openalex(since_dt, per_page=40):
    since_str = since_dt.strftime("%Y-%m-%d")
    params = urllib.parse.urlencode({
        "search": "Defects4J automated program repair",
        "filter": f"from_publication_date:{since_str}",
        "sort": "publication_date:desc",
        "per-page": per_page,
        "select": "id,doi,title,publication_date,primary_location,authorships",
    })
    url = f"https://api.openalex.org/works?{params}"
    data = json.loads(fetch_text(url, timeout=25))
    results = []
    for w in data.get("results", []):
        title = (w.get("title") or "").strip()
        if not title:
            continue
        tl = title.lower()
        if not any(k in tl for k in ("repair", "patch", "fix", "debug", "apr", "defects4j")):
            continue
        doi = w.get("doi") or ""
        loc = (w.get("primary_location") or {})
        venue = ((loc.get("source") or {}).get("display_name") or "").strip()
        landing = loc.get("landing_page_url") or doi or w.get("id")
        m = ARXIV_ID_RE.search(f"{doi} {landing}")
        aid = m.group(1) if m else None
        authors = [
            ((a.get("author") or {}).get("display_name") or "").strip()
            for a in (w.get("authorships") or [])[:3]
        ]
        results.append({
            "source": "openalex",
            "arxivId": aid,
            "doi": doi,
            "url": landing,
            "published": w.get("publication_date") or "",
            "title": title,
            "venue": venue,
            "firstAuthor": authors[0] if authors else "",
        })
    return results


def check_watched_repos(state):
    """Detect new commits on watched GitHub repos via git ls-remote (no API rate limits)."""
    updates = []
    errors = []
    for entry in state.get("watchedRepos", []):
        repo = entry["repo"]
        url = f"https://github.com/{repo}.git"
        try:
            out = subprocess.check_output(
                ["git", "ls-remote", url, "HEAD"],
                stderr=subprocess.STDOUT,
                timeout=20,
                env={**os.environ, "GIT_TERMINAL_PROMPT": "0"},
            ).decode("utf-8", errors="replace").strip()
            head_sha = out.split()[0] if out else ""
            prev = entry.get("lastHeadSha") or ""
            if head_sha and head_sha != prev:
                updates.append({
                    "name": entry.get("name", repo),
                    "repo": repo,
                    "url": f"https://github.com/{repo}",
                    "prevHeadSha": prev[:10],
                    "newHeadSha": head_sha,
                    "note": entry.get("note", ""),
                })
        except Exception as e:
            errors.append({"repo": repo, "error": str(e)})
    return updates, errors


def check_manual_download(state):
    if not os.path.isdir(MANUAL_DIR):
        return []
    processed = set(state.get("processedManualFiles", []))
    new_items = []
    for name in sorted(os.listdir(MANUAL_DIR)):
        if name.startswith("."):
            continue
        if name not in processed:
            full = os.path.join(MANUAL_DIR, name)
            sz = os.path.getsize(full) if os.path.isfile(full) else None
            new_items.append({
                "name": name,
                "isDir": os.path.isdir(full),
                "sizeBytes": sz,
            })
    return new_items


def main():
    ap = argparse.ArgumentParser(description="Discover newly released Defects4J APR papers, repo updates, and manual downloads.")
    ap.add_argument("--days", type=int, default=21, help="Lookback window in days (default: 21 for safe weekly overlap)")
    ap.add_argument("--since", type=str, default=None, help="Explicit ISO date YYYY-MM-DD (overrides --days)")
    ap.add_argument("--json", action="store_true", help="Output machine-readable JSON only")
    ap.add_argument("--out", type=str, default=None, help="Optionally write JSON report to file")
    ap.add_argument("--update-state", action="store_true", help="Update lastCheckedAt and watchedRepos timestamps in tracking_state.json")
    args = ap.parse_args()

    now_utc = datetime.now(timezone.utc)
    if args.since:
        since_dt = datetime.fromisoformat(args.since).replace(tzinfo=timezone.utc)
    else:
        since_dt = now_utc - timedelta(days=args.days)

    known_arxiv, known_titles, _known_names, state = load_known_index()

    errors = []
    arxiv_raw, openalex_raw = [], []
    try:
        arxiv_raw = query_arxiv(since_dt)
    except Exception as e:
        errors.append({"source": "arxiv", "error": str(e)})

    try:
        openalex_raw = query_openalex(since_dt)
    except Exception as e:
        errors.append({"source": "openalex", "error": str(e)})

    new_arxiv = []
    seen_new_arxiv = set()
    seen_new_titles = set()
    for item in arxiv_raw:
        nt = norm_title(item["title"])
        if item["arxivId"] in known_arxiv or nt in known_titles or item["arxivId"] in seen_new_arxiv:
            continue
        seen_new_arxiv.add(item["arxivId"])
        seen_new_titles.add(nt)
        new_arxiv.append(item)

    new_openalex = []
    for item in openalex_raw:
        nt = norm_title(item["title"])
        if (item["arxivId"] and (item["arxivId"] in known_arxiv or item["arxivId"] in seen_new_arxiv)):
            continue
        if nt in known_titles or nt in seen_new_titles:
            continue
        seen_new_titles.add(nt)
        new_openalex.append(item)

    repo_updates, repo_errors = check_watched_repos(state)
    errors.extend(repo_errors)
    new_manual = check_manual_download(state)

    report = {
        "checkedAt": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "since": since_dt.strftime("%Y-%m-%d"),
        "summary": {
            "newArxivCandidates": len(new_arxiv),
            "newOpenAlexCandidates": len(new_openalex),
            "updatedWatchedRepos": len(repo_updates),
            "newManualDownloads": len(new_manual),
            "errors": len(errors),
        },
        "newArxiv": new_arxiv,
        "newOpenAlex": new_openalex,
        "updatedWatchedRepos": repo_updates,
        "newManualDownloads": new_manual,
        "errors": errors,
    }

    if args.update_state and os.path.exists(STATE_JSON):
        state["lastCheckedAt"] = report["checkedAt"]
        upd_map = {u["repo"]: u["newHeadSha"] for u in repo_updates}
        for entry in state.get("watchedRepos", []):
            if entry["repo"] in upd_map:
                entry["lastHeadSha"] = upd_map[entry["repo"]]
        with open(STATE_JSON, "w", encoding="utf-8") as f:
            json.dump(state, f, ensure_ascii=False, indent=2)

    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            json.dump(report, f, ensure_ascii=False, indent=2)

    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return

    s = report["summary"]
    print(f"=== APR Statistics Weekly Discovery ({report['checkedAt']}, since {report['since']}) ===")
    print(f"  New arXiv candidates   : {s['newArxivCandidates']}")
    print(f"  New OpenAlex candidates: {s['newOpenAlexCandidates']}")
    print(f"  Updated watched repos  : {s['updatedWatchedRepos']}")
    print(f"  New manual_download    : {s['newManualDownloads']}")
    print(f"  Fetch errors           : {s['errors']}")

    if new_manual:
        print("\n[New local manual_download/ items]")
        for m in new_manual:
            desc = "dir" if m["isDir"] else f"{m['sizeBytes']} bytes"
            print(f"  - {m['name']} ({desc})")

    if repo_updates:
        print("\n[Updated watched GitHub repos]")
        for r in repo_updates:
            print(f"  - {r['name']} ({r['url']}): {r['prevHeadSha'] or 'none'} -> {r['newHeadSha'][:10]} | {r['note']}")

    if new_arxiv:
        print("\n[New arXiv candidates]")
        for p in new_arxiv:
            arts = f" | artifacts: {', '.join(p['artifactUrls'])}" if p["artifactUrls"] else ""
            print(f"  - [{p['published']}] {p['arxivId']} {p['title']} ({p['firstAuthor']}){arts}")

    if new_openalex:
        print("\n[New OpenAlex candidates]")
        for p in new_openalex[:15]:
            print(f"  - [{p['published']}] {p['title']} | {p['venue'] or 'Unknown'} | {p['url']}")

    if errors:
        print("\n[Errors]")
        for e in errors:
            print("  -", e)


if __name__ == "__main__":
    main()
