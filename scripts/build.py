from html import escape, unescape
from pathlib import Path
import json
import re
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]
pdfmake = ROOT / "node_modules/pdfmake"
if not (pdfmake / "build/pdfmake.min.js").is_file():
    raise SystemExit("Install PDF build dependencies with npm ci --ignore-scripts, then run npm run build.")

source = subprocess.check_output(
    ["pandoc", "-f", "gfm", "-t", "html", "--wrap=none", ROOT / "README.md"],
    text=True,
)
intro, *parts = re.split(r'<h2 id="(start-here-tool-setup|[1-9]-[^"]+)">([^<]+)</h2>\n', source)
intro = intro.split('<h2 id="in-this-pack">', 1)[0].split("</h1>", 1)[1]
intro = intro.replace("<p><strong>Half-day workshop</strong></p>", "").strip()
activities = list(zip(parts[::3], parts[1::3], parts[2::3], strict=True))
assert len(activities) == 10

choices = {
    "Choice:": ["R — Required", "C — Conditional", "N — Not needed now"],
    "My selected response:": ["Pause", "Narrow scope", "Return to manual review"],
    "My decision:": ["Ready for limited pilot", "Not ready", "Specialist validation before pilot"],
}
short_standalone_labels = {
    "Approved API organization / project (no credentials):",
    "Model / mode and supported settings:",
    "ChatGPT workspace / access confirmed (no credentials):",
    "Model / mode and supported settings held fixed across A and B:",
    "Before running: one fact you expect to remain unknown:",
    "Workflow or upcoming handoff:",
    "By (day and time within 48 hours):",
}
starter_blanks = {
    "<p>My tentative starting surface is …, assuming ….</p>": (
        "Tentative starting surface", "Assumption",
    ),
    "<p>The answer to … could change this choice because ….</p>": (
        "Question that could change the choice", "How the answer could change the choice",
    ),
}
diagram_steps = {
    "2-support-response-flow": (
        "Support platform", "AI", "Support platform", "Support-agent review", "Sending decision",
    ),
    "6-account-brief-blueprint": (
        "Request", "Approved context", "Processing", "Output", "Sales review",
    ),
}


def starter_diagram(slug):
    steps = diagram_steps[slug]
    diagram_id = f"{slug}-diagram"
    nodes = "".join(
        f'<li><span data-diagram-node>{escape(label)}</span></li>' for label in steps
    )
    controls = "".join(
        f'<label>Step {index}<input id="{diagram_id}-step-{index}" type="text" '
        f'data-diagram-field data-diagram-step maxlength="56" placeholder="{escape(label, quote=True)}"></label>'
        for index, label in enumerate(steps, 1)
    )
    options = "".join(
        f'<option value="{index}">{index + 1}. {escape(label)}</option>'
        for index, label in enumerate(steps)
    )
    return f"""<div class="flow-diagram" data-diagram>
<figure aria-labelledby="{diagram_id}-title">
<figcaption id="{diagram_id}-title">Starter diagram</figcaption>
<ol class="flow-steps">{nodes}</ol>
<div class="flow-branch" data-diagram-branch hidden>
<span class="flow-branch-from" data-diagram-branch-from></span>
<span class="flow-branch-arrow" aria-hidden="true">→</span>
<span class="flow-branch-to"><span data-diagram-branch-condition></span><strong data-diagram-branch-destination></strong></span>
</div>
</figure>
<details class="flow-editor">
<summary>Edit diagram</summary>
<div class="flow-fields">{controls}</div>
<fieldset>
<legend>Optional branch</legend>
<div class="flow-fields">
<label>Branch from<select id="{diagram_id}-branch-origin" data-diagram-field><option value="">Choose a step</option>{options}</select></label>
<label>Condition<input id="{diagram_id}-branch-condition" type="text" data-diagram-field maxlength="72"></label>
<label>Destination or action<input id="{diagram_id}-branch-destination" type="text" data-diagram-field maxlength="84"></label>
</div>
</fieldset>
</details>
</div>"""

