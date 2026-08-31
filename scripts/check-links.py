#!/usr/bin/env python3

"""
校验站内链接与锚点。

VitePress 的 ignoreDeadLinks 会让死链静默通过，构建不报错但读者会点到 404。
这个脚本把它们找出来：

  1. 站内链接 [xxx](/path) 的目标 .md 文件是否存在
  2. 带锚点的链接 [xxx](/path#anchor) 锚点是否真实存在
  3. 页内锚点 [xxx](#anchor)

锚点按 VitePress/GitHub 的规则从标题生成：小写、去标点、空格转连字符。
中文字符保留（VitePress 的默认 slugify 保留 Unicode 字母）。

用法：python3 scripts/check-links.py
退出码：发现问题返回 1，干净返回 0。
"""

from __future__ import annotations  # 本机是 Python 3.9，需要它才能用 X | None 注解

import pathlib
import re
import sys
import unicodedata

DOCS = pathlib.Path(__file__).resolve().parent.parent / "docs"

# [文字](链接) —— 排除图片 ![]()
LINK_RE = re.compile(r"(?<!\!)\[(?:[^\]]*)\]\(([^)]+)\)")
HEADING_RE = re.compile(r"^(#{1,6})\s+(.+?)\s*$")
# 显式锚点 {#custom-id}
EXPLICIT_ANCHOR_RE = re.compile(r"\{#([^}]+)\}\s*$")


def slugify(text: str) -> str:
    """近似 VitePress 的标题 → 锚点转换。"""
    # 去掉 markdown 行内标记
    text = re.sub(r"`([^`]*)`", r"\1", text)
    text = re.sub(r"\*\*([^*]*)\*\*", r"\1", text)
    text = re.sub(r"\*([^*]*)\*", r"\1", text)
    text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = text.strip().lower()
    # VitePress 把标点和空格【转成连字符】，而不是删掉。
    # 例：「上下文长度：新手第一大坑」→ 上下文长度-新手第一大坑
    # 中文等 Unicode 字母保留（\w 在 re.UNICODE 下包含它们）。
    text = re.sub(r"[^\w\-]+", "-", text, flags=re.UNICODE)
    # 下划线也是分隔符：keep_alive → keep-alive（\w 含 _，所以要单独处理）
    text = text.replace("_", "-")
    text = re.sub(r"-{2,}", "-", text)
    return text.strip("-")


def collect_anchors(path: pathlib.Path) -> set[str]:
    """收集一个文件里所有可跳转的锚点。"""
    anchors: set[str] = set()
    in_fence = False
    for line in path.read_text(encoding="utf-8").splitlines():
        stripped = line.lstrip()
        if stripped.startswith("```") or stripped.startswith("~~~"):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        m = HEADING_RE.match(line)
        if not m:
            continue
        title = m.group(2)
        explicit = EXPLICIT_ANCHOR_RE.search(title)
        if explicit:
            anchors.add(explicit.group(1))
            title = EXPLICIT_ANCHOR_RE.sub("", title).strip()
        anchors.add(slugify(title))
    return anchors


def resolve(link: str, source: pathlib.Path) -> pathlib.Path | None:
    """把站内链接解析成 .md 文件路径。外部链接返回 None。"""
    if link.startswith(("http://", "https://", "mailto:", "//")):
        return None
    path_part = link.split("#")[0]
    if not path_part:  # 纯页内锚点
        return source
    if path_part.startswith("/"):
        base = DOCS / path_part.lstrip("/")
    else:
        base = (source.parent / path_part).resolve()
    # /a/b  → /a/b.md 或 /a/b/index.md
    if base.suffix == ".md":
        return base
    if base.with_suffix(".md").exists():
        return base.with_suffix(".md")
    return base / "index.md"


def main() -> int:
    all_anchors: dict[pathlib.Path, set[str]] = {}
    for md in DOCS.rglob("*.md"):
        all_anchors[md] = collect_anchors(md)

    missing_files: list[str] = []
    missing_anchors: list[str] = []
    checked = 0

    for md in sorted(DOCS.rglob("*.md")):
        in_fence = False
        for lineno, line in enumerate(md.read_text(encoding="utf-8").splitlines(), 1):
            stripped = line.lstrip()
            if stripped.startswith("```") or stripped.startswith("~~~"):
                in_fence = not in_fence
                continue
            if in_fence:
                continue

            for link in LINK_RE.findall(line):
                link = link.strip().split(" ")[0]
                target = resolve(link, md)
                if target is None:
                    continue
                checked += 1
                rel_src = md.relative_to(DOCS.parent)

                if not target.exists():
                    missing_files.append(f"{rel_src}:{lineno}  →  {link}")
                    continue

                if "#" in link:
                    anchor = link.split("#", 1)[1]
                    if anchor and anchor not in all_anchors.get(target, set()):
                        rel_tgt = target.relative_to(DOCS.parent)
                        missing_anchors.append(
                            f"{rel_src}:{lineno}  →  {link}   (目标 {rel_tgt} 无此锚点)"
                        )

    if missing_files:
        print(f"✗ 目标文件不存在（{len(missing_files)} 处）：")
        for item in missing_files:
            print(f"    {item}")
        print()

    if missing_anchors:
        print(f"✗ 锚点不存在（{len(missing_anchors)} 处）：")
        for item in missing_anchors:
            print(f"    {item}")
        print()

    total = len(missing_files) + len(missing_anchors)
    if total:
        print(f"共检查 {checked} 个站内链接，{total} 处有问题。")
        return 1

    print(f"✓ {checked} 个站内链接全部有效（含锚点）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
