#!/usr/bin/env python3
"""
扫描正文中未被保护的 Vue 插值。

VitePress 用 Vue 编译 Markdown，正文里的 {{ ... }} 会被当成插值表达式求值。
写 n8n 表达式（{{ $json.xxx }}）时最容易中招：轻则渲染成空的 <code></code>，
重则 SSR 阶段抛 TypeError。

保护方式：放进代码块（``` 围栏内不会被解析），或用 <code v-pre>{{ ... }}</code> 包裹。

用法：python3 scripts/check-interpolation.py
退出码：发现问题返回 1，干净返回 0。
"""

import pathlib
import sys

DOCS = pathlib.Path(__file__).resolve().parent.parent / "docs"


def scan(path: pathlib.Path) -> list[tuple[int, str]]:
    """返回 [(行号, 行内容)]，只含围栏之外、未用 v-pre 保护的插值行。"""
    hits: list[tuple[int, str]] = []
    in_fence = False
    for lineno, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        stripped = line.lstrip()
        if stripped.startswith("```") or stripped.startswith("~~~"):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        if "{{" in line and "v-pre" not in line:
            hits.append((lineno, line.strip()))
    return hits


def main() -> int:
    total = 0
    for md in sorted(DOCS.rglob("*.md")):
        for lineno, text in scan(md):
            rel = md.relative_to(DOCS.parent)
            print(f"{rel}:{lineno}: {text[:110]}")
            total += 1

    if total:
        print(f"\n✗ 发现 {total} 处未保护的插值。")
        print("  修法：包进代码块，或改成 <code v-pre>{{ ... }}</code>")
        return 1

    print("✓ 正文中没有未保护的插值")
    return 0


if __name__ == "__main__":
    sys.exit(main())
