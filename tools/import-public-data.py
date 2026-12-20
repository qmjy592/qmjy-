#!/usr/bin/env python3
"""Explicitly import selected public profile/forum data into the remote D1 database."""
import argparse
import json
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PROFILE_FIELDS = {
    "nickname", "cn_name", "jp_name", "gender", "birth", "mbti",
    "location", "motto", "exp", "bilibili", "twitter", "google",
    "other", "gender_custom",
}

def sql_text(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"

def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", action="store_true", help="Import allowlisted fields from profile.json")
    parser.add_argument("--forum", action="store_true", help="Import public posts from forum.json")
    args = parser.parse_args()
    if not args.profile and not args.forum:
        parser.error("choose --profile and/or --forum; nothing is imported by default")

    statements = []
    if args.profile:
        source = json.loads((ROOT / "profile.json").read_text(encoding="utf-8"))
        if not isinstance(source, dict):
            raise SystemExit("profile.json must contain an object")
        public_profile = {key: value for key, value in source.items() if key in PROFILE_FIELDS}
        print("将导入个人资料字段名：", "、".join(sorted(public_profile)))
        print("注意：profile/get 是公开接口，导入后的字段访客均可读取；hrt 字段和 hrt.json 不会导入。")
        if input("确认这些字段都允许公开？输入 PUBLIC 继续：").strip() != "PUBLIC":
            raise SystemExit("已取消。")
        encoded = json.dumps(public_profile, ensure_ascii=False, separators=(",", ":"))
        statements.append(
            "INSERT INTO profile(id,data) VALUES(1," + sql_text(encoded) +
            ") ON CONFLICT(id) DO UPDATE SET data=excluded.data, updated_at=CURRENT_TIMESTAMP;"
        )

    if args.forum:
        posts = json.loads((ROOT / "forum.json").read_text(encoding="utf-8"))
        if not isinstance(posts, list):
            raise SystemExit("forum.json must contain an array")
        print(f"将导入 {len(posts)} 条公开论坛内容。")
        if input("确认这些帖子都允许公开？输入 PUBLIC 继续：").strip() != "PUBLIC":
            raise SystemExit("已取消。")
        now = datetime.now(timezone.utc)
        for index, post in enumerate(posts):
            if not isinstance(post, dict):
                continue
            content = str(post.get("content", "")).strip()
            if not content or len(content) > 2000:
                continue
            created_at = (now - timedelta(seconds=index)).isoformat(timespec="seconds")
            statements.append(
                "INSERT INTO forum_posts(content,created_at) VALUES(" +
                sql_text(content) + "," + sql_text(created_at) + ");"
            )

    build_dir = ROOT / "build" / "cloudflare-data-import"
    build_dir.mkdir(parents=True, exist_ok=True)
    sql_file = build_dir / "public-data-import.sql"
    sql_file.write_text("\n".join(statements) + "\n", encoding="utf-8")
    print("正在写入远程 D1；SQL 文件保存在 build/cloudflare-data-import/public-data-import.sql")
    subprocess.run(
        ["wrangler", "d1", "execute", "qmjy-portal", "--remote", "--file", str(sql_file)],
        cwd=ROOT,
        check=True,
    )
    print("导入完成。未导入 avatar/music（请运行 tools/import-media-to-r2.sh），也未导入 hrt.json。")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