def activity_markup(index, slug, title, content):
    counter = 0
    inline_counter = 0
    group = ""
    cell_title = ""
    pending_label = None
    in_cell = False
    in_matched_runs = False
    paragraphs = []
    tone = "blue" if index in (3, 6) else "orange" if index in (0, 9) else "gray"
    rendered = [f'<section class="activity" id="{slug}" data-tone="{tone}" data-activity><h2 tabindex="-1">{title}</h2>']

    def field(label, *, short=False, inline=False):
        nonlocal counter, inline_counter
        if inline:
            inline_counter += 1
            field_id = f"{slug}-blank-{inline_counter}"
        else:
            counter += 1
            field_id = f"{slug}-{counter}"
        label_html = escape(label)
        attributes = f'id="{field_id}" data-response data-group="{escape(group, quote=True)}"'
        if label in choices:
            options = '<option value="">Choose an option</option>'
            options += "".join(f"<option>{escape(option)}</option>" for option in choices[label])
            control = f'<select {attributes}>{options}</select>'
        elif short:
            control = f'<input type="text" {attributes}>'
        else:
            control = f'<textarea {attributes} rows="2"></textarea>'
        if inline:
            return f'<span class="response inline-blank"><label class="sr-only" for="{field_id}">{label_html}</label>{control}</span>'
        return f'<div class="response"><label for="{field_id}">{label_html}</label>{control}</div>'

    for line in content.splitlines():
        matched_run = re.fullmatch(r"<li><strong>[AB][1-3] \| Ticket [1-3]:</strong> …</li>", line)
        if in_matched_runs and not matched_run:
            rendered.append("</div>")
            in_matched_runs = False
        heading = re.fullmatch(r'<h([34]) id="[^"]+">(.+)</h\1>', line)
        if heading:
            level, heading_title = heading.groups()
            pending_label = None
            paragraphs.clear()
            group = unescape(heading_title)
            if level == "3":
                if in_cell:
                    rendered.append("</article>")
                rendered.append('<article class="cell">')
                cell_title = group
                in_cell = True
            rendered.append(line)
            if slug == "6-account-brief-blueprint" and group == "Round 1: Connect the flow":
                rendered.append(starter_diagram(slug))
        elif match := re.fullmatch(r"<li><strong>(.+)</strong> …</li>", line):
            label = unescape(match[1])
            if matched_run and not in_matched_runs:
                rendered.append('<div class="matched-runs">')
                in_matched_runs = True
            is_run_record = label.startswith("Predicted five-field response") or matched_run is not None
            rendered.append(field(label, short=not is_run_record))
        elif line in {"<ul>", "</ul>"}:
            continue
        elif (match := re.fullmatch(r"<p><strong>(.+)</strong></p>", line)):
            pending_label = unescape(match[1])
            rendered.append(line)
        elif line == "<p>…</p>":
            if pending_label:
                rendered.pop()
                label = pending_label
            elif paragraphs and paragraphs[-1].startswith("<p><strong>"):
                label = unescape(re.search(r"<strong>(.+?)</strong>", paragraphs[-1])[1]) + " notes"
            else:
                label = "Your response" if group else "Your notes"
            rendered.append(field(label, short=label in short_standalone_labels))
            pending_label = None
        elif line in starter_blanks:
            chunks = line.split("…")
            inputs = (
                field(label, short=True, inline=True) + following
                for label, following in zip(starter_blanks[line], chunks[1:], strict=True)
            )
            rendered.append(chunks[0] + "".join(inputs))
        else:
            pending_label = None
            paragraphs.append(line)
            rendered.append(line)
            if slug == "2-support-response-flow" and line.startswith("<p>Prepared flow:"):
                rendered.append(starter_diagram(slug))
            if line == "</blockquote>" and cell_title == "Propose the sales team’s route":
                rendered.append(field("Your tentative sales route"))

    if in_cell:
        rendered.append("</article>")
    rendered.append('<div class="step-controls">')
    rendered.append('<button class="button button-secondary" type="button" data-mark-finished hidden>Mark finished</button>')
    if index > 0:
        rendered.append(f'<a class="button previous" href="#{activities[index-1][0]}">Previous activity</a>')
    if index < len(activities) - 1:
        rendered.append(f'<a class="button next" href="#{activities[index+1][0]}">Next activity</a>')
    rendered.append("</div></section>")
    assert counter > 0
    return "\n".join(rendered), counter + inline_counter

