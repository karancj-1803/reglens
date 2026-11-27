"""Seed a realistic demo review state: some findings approved, one edited, one rejected.

Run from backend/:   python demo_seed.py            (refuses if any real decision already exists)
                     python demo_seed.py --force    (add to an existing state)

Every decision goes through the real PATCH /obligations/{id} endpoint, so each one writes a
hash-chained audit row exactly like a live officer decision. They are SIMULATED decisions and are
labelled as such in the audit reason. The database is copied to data/reglens.pre-demo.bak first.

To reset to the pre-demo state: stop the API, copy data/reglens.pre-demo.bak over data/reglens.db.
"""
import shutil
import sys

from fastapi.testclient import TestClient

import config
import main

LABEL = "Demo seed (simulated officer decision)"
N_APPROVE = 10

# Findings are located by clause text, not database id, so the script survives a re-extraction.
EDIT = {
    "clause_contains": "Head of IT Function > (b)",
    "quote_starts": "The Head of IT Function shall, inter alia, be responsible for the following: (i)",
    "summary": "Head of IT Function must ensure IT projects and initiatives are executed in line with "
               "the RE's IT Policy and IT Strategy.",
    "reason": f"{LABEL}: summary narrowed to the quoted sub-clause (i); the original lumped several sub-items together.",
}
REJECT = {
    "clause_equals": "Compliance team",
    "quote_starts": "Compliance team shall communicate applicable regulatory/legal guidelines",
    "reason": f"{LABEL}: duplicate of the 'Legal & Compliance Team' finding that cites the same clause text.",
}


def find(rows: list[dict], spec: dict) -> dict:
    hits = [r for r in rows
            if r["source_quote"].startswith(spec["quote_starts"])
            and (spec.get("clause_equals") is None or r["clause_id"] == spec["clause_equals"])
            and (spec.get("clause_contains") is None or spec["clause_contains"] in r["clause_id"])]
    if len(hits) != 1:
        raise SystemExit(f"Expected exactly 1 finding for {spec['quote_starts']!r}, found {len(hits)}. "
                         "The data has changed; update the specs in demo_seed.py.")
    return hits[0]


def patch(client: TestClient, oid: int, body: dict) -> dict:
    r = client.patch(f"/obligations/{oid}", json=body, headers={"X-Role": "officer"})
    if r.status_code != 200:
        raise SystemExit(f"PATCH #{oid} failed: {r.status_code} {r.text}")
    return r.json()


def seed(force: bool = False) -> None:
    with TestClient(main.app) as client:
        everything = client.get("/obligations").json()
        decided = [r for r in everything if r["status"] != "pending" and not r["is_synthetic"]]
        if decided and not force:
            raise SystemExit(f"{len(decided)} findings already have decisions. Use --force to add to them.")
        if any(r["is_synthetic"] for r in everything):
            raise SystemExit("Demo tripwire findings exist. Clear them first (Review > Clear demo findings).")
        pending = client.get("/obligations", params={"status": "pending", "sort": "priority"}).json()
        if not pending:
            raise SystemExit("No pending findings to seed.")

        edit_t, reject_t = find(pending, EDIT), find(pending, REJECT)
        skip = {edit_t["id"], reject_t["id"]}
        # Approve the highest-priority findings the AI is confident about, plus one fully covered
        # finding so the demo shows every coverage state.
        top = [r for r in pending if r["id"] not in skip and not r["needs_careful_review"]][:N_APPROVE]
        covered = [r for r in pending if r["id"] not in skip and r["mapping"] and r["mapping"]["coverage"] == "covered"
                   and not r["needs_careful_review"]]
        approve = top + covered[:1]

        shutil.copy2(config.DATA_DIR / "reglens.db", config.DATA_DIR / "reglens.pre-demo.bak")
        for r in approve:
            patch(client, r["id"], {"decision": "approve", "reason": LABEL})
        patch(client, edit_t["id"], {"decision": "edit", "summary": EDIT["summary"], "reason": EDIT["reason"]})
        patch(client, reject_t["id"], {"decision": "reject", "reason": REJECT["reason"]})

        dash = client.get("/dashboard").json()
        print(f"Approved {len(approve)}, edited 1 (#{edit_t['id']}), rejected 1 (#{reject_t['id']}).")
        print("Status now:", dash["by_status"])
        print("Audit chain:", client.get("/audit/verify").json())
        print(f"Backup of the pre-demo database: {config.DATA_DIR / 'reglens.pre-demo.bak'}")


if __name__ == "__main__":
    seed(force="--force" in sys.argv)
