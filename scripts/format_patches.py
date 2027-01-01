#!/usr/bin/env python3
"""
Normalize data/d4j-human-patch/:
1. Remove the 29 empty (0-byte) placeholder files for deprecated Defects4J v2.0 bugs,
   aligning the folder 1-to-1 with the 835 active bugs in Defects4J v2.0 (391 v1.2 + 444 v2.0).
2. Convert verbose `diff -Naur ... d4j-vX/Proj/buggy_version/...` headers + timestamps
   into clean, standard `git diff` format (`diff --git a/... b/...`, `--- a/...`, `+++ b/...`,
   handling new/deleted files with `/dev/null`).
3. Rename files to canonical Defects4J Bug IDs (e.g., Chart_1.diff, JacksonCore_1.diff) with 0644 mode.
4. Strictly verify zero code-line or hunk loss across all 835 patches.
"""
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PDIR = os.path.join(ROOT, "data", "d4j-human-patch")
DATA_JSON = os.path.join(ROOT, "data", "d4j_data.json")

DIFF_RE = re.compile(
    r"^diff -Naur -x \.git -x \.svn -x \.defects4j\.config "
    r"d4j-v[0-9.]+/[^/]+/buggy_version/[^/]+/(.+?) "
    r"d4j-v[0-9.]+/[^/]+/fixed_version/[^/]+/(.+)$"
)
MINUS_RE = re.compile(r"^--- d4j-v[0-9.]+/[^/]+/buggy_version/[^/]+/(.+?)(?:\t(.*))?$")
PLUS_RE = re.compile(r"^\+\+\+ d4j-v[0-9.]+/[^/]+/fixed_version/[^/]+/(.+?)(?:\t(.*))?$")
EPOCH_RE = re.compile(r"^(1969-12-31|1970-01-01)")


def count_diff_stats(text):
    """Count file headers, hunks, added lines, and deleted lines for integrity assertion."""
    files = hunks = adds = dels = 0
    in_hunk = False
    for line in text.splitlines():
        if line.startswith("diff "):
            files += 1
            in_hunk = False
        elif line.startswith("@@ "):
            hunks += 1
            in_hunk = True
        elif in_hunk:
            if line.startswith("+"):
                adds += 1
            elif line.startswith("-"):
                dels += 1
    return files, hunks, adds, dels


def format_patch_text(raw_text, fname):
    lines = raw_text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    # Preserve single trailing newline cleanly
    while lines and lines[-1] == "":
        lines.pop()

    out = []
    i = 0
    n = len(lines)
    while i < n:
        line = lines[i]
        m = DIFF_RE.match(line)
        if m:
            path_a, path_b = m.group(1), m.group(2)
            assert i + 2 < n, f"Truncated diff header in {fname} at line {i+1}"
            m_min = MINUS_RE.match(lines[i + 1])
            m_pls = PLUS_RE.match(lines[i + 2])
            assert m_min and m_pls, f"Unexpected ---/+++ in {fname} at line {i+1}: {lines[i+1:i+3]}"

            min_path, min_ts = m_min.group(1), (m_min.group(2) or "").strip()
            pls_path, pls_ts = m_pls.group(1), (m_pls.group(2) or "").strip()
            next_hunk = lines[i + 3] if i + 3 < n else ""

            is_new = bool(EPOCH_RE.match(min_ts)) and next_hunk.startswith("@@ -0,0 ")
            is_del = bool(EPOCH_RE.match(pls_ts)) and "+0,0 @@" in next_hunk

            out.append(f"diff --git a/{path_a} b/{path_b}")
            if is_new:
                out.append("new file mode 100644")
                out.append("--- /dev/null")
                out.append(f"+++ b/{pls_path}")
            elif is_del:
                out.append("deleted file mode 100644")
                out.append(f"--- a/{min_path}")
                out.append("+++ /dev/null")
            else:
                out.append(f"--- a/{min_path}")
                out.append(f"+++ b/{pls_path}")
            i += 3
            continue

        # Already formatted git diff? Keep idempotent!
        out.append(line)
        i += 1

    return "\n".join(out) + "\n"


def main():
    d = json.load(open(DATA_JSON, "r", encoding="utf-8"))
    active_bugs = (
        [b["id"] for b in d["sheets"]["d4jv1-pfl"]["bugs"] if not b["dep"]]
        + [b["id"] for b in d["sheets"]["d4jv2-pfl"]["bugs"]]
    )
    assert len(active_bugs) == 835
    lower_to_canon = {b.lower(): b for b in active_bugs}

    removed_empty = []
    formatted_count = 0
    renamed_count = 0
    new_file_patches = []
    tot_before = [0, 0, 0, 0]
    tot_after = [0, 0, 0, 0]

    entries = sorted(os.listdir(PDIR))
    for fn in entries:
        fp = os.path.join(PDIR, fn)
        if not os.path.isfile(fp):
            continue
        raw_bytes = open(fp, "rb").read()
        raw_text = raw_bytes.decode("utf-8", errors="replace")

        if not raw_text.strip():
            # Must be a 0-byte deprecated bug file
            assert len(raw_bytes) == 0, f"Whitespace-only non-zero file unexpected: {fn}"
            os.remove(fp)
            removed_empty.append(fn)
            continue

        stem = os.path.splitext(fn)[0].lower()
        assert stem in lower_to_canon, f"Unexpected active patch not in Defects4J v2.0 835 bugs: {fn}"
        canon_id = lower_to_canon[stem]
        target_fn = f"{canon_id}.diff"
        target_fp = os.path.join(PDIR, target_fn)

        b_stats = count_diff_stats(raw_text)
        formatted = format_patch_text(raw_text, fn)
        a_stats = count_diff_stats(formatted)
        assert b_stats == a_stats, f"Stat mismatch on {fn}: before={b_stats} after={a_stats}"
        assert "diff -Naur" not in formatted and "buggy_version/" not in formatted, f"Leftover old header in {fn}"
        if "new file mode 100644" in formatted:
            new_file_patches.append(canon_id)

        for k in range(4):
            tot_before[k] += b_stats[k]
            tot_after[k] += a_stats[k]

        # Write formatted file & clean rename + permissions
        if fn != target_fn:
            os.remove(fp)
            renamed_count += 1
        with open(target_fp, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(formatted)
        os.chmod(target_fp, 0o644)
        formatted_count += 1

    final_files = sorted(os.listdir(PDIR))
    final_ids = {os.path.splitext(f)[0] for f in final_files}
    assert len(final_files) == 835, f"Expected 835 files, got {len(final_files)}"
    assert final_ids == set(active_bugs), "Final file set does not match 835 active Defects4J v2.0 bugs!"
    assert tot_before == tot_after

    print(f"Removed {len(removed_empty)} empty deprecated files: {removed_empty}")
    print(f"Formatted {formatted_count} patches (renamed {renamed_count} to canonical Bug IDs)")
    print(f"New-file mode patches ({len(new_file_patches)}): {new_file_patches}")
    print(f"Integrity OK (before == after): files={tot_after[0]}, hunks={tot_after[1]}, +lines={tot_after[2]}, -lines={tot_after[3]}")


if __name__ == "__main__":
    main()