navigation = "".join(
    f'<li><a href="#{slug}"><span class="number">{index-1 if index > 1 else "·"}</span><span>{title.split(". ",1)[-1]}</span>'
    f'<small id="state-{slug}"></small></a></li>'
    for index, (slug, title, _) in enumerate(activities, 1)
)
markup = [activity_markup(index, *activity) for index, activity in enumerate(activities)]
document = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="workbook-storage" content="__WORKBOOK_STORAGE_ID__">
<meta name="workbook-cohort" content="__WORKBOOK_COHORT__">
<title>OpenAI Technical Practitioner Workbook</title>
<link rel="stylesheet" href="/workbook.css">
<script type="module" src="/workbook.js"></script>
</head>
<body>
<a class="skip" href="#notebook">Skip to activity</a>
<header class="masthead"><div class="frame bar">
<div class="workbook-brand">
<button class="icon-button sidebar-toggle" type="button" aria-controls="activity-sidebar" aria-expanded="true" aria-label="Hide activities" title="Hide activities">
<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M9 5v14M5.7 9h1.1m-1.1 3h1.1"/>
</svg>
</button>
<a class="brand" href="__WORKBOOK_HOME__" aria-label="OpenAI Technical Practitioner workbook"><span class="brand-full">OpenAI Technical Practitioner</span><span class="brand-short">TEC01</span></a>
</div>
<p class="save-status" id="save-status" role="status"></p>
<div class="actions">
<button class="button save-button" type="button" id="save-notebook" aria-label="Save answers"><span>Save<span class="save-suffix"> answers</span></span></button>
<details class="download-menu" id="download-menu">
<summary class="button button-secondary">Download</summary>
<div class="download-options">
<button type="button" id="export-pdf">Download PDF</button>
<button type="button" id="export">Download Markdown</button>
</div>
</details>
</div>
</div>
</header>
<div class="participant-strip">
<div class="frame participant-details" role="group" aria-label="Participant details">
<label for="participant-name">Name<input type="text" id="participant-name" data-participant autocomplete="name" maxlength="80"></label>
<label for="workbook-cohort">Cohort<select id="workbook-cohort"><option value="">Independent notebook</option></select></label>
<label for="training-date">Date<input type="date" id="training-date" data-participant></label>
<div class="cohort-actions">
<p id="cohort-status" class="cohort-status" role="status"></p>
<button id="join-cohort" class="button button-secondary" type="button" hidden>Join cohort</button>
<a id="facilitator-link" class="icon-button" href="/facilitator" aria-label="Facilitator dashboard" title="Facilitator dashboard" hidden>
<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 5v2"/></svg>
</a>
<a class="signout" href="/signout-with-chatgpt?return_to=%2F" target="_top">Sign out</a>
</div>
</div></div>
<main class="frame">
<div class="hero">
<div class="hero-copy"><p class="eyebrow">Half-day workshop</p><h1>Activity workbook</h1>{intro}</div>
<div class="progress-card">
<h2>Your notebook</h2>
<p id="progress-count">0 of {len(activities)} sections started</p>
<progress id="progress" max="{len(activities)}" value="0" aria-labelledby="progress-count"></progress>
<p class="storage-note">Your answers and participant details autosave in this browser.</p>
<button class="button button-secondary" type="button" id="resume-writing">Resume writing</button>
</div>
</div>
<div class="layout" id="notebook" tabindex="-1">
<aside id="activity-sidebar"><h2 id="activities-title">Activities</h2><nav id="activities" aria-labelledby="activities-title"><ol>{navigation}</ol></nav></aside>
<div class="activity-content">{"".join(section for section, _ in markup)}</div>
</div>
</main>
<footer class="workshop-footer">
<div class="frame footer-content">
<div class="footer-brand">
<img src="/openai-wordmark.svg" alt="OpenAI" width="132" height="59">
<span>Confidential and proprietary</span>
</div>
<div class="footer-credits">
<p>Training delivered by <strong>Imran Chowdhury</strong></p>
<p>Interactive Notebook built by <a href="https://www.linkedin.com/in/danielpgreen/">Daniel Green</a></p>
</div>
</div>
</footer>
</body></html>"""

output = ROOT / "dist"
(output / "server").mkdir(parents=True, exist_ok=True)
(output / ".openai").mkdir(exist_ok=True)
shutil.copyfile(ROOT / ".openai/hosting.json", output / ".openai/hosting.json")
payload = {
    "workbook": document,
    "activityTitles": [unescape(title.split(". ", 1)[-1]) for _, title, _ in activities],
    "css": (ROOT / "src/workbook.css").read_text(),
    "script": (ROOT / "src/workbook.js").read_text(),
    "cohortScript": (ROOT / "src/workbook-cohorts.js").read_text(),
    "facilitatorPage": (ROOT / "src/facilitator.html").read_text(),
    "facilitatorScript": (ROOT / "src/facilitator.js").read_text(),
    "facilitatorCss": (ROOT / "src/facilitator.css").read_text(),
    "exportScript": (ROOT / "src/workbook-export.js").read_text(),
    "pdfEngine": "\n".join([
        "/*\n" + (pdfmake / "LICENSE").read_text() + "\n*/",
        (pdfmake / "build/pdfmake.min.js").read_text(),
        (pdfmake / "build/vfs_fonts.js").read_text(),
    ]),
    "wordmark": (ROOT / "src/openai-wordmark.svg").read_text(),
}
worker = "\n".join(f"const {name} = {json.dumps(value)};" for name, value in payload.items())
server_sources = [ROOT / "src/cohort-api.js", ROOT / "src/worker.js"]
(output / "server/index.js").write_text("\n".join([worker, *(path.read_text() for path in server_sources)]))
print(f"Built {len(markup)} sections with {sum(count for _, count in markup)} response fields.")
