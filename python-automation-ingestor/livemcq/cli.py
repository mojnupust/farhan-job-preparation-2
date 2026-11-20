"""Command-line entry point for the LiveMCQ ingestor.

Examples
--------
Check your cookies are valid::

    python main.py auth-check

List (without saving) how many archived exams exist for a subject id::

    python main.py list --route archive-subject --subject-id 56

Pull everything for one subject and write it into Postgres::

    python main.py sync --route archive-subject --subject-id 56 --exam-category "52th BCS" --sub-category "Bangla" --db

Run the configured daily sync across every category in data/categories.json::

    python main.py sync-all --db
"""

from __future__ import annotations

import argparse
import json
import logging
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from . import pg_writer
from .client import LiveMcqClient, LiveMcqApiError
from .config import settings
from .cookies import CookiesNotFoundError, build_session, has_auth_cookies
from .normalize import normalize_question_set
from .state_db import StateDB, content_hash

logger = logging.getLogger("livemcq")
_DEBUG_LOGS = (
    Path(r"D:\products\farhan-mcq\debug-2d526f.log"),
    Path(r"D:\products\farhan-mcq\debug-0dd472.log"),
    Path(r"D:\products\farhan-mcq\debug-6c6071.log"),
    Path(r"D:\products\farhan-mcq\debug-1d490f.log"),
)
_DEBUG_INGEST = "http://127.0.0.1:7450/ingest/1e514c50-1657-407f-95c0-3fe37b3bda41"


def _dlog(hypothesis_id: str, location: str, message: str, data: dict) -> None:
    # #region agent log
    try:
        payload = {
            "sessionId": "6c6071",
            "runId": "resume-full-sync",
            "hypothesisId": hypothesis_id,
            "location": location,
            "message": message,
            "data": data,
            "timestamp": int(time.time() * 1000),
        }
        line = json.dumps(payload, ensure_ascii=False) + "\n"
        for path in _DEBUG_LOGS:
            try:
                with path.open("a", encoding="utf-8") as fh:
                    fh.write(line)
            except Exception:
                pass
        req = urllib.request.Request(
            _DEBUG_INGEST,
            data=line.encode("utf-8"),
            headers={"Content-Type": "application/json", "X-Debug-Session-Id": "6c6071"},
            method="POST",
        )
        try:
            urllib.request.urlopen(req, timeout=2).read()
        except (urllib.error.URLError, TimeoutError, OSError):
            pass
    except Exception:
        pass
    # #endregion


def _setup_logging(verbose: bool) -> None:
    logging.basicConfig(
        level=logging.DEBUG if verbose else logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )


def cmd_auth_check(args: argparse.Namespace) -> int:
    try:
        ok = has_auth_cookies()
    except CookiesNotFoundError as exc:
        print(f"✗ {exc}")
        return 1
    if ok:
        print(f"✓ Cookies loaded from {settings.cookies_path}")
        try:
            session = build_session()
            client = LiveMcqClient(session)
            resp = client.get("/api/proxy/profile-update")
            data = client.unwrap_proxy(resp)
            user = (data or {}).get("extra", {}).get("user", {})
            name = user.get("display_name", "?")
            print(f"✓ Authenticated as: {name}")
        except Exception as exc:  # noqa: BLE001
            print(f"⚠ Cookies present but profile check failed: {exc}")
            return 1
        return 0
    print("✗ No session cookie (sessionid / vm_jwt_srv) found in cookies file.")
    return 1


def cmd_list(args: argparse.Namespace) -> int:
    session = build_session()
    client = LiveMcqClient(session)
    count = 0
    for stub in client.iter_exam_stubs(args.subject_id, args.route, max_pages=args.max_pages):
        count += 1
        status = "checked" if stub.is_checked else "pending"
        print(f"  [{stub.exam_id}] {stub.date:>12}  {stub.title}  ({status})")
        if args.limit and count >= args.limit:
            break
    print(f"\n{count} exam(s) found for route={args.route} subject_id={args.subject_id}")
    return 0


