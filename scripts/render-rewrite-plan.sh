#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
SITE_DIR="${1:-_site}"
mkdir -p "$SITE_DIR"

render_markdown() {
  local source="$1"
  local html_name="$2"
  local page_title="$3"
  local markdown_name="${html_name%.html}.md"

  {
    cat <<HTML
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light dark" />
    <meta name="theme-color" content="#10141d" />
    <title>${page_title} · New Architecture</title>
    <style>
      :root { color-scheme: light dark; font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #10141d; color: #edf2fb; }
      * { box-sizing: border-box; }
      body { margin: 0; min-height: 100vh; background: radial-gradient(ellipse at 50% -15%, #293b58 0, #10141d 58%); }
      main { width: min(920px, 100%); margin: 0 auto; padding: 28px 22px 80px; }
      nav { margin-bottom: 30px; font-size: .9rem; }
      a { color: #a8c8ff; text-underline-offset: 3px; }
      h1, h2, h3 { color: #f7f9fd; letter-spacing: -.025em; line-height: 1.2; }
      h1 { margin-top: 0; font-size: clamp(2rem, 5vw, 3.2rem); }
      h2 { margin-top: 2.4rem; padding-bottom: .5rem; border-bottom: 1px solid #ffffff22; }
      h3 { margin-top: 1.8rem; }
      p, li { color: #c6cede; line-height: 1.75; }
      li + li { margin-top: .45rem; }
      table { display: block; width: 100%; overflow-x: auto; border-collapse: collapse; margin: 1.2rem 0; }
      th, td { min-width: 150px; padding: 12px 14px; border: 1px solid #ffffff24; text-align: left; vertical-align: top; color: #c6cede; line-height: 1.6; }
      th { color: #f7f9fd; background: #ffffff0c; }
      code { padding: .12em .35em; border-radius: 5px; background: #ffffff12; color: #c9dcff; font-size: .92em; }
      pre { overflow-x: auto; padding: 18px; border: 1px solid #ffffff1b; border-radius: 14px; background: #080b11aa; }
      pre code { padding: 0; background: transparent; }
      blockquote { margin: 1rem 0; padding: .25rem 1rem; border-left: 3px solid #7faaff; background: #ffffff08; }
      hr { border: 0; border-top: 1px solid #ffffff22; }
      @media (max-width: 600px) { main { padding: 22px 16px 56px; } th, td { min-width: 180px; } }
    </style>
  </head>
  <body>
    <main>
      <nav aria-label="Breadcrumb"><a href="./">← All demos</a></nav>
HTML
    npx --yes marked@15.0.7 "$source"
    cat <<'HTML'
    </main>
  </body>
</html>
HTML
  } > "$SITE_DIR/$html_name"

  cp "$source" "$SITE_DIR/$markdown_name"
}

render_markdown "REWRITE_PLAN.md" "REWRITE_PLAN.html" "iOS 26 Showcase Rewrite Plan"
render_markdown "docs/evidence-report.md" "evidence-report.html" "Phase 4 Evidence Report"
