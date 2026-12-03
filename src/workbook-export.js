const title = "OpenAI Technical Practitioner Workbook";
const fileStem = "technical-practitioner-answers";

export function markdownExport({ details, activities }) {
  const lines = ["# " + title, ""];
  for (const { label, value } of details) {
    const escaped = value.replaceAll("&", "&amp;").replace(/[\\`*_\[\]<>~]/g, "\\$&");
    lines.push("- **" + label + ":** " + escaped);
  }
  if (details.length) lines.push("");

  for (const activity of activities) {
    lines.push("## " + activity.title, "");
    let previousGroup = "";
    for (const { group, label, value } of activity.answers) {
      if (group && group !== previousGroup) lines.push("### " + group, "");
      lines.push("**" + label + "**", "", value, "");
      previousGroup = group;
    }
  }
  return new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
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
    pageMargins: [46, 46, 46, 48],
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