def cmd_fetch_one(args: argparse.Namespace) -> int:
    session = build_session()
    client = LiveMcqClient(session)
    payload = client.fetch_question_set(args.exam_id, route=args.route)
    qset = normalize_question_set(payload, is_live=args.route == "main-subject")
    settings.ensure_dirs()
    out_path = settings.output_dir / f"exam-{args.exam_id}.json"
    out_path.write_text(
        json.dumps(
            {
                "title": qset.title,
                "date": qset.date.isoformat() if qset.date else None,
                "total_marks": qset.total_marks,
                "duration_minutes": qset.duration_minutes,
                "questions": [q.__dict__ for q in qset.questions],
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"✓ {len(qset.questions)} question(s) -> {out_path}")
    return 0


def _run_sync_for_subject(
    client: LiveMcqClient,
    state: StateDB,
    route: str,
    subject_id: str,
    exam_category: str,
    sub_category: str,
    max_pages: int,
    push_to_db: bool,
    force: bool,
    limit: int | None,
) -> dict:
    conn = pg_writer.connect(settings.database_url) if push_to_db else None
    used_slugs = state.load_used_slugs()
    stats = {"seen": 0, "fetched": 0, "pushed": 0, "errors": 0, "skipped": 0}
    try:
        with state.log_run(route, subject_id) as log:
            _dlog(
                "E",
                "cli.py:subject_begin",
                "starting subject",
                {"subject_id": str(subject_id), "route": route, "exam_category": exam_category, "sub_category": sub_category},
            )
            for stub in client.iter_exam_stubs(subject_id, route, max_pages=max_pages):
                stats["seen"] += 1
                log["exams_seen"] = stats["seen"]
                if stats["seen"] == 1 or stats["seen"] % 25 == 0:
                    _dlog(
                        "C",
                        "cli.py:heartbeat",
                        "subject progress",
                        {
                            "subject_id": str(subject_id),
                            "seen": stats["seen"],
                            "skipped": stats["skipped"],
                            "fetched": stats["fetched"],
                            "pushed": stats["pushed"],
                            "errors": stats["errors"],
                            "exam_id": stub.exam_id,
                        },
                    )
                if limit and stats["seen"] > limit:
                    break
                if not state.needs_fetch(stub.exam_id, stub.is_checked, force=force):
                    prev_skip = state.get_exam(stub.exam_id)
                    dest_gone = False
                    if push_to_db and conn is not None and prev_skip and prev_skip["question_set_id"]:
                        dest_gone = not pg_writer.question_set_exists(conn, prev_skip["question_set_id"])
                    if not dest_gone:
                        stats["skipped"] += 1
                        continue
                try:
                    payload = client.fetch_question_set(stub.exam_id, route=route)
                except LiveMcqApiError as exc:
                    logger.warning("Skipping exam %s: %s", stub.exam_id, exc)
                    stats["errors"] += 1
                    continue
                qset = normalize_question_set(
                    payload, exam_stub_raw=stub.raw, used_slugs=used_slugs, is_live=route == "main-subject"
                )
                phash = content_hash(payload)
                prev = state.get_exam(stub.exam_id)
                hash_unchanged = bool(prev and prev["pushed_at"] and prev["content_hash"] == phash)
                dest_missing = False
                if push_to_db and conn is not None and prev and prev["question_set_id"]:
                    dest_missing = not pg_writer.question_set_exists(conn, prev["question_set_id"])
                skip_push = (not force) and hash_unchanged and (not dest_missing)
                state.mark_fetched(
                    stub.exam_id, route, subject_id, qset.title,
                    stub.date, stub.is_checked, phash, len(qset.questions),
                )
                stats["fetched"] += 1
                log["exams_fetched"] = stats["fetched"]
                logger.info("Fetched exam %s (%s) — %d question(s)", stub.exam_id, stub.date, len(qset.questions))

                if push_to_db and conn is not None:
                    if skip_push:
                        continue
                    try:
                        result = pg_writer.push_question_set(conn, exam_category, sub_category, qset)
                    except Exception as exc:  # noqa: BLE001 - keep walking remaining pages
                        # #region agent log
                        try:
                            with open(r"D:\products\farhan-mcq\debug-03221c.log", "a", encoding="utf-8") as _df:
                                _df.write(json.dumps({"sessionId":"03221c","runId":"full-sync","hypothesisId":"A","location":"cli.py:push","message":"postgres push failed","data":{"subject_id":str(subject_id),"exam_id":stub.exam_id,"error":str(exc)[:300],"seen":stats["seen"]},"timestamp":int(time.time()*1000)})+"\n")
                        except Exception:
                            pass
                        # #endregion
                        _dlog(
                            "A",
                            "cli.py:push",
                            "postgres push failed",
                            {
                                "subject_id": str(subject_id),
                                "exam_id": stub.exam_id,
                                "error": str(exc)[:300],
                                "seen": stats["seen"],
                            },
                        )
                        logger.exception("Push failed for exam %s subject %s", stub.exam_id, subject_id)
                        stats["errors"] += 1
                        if conn is not None:
                            try:
                                conn.rollback()
                            except Exception:
                                pass
                            try:
                                conn.close()
                            except Exception:
                                pass
                            try:
                                conn = pg_writer.connect(settings.database_url)
                            except Exception as reconn_exc:  # noqa: BLE001
                                _dlog(
                                    "A",
                                    "cli.py:reconnect",
                                    "postgres reconnect failed",
                                    {"subject_id": str(subject_id), "error": str(reconn_exc)[:300]},
                                )
                                conn = None
                        continue
                    state.mark_pushed(stub.exam_id, result["question_set_id"])
                    stats["pushed"] += 1
                    log["exams_pushed"] = stats["pushed"]
                    if stats["pushed"] <= 3 or stats["pushed"] % 25 == 0:
                        _dlog(
                            "C",
                            "cli.py:after_push",
                            "pushed question set",
                            {
                                "subject_id": str(subject_id),
                                "exam_id": stub.exam_id,
                                "question_set_id": result["question_set_id"],
                                "questions": len(qset.questions),
                                "pushed": stats["pushed"],
                            },
                        )
            state.save_used_slugs(used_slugs)
            state.mark_subject_progress(
                subject_id, route, exam_category, sub_category,
                stats["seen"], stats["fetched"], stats["pushed"],
            )
            _dlog(
                "B",
                "cli.py:subject_done",
                "subject finished",
                {
                    "subject_id": str(subject_id),
                    "seen": stats["seen"],
                    "skipped": stats["skipped"],
                    "fetched": stats["fetched"],
                    "pushed": stats["pushed"],
                    "errors": stats["errors"],
                },
            )
    finally:
        if conn is not None:
            conn.close()
    return stats


def cmd_sync(args: argparse.Namespace) -> int:
    session = build_session()
    client = LiveMcqClient(session)
    with StateDB() as state:
        stats = _run_sync_for_subject(
            client,
            state,
            route=args.route,
            subject_id=str(args.subject_id),
            exam_category=args.exam_category,
            sub_category=args.sub_category,
            max_pages=args.max_pages,
            push_to_db=args.db,
            force=args.force,
            limit=args.limit,
        )
    print(f"seen={stats['seen']} fetched={stats['fetched']} pushed={stats['pushed']} errors={stats['errors']}")
    return 0 if stats["errors"] == 0 else 2


def cmd_sync_all(args: argparse.Namespace) -> int:
    cat_path = Path(args.config)
    if not cat_path.exists():
        print(f"✗ Categories file not found: {cat_path}. See data/categories.sample.json.")
        return 1
    config = json.loads(cat_path.read_text(encoding="utf-8"))
    session = build_session()
    client = LiveMcqClient(session)
    total = {"seen": 0, "fetched": 0, "pushed": 0, "errors": 0, "skipped": 0}
    entries = config.get("categories", [])
    _dlog("E", "cli.py:sync_all_begin", "starting full catalog sync", {"categories": len(entries), "db": bool(args.db)})
    with StateDB() as state:
        for entry in entries:
            print(f"\n=== {entry['exam_category']} / {entry['sub_category']} "
                  f"({entry['route']}:{entry['subject_id']}) ===")
            # #region agent log
            try:
                with open(r"D:\products\farhan-mcq\debug-03221c.log", "a", encoding="utf-8") as _df:
                    _df.write(json.dumps({"sessionId":"03221c","runId":"full-sync","hypothesisId":"B","location":"cli.py:sync_all_start","message":"starting subject","data":{"subject_id":str(entry.get("subject_id")),"max_pages":int(args.max_pages)},"timestamp":int(time.time()*1000)})+"\n")
            except Exception:
                pass
            # #endregion
            try:
                stats = _run_sync_for_subject(
                    client,
                    state,
                    route=entry["route"],
                    subject_id=str(entry["subject_id"]),
                    exam_category=entry["exam_category"],
                    sub_category=entry["sub_category"],
                    max_pages=args.max_pages,
                    push_to_db=args.db,
                    force=False,
                    limit=args.limit,
                )
            except Exception as exc:  # noqa: BLE001 - keep syncing the rest
                # #region agent log
                try:
                    with open(r"D:\products\farhan-mcq\debug-03221c.log", "a", encoding="utf-8") as _df:
                        _df.write(json.dumps({"sessionId":"03221c","runId":"full-sync","hypothesisId":"A","location":"cli.py:sync_all","message":"subject aborted","data":{"subject_id":str(entry.get("subject_id")),"error":str(exc)[:300]},"timestamp":int(time.time()*1000)})+"\n")
                except Exception:
                    pass
                # #endregion
                logger.exception("Subject %s failed", entry.get("subject_id"))
                print(f"  ✗ error: {exc}")
                total["errors"] += 1
                try:
                    state.mark_subject_progress(
                        str(entry.get("subject_id")),
                        entry.get("route", "archive-subject"),
                        entry.get("exam_category", ""),
                        entry.get("sub_category", ""),
                        0, 0, 0, str(exc)[:300],
                    )
                except Exception:
                    pass
                continue
            for k in total:
                total[k] = total.get(k, 0) + stats.get(k, 0)
            print(
                f"  seen={stats['seen']} skipped={stats.get('skipped', 0)} "
                f"fetched={stats['fetched']} pushed={stats['pushed']} errors={stats['errors']}"
            )
    print(f"\nTOTAL seen={total['seen']} fetched={total['fetched']} pushed={total['pushed']} errors={total['errors']}")
    return 0 if total["errors"] == 0 else 2


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="LiveMCQ personal-account scraper/sync tool")
    parser.add_argument("-v", "--verbose", action="store_true")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("auth-check", help="Verify cookies.txt is valid and authenticated").set_defaults(func=cmd_auth_check)

    p_list = sub.add_parser("list", help="List exams for one subject id (no fetching/writing)")
    p_list.add_argument("--route", choices=["archive-subject", "main-subject"], default="archive-subject")
    p_list.add_argument("--subject-id", required=True)
    p_list.add_argument("--max-pages", type=int, default=50)
    p_list.add_argument("--limit", type=int, default=0)
    p_list.set_defaults(func=cmd_list)

    p_fetch = sub.add_parser("fetch-one", help="Fetch one exam's full questions and save to output/")
    p_fetch.add_argument("--exam-id", type=int, required=True)
    p_fetch.add_argument("--route", choices=["archive-subject", "main-subject"], default="archive-subject")
    p_fetch.set_defaults(func=cmd_fetch_one)

    p_sync = sub.add_parser("sync", help="Crawl one subject and (optionally) push it into Postgres")
    p_sync.add_argument("--route", choices=["archive-subject", "main-subject"], default="archive-subject")
    p_sync.add_argument("--subject-id", required=True)
    p_sync.add_argument("--exam-category", required=True, help="ExamCategory.name, e.g. '52th BCS Preparation'")
    p_sync.add_argument("--sub-category", required=True, help="SubExamCategory.name, e.g. 'Bangla Literature'")
    p_sync.add_argument("--max-pages", type=int, default=500)
    p_sync.add_argument("--limit", type=int, default=0, help="Stop after N exams (0 = no limit)")
    p_sync.add_argument("--force", action="store_true", help="Re-fetch even if already pushed")
    p_sync.add_argument("--db", action="store_true", help="Actually write to Postgres (default: dry run)")
    p_sync.set_defaults(func=cmd_sync)

    p_sync_all = sub.add_parser("sync-all", help="Run `sync` for every category in data/categories.json")
    p_sync_all.add_argument("--config", default=str(settings.categories_path))
    p_sync_all.add_argument("--max-pages", type=int, default=500)
    p_sync_all.add_argument("--limit", type=int, default=0)
    p_sync_all.add_argument("--db", action="store_true")
    p_sync_all.set_defaults(func=cmd_sync_all)

    return parser


def main(argv: list[str] | None = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    parser = build_parser()
    args = parser.parse_args(argv)
    _setup_logging(args.verbose)
    settings.ensure_dirs()
    try:
        return args.func(args)
    except CookiesNotFoundError as exc:
        print(f"✗ {exc}")
        return 1


if __name__ == "__main__":
    sys.exit(main())

