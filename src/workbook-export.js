const title = "OpenAI Technical Practitioner Workbook";
const fileStem = "technical-practitioner-answers";
const pdfMargins = [46, 46, 46, 48];
const pdfContentWidth = 612 - pdfMargins[0] - pdfMargins[2];

function mermaidDiagram({ steps, branch }) {
  const label = value => value.replace(/["#&<>\[\]`|\\\r\n]/g, character => "#" + character.charCodeAt(0) + ";");
  const lines = ["flowchart LR"];
  for (const [index, step] of steps.entries()) {
    const name = "step" + index;
    lines.push('  ' + name + '["' + label(step) + '"]');
    if (index > 0) lines.push("  step" + (index - 1) + " --> " + name);
  }
  if (branch) {
    const origin = branch.from === null ? "branchOrigin" : "step" + branch.from;
    if (branch.from === null) lines.push('  branchOrigin["Choose a branch step"]');
    lines.push('  branch["' + label(branch.destination || "Add a destination") + '"]');
    const edge = branch.condition ? '-. "' + label(branch.condition) + '" .->' : "-.->";
    lines.push("  " + origin + " " + edge + " branch");
  }
  return lines;
}

export function markdownExport({ details, activities }) {
  const lines = ["# " + title, ""];
  for (const { label, value } of details) {
    const escaped = value.replaceAll("&", "&amp;").replace(/[\\`*_\[\]<>~]/g, "\\$&");
    lines.push("- **" + label + ":** " + escaped);
  }
  if (details.length) lines.push("");

  for (const activity of activities) {
    lines.push("## " + activity.title, "");
    if (activity.diagram) {
      lines.push("### Workflow diagram", "", "```mermaid", ...mermaidDiagram(activity.diagram), "```", "");
    }
    let previousGroup = "";
    for (const { group, label, value } of activity.answers) {
      if (group && group !== previousGroup) lines.push("### " + group, "");
      lines.push("**" + label + "**", "", value, "");
      previousGroup = group;
    }
  }
  return new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
}

function pdfDiagram({ steps, branch }) {
  const arrow = '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 12 12"><path d="M1 6h10M7 2l4 4-4 4" fill="none" stroke="#55555c" stroke-width="1.2"/></svg>';
  const arrowWidth = 12;
  const cellPadding = 4;
  const arrowColumnWidth = arrowWidth + 2 * cellPadding;
  const stepColumnWidth = (pdfContentWidth - (steps.length - 1) * arrowColumnWidth) / steps.length;
  const layout = {
    hLineWidth: () => 0, vLineWidth: () => 0,
    paddingLeft: () => cellPadding, paddingRight: () => cellPadding,
    paddingTop: () => 8, paddingBottom: () => 8,
  };
  const row = [];
  const widths = [];
  for (const [index, label] of steps.entries()) {
    if (index > 0) {
      row.push({ svg: arrow, width: arrowWidth, alignment: "center" });
      widths.push(arrowWidth);
    }
    row.push({ text: label, fillColor: "#e8f6fd", color: "#12435b", bold: true, alignment: "center" });
    widths.push(stepColumnWidth - 2 * cellPadding);
  }
  const stack = [
    { text: "Workflow diagram", style: "group" },
    {
      table: { widths, body: [row] },
      layout,
      fontSize: 9.5,
    },
  ];
  if (branch) {
    const branchWidth = 184;
    let branchLeft = 0;
    const labels = [];
    if (branch.from === null) {
      labels.push({ text: "Choose a branch step", color: "#55555c" });
    } else {
      const originX = stepColumnWidth / 2 + branch.from * (stepColumnWidth + arrowColumnWidth);
      branchLeft = Math.max(0, Math.min(originX - branchWidth / 2, pdfContentWidth - branchWidth));
      stack.push({ canvas: [
        { type: "line", x1: originX, y1: 0, x2: originX, y2: 17, lineColor: "#945321" },
        { type: "polyline", points: [{ x: originX - 4, y: 13 }, { x: originX, y: 17 }, { x: originX + 4, y: 13 }], lineColor: "#945321" },
      ] });
    }
    if (branch.condition) labels.push({ text: branch.condition });
    labels.push({ text: branch.destination || "Add a destination", bold: true });
    stack.push({
      table: {
        widths: [branchWidth - 2 * cellPadding],
        body: [[{ stack: labels, fillColor: "#fff7ed", color: "#593112", alignment: "center" }]],
      },
      layout,
      fontSize: 9.5,
      margin: [branchLeft, branch.from === null ? 6 : 0, 0, 0],
    });
  }
  return { stack, margin: [0, 0, 0, 9], unbreakable: true };
}

export function pdfDefinition({ details, activities }) {
  const content = [
    { text: title, style: "title" },
    { text: "Workshop responses", color: "#55555c", margin: [0, 0, 0, 12] },
  ];
  for (const { label, value } of details) {
    content.push({ text: [{ text: label + ": ", bold: true }, value], margin: [0, 0, 0, 3] });
  }
  for (const activity of activities) {
    content.push({ text: activity.title, style: "activity", headlineLevel: 1 });
    if (activity.diagram) content.push(pdfDiagram(activity.diagram));
    let previousGroup = "";
    for (const { group, label, value } of activity.answers) {
      if (group && group !== previousGroup) {
        content.push({ text: group, style: "group", headlineLevel: 2 });
      }
      content.push({ text: label, style: "label", headlineLevel: 3 });
      content.push({ text: value, margin: [0, 0, 0, 9] });
      previousGroup = group;
    }
  }
  return {
    info: { title },
    pageSize: "LETTER",
    pageMargins: pdfMargins,
    defaultStyle: { fontSize: 10.5, lineHeight: 1.23, color: "#0d0d0d" },
    styles: {
      title: { fontSize: 25, bold: true, margin: [0, 0, 0, 4] },
      activity: { fontSize: 17, bold: true, color: "#12435b", margin: [0, 13, 0, 6] },
      group: { fontSize: 12, bold: true, margin: [0, 5, 0, 5] },
      label: { bold: true, margin: [0, 0, 0, 3] },
    },
    footer: (page, total) => ({
      margin: [46, 12, 46, 0],
      columns: [
        { text: "Confidential and proprietary", color: "#55555c" },
        { text: page + " / " + total, alignment: "right", color: "#55555c" },
      ],
      fontSize: 8,
    }),
    pageBreakBefore: (node, container) =>
      Boolean(node.headlineLevel && !container.getFollowingNodesOnPage().length),
    content,
  };
}

let enginePromise;
function getPdfEngine() {
  if (globalThis.pdfMake?.createPdf) return Promise.resolve(globalThis.pdfMake);
  if (!enginePromise) {
    enginePromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "/pdf-engine.js";
      const fail = message => {
        clearTimeout(timeout);
        script.remove();
        reject(new Error(message));
      };
      const timeout = setTimeout(() => fail("PDF engine timed out"), 12000);
      script.addEventListener("load", () => {
        clearTimeout(timeout);
        if (globalThis.pdfMake?.createPdf) resolve(globalThis.pdfMake);
        else fail("PDF engine unavailable");
      }, { once: true });
      script.addEventListener("error", () => fail("PDF engine could not load"), { once: true });
      document.head.append(script);
    }).catch(error => {
      enginePromise = undefined;
      throw error;
    });
  }
  return enginePromise;
}

export async function pdfExport(data) {
  const engine = await getPdfEngine();
  return engine.createPdf(pdfDefinition(data)).getBlob();
}

export function downloadExport(blob, extension) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileStem + "." + extension;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
