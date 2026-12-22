import * as pdfjs from "../../pdfjs/build/pdf.mjs";
import * as Premium from "./premium.js";
import { validRubric, scoreValue, pageGrades, examTotals } from "./rubric.js";
import { attachDraftRecovery } from "./draft-recovery.js";
import { wordBoxes, createWordSelection } from "./word-selection.js";
import { createOutputPreview, imagePlacement } from "./output-preview.js";
import { toolMiniature, uiIcon } from "./visuals.js";
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "../../pdfjs/build/pdf.worker.mjs",
  import.meta.url,
).href;
const $ = (id) => document.getElementById(id);
const C = globalThis.PDFStudioCore,
  P = globalThis.PDFLib;
C.setFontLoader(Premium.loadFont);
const X = globalThis.PDFStudioPremium;
const T = globalThis.PDFStudioTools;
const tools = [
  {
    id: "merge",
    name: "Merge PDF",
    icon: "⇉",
    category: "organize",
    short: "Good things belong together.",
    description:
      "Combine PDFs into one document. Reorder files or individual pages before exporting.",
  },
  {
    id: "split",
    name: "Split PDF",
    icon: "⋮",
    category: "organize",
    short: "Keep just the chapters you need.",
    description:
      "Separate selected pages into individual PDFs or groups, delivered in one ZIP.",
  },
  {
    id: "organize",
    name: "Organize pages",
    icon: "▦",
    category: "organize",
    short: "A place for every page.",
    description:
      "Reorder, rotate, duplicate, or remove pages. Only checked pages are included in your export.",
  },
  {
    id: "compress",
    name: "Compress PDF",
    icon: "⇲",
    category: "optimize",
    short: "Less weight. More breathing room.",
    description:
      "Optimize PDF structure or reduce image size. Image compression flattens pages and removes searchable text, forms, and links.",
  },
  {
    id: "edit",
    name: "Edit & annotate",
    icon: "T",
    category: "edit",
    short: "Add your own finishing touches.",
    description:
      "Add and revise text, equations, grades, drawings, highlights, and images over a PDF page.",
  },
  {
    id: "sign",
    name: "Sign PDF",
    icon: "〰",
    category: "edit",
    short: "Your signature. Your next step.",
    description:
      "Draw a signature and place it on a page. This is a visual signature, not a certificate-based digital signature.",
  },
  {
    id: "watermark",
    name: "Watermark PDF",
    icon: "◈",
    category: "edit",
    short: "Make your mark, thoughtfully.",
    description: "Add a subtle text watermark to the selected pages.",
  },
  {
    id: "numbers",
    name: "Page numbers",
    icon: "#",
    category: "edit",
    short: "Bring a little order to the story.",
    description:
      "Number the selected pages, with a starting number and optional prefix.",
  },
  {
    id: "images-pdf",
    name: "Images to PDF",
    icon: "▧",
    category: "convert",
    short: "Turn your images into a story.",
    description:
      "Combine JPG, PNG, or WebP images into a PDF. Each image becomes one page.",
  },
  {
    id: "pdf-images",
    name: "PDF to images",
    icon: "↗",
    category: "convert",
    short: "Every page, a fresh perspective.",
    description:
      "Export selected PDF pages as PNG or JPG images, bundled in a ZIP.",
  },
  {
    id: "pdf-word",
    name: "PDF to Word",
    icon: "W",
    category: "convert",
    short: "Give your words a second draft.",
    description:
      "Extract selectable text into an editable DOCX. Images, tables, and original layout are not preserved. Scans require OCR first.",
  },
  {
    id: "word-pdf",
    name: "Word & text to PDF",
    icon: "↳",
    category: "convert",
    short: "A new home for your words.",
    description:
      "Convert the body text of DOCX or UTF-8 TXT files to a clean PDF. Text reflows; images, tables, headers, and source formatting are not preserved.",
  },
  {
    id: "text",
    name: "Extract text",
    icon: "≡",
    category: "convert",
    short: "Get straight to the words.",
    description:
      "Save the selectable text from your selected pages as a UTF-8 text file. Scanned pages without a text layer cannot be read.",
  },
  {
    id: "crop",
    name: "Crop pages",
    icon: "⌗",
    category: "edit",
    short: "Focus on what matters.",
    description:
      "Preview the area to keep or set exact margins in PDF points (72 points = 1 inch). Cropped content remains recoverable.",
  },
  {
    id: "redact",
    name: "Redact PDF",
    icon: "▬",
    category: "edit",
    short: "Keep private things private.",
    description:
      "Mark areas to remove, then export a flattened image PDF. Underlying text and objects are removed from every page; forms, links, and searchable text are lost.",
  },
  {
    id: "forms",
    name: "Fill PDF forms",
    icon: "☑",
    category: "edit",
    short: "Fill in the details. Move forward.",
    description:
      "Fill standard AcroForm text fields, checkboxes, radio buttons, and dropdowns in one PDF, then flatten the result. XFA forms are not supported.",
  },
  {
    id: "metadata",
    name: "Document details",
    icon: "ⓘ",
    category: "optimize",
    short: "The details behind the document.",
    description:
      "Update or clear title, author, subject, and keywords in a single PDF. This does not scrub hidden page content or embedded files.",
  },
  {
    id: "flatten",
    name: "Flatten PDF",
    icon: "▱",
    category: "optimize",
    short: "Set the final version in place.",
    description:
      "Render pages into a fixed image PDF, baking in visible form appearances and annotations. Searchable text, links, layers, and interactive fields are removed.",
  },
  {
    id: "ocr",
    name: "OCR · searchable PDF",
    category: "advanced",
    short: "Make scanned pages searchable.",
    description:
      "Recognize English or Spanish scans locally. Export a searchable image PDF or recognized text. OCR is approximate; review the result. PDF output preserves the rendered appearance, not original interactive objects.",
  },
  {
    id: "compare",
    name: "Compare PDFs",
    category: "advanced",
    short: "See what changed, page by page.",
    description:
      "Compare two original PDFs in file order. A three-column PDF report shows original, revised, and pink visual differences at 72 dpi. Fonts, layout, and scanning noise can affect the result.",
  },
  {
    id: "protect",
    name: "Protect PDF",
    category: "advanced",
    short: "A private document deserves a key.",
    description:
      "Encrypt the selected PDF pages with AES-256 and a password to open the document. Keep the password somewhere safe; the studio cannot recover it.",
  },
  {
    id: "unlock",
    name: "Unlock PDF",
    category: "advanced",
    short: "Open your document for the next step.",
    description:
      "Enter your document password before adding an encrypted PDF. The password is used locally to create an unlocked copy. Password recovery or cracking is not provided.",
  },
  {
    id: "scan",
    name: "Clean up scans",
    category: "optimize",
    short: "Clearer pages. Less visual noise.",
    description:
      "Convert rendered pages to grayscale or crisp black and white with adjustable contrast. The output is image-only; use OCR afterward to add searchable text.",
  },
  {
    id: "resize",
    name: "Resize pages",
    category: "organize",
    short: "One consistent size, beautifully fitted.",
    description:
      "Fit selected pages into A4, Letter, Legal, or A3 sheets without stretching or clipping. Original page rotations and crop areas are respected.",
  },
  {
    id: "nup",
    name: "Multiple pages per sheet",
    category: "organize",
    short: "A smarter use of every sheet.",
    description:
      "Place two or four source pages on each sheet. Perfect for handouts and compact review copies. Page content is preserved as vectors where possible.",
  },
  {
    id: "booklet",
    name: "Booklet maker",
    category: "organize",
    short: "Turn a document into something to keep.",
    description:
      "Reorder and impose pages for a folded booklet, padding with blank pages to a multiple of four. Print the resulting landscape sheets duplex, flip on the short edge, and fold.",
  },
  {
    id: "interleave",
    name: "Alternate & interleave",
    category: "organize",
    short: "Bring two sides of a story together.",
    description:
      "Alternate selected pages from the files in their displayed order. Useful for separately scanned fronts and backs. Reverse the second file when its backs were scanned in reverse order.",
  },
  {
    id: "bates",
    name: "Bates numbering",
    category: "edit",
    short: "A reliable reference on every page.",
    description:
      "Add sequential document identifiers with a prefix, zero padding, and a suffix. Useful for case files, evidence bundles, and document inventories.",
  },
  {
    id: "bookmarks",
    name: "Add bookmarks",
    category: "edit",
    short: "Give a long document a clear path.",
    description:
      "Create a navigable table of bookmarks in your exported PDF. Enter one line per bookmark: exported page number | title. Existing outlines are replaced.",
  },
  {
    id: "blank",
    name: "Remove blank pages",
    category: "optimize",
    short: "Keep the pages that carry the story.",
    description:
      "Detect visually blank rendered pages and leave them out of a new PDF. The adjustable ink threshold may classify faint marks as blank; review the processing report and keep your original.",
  },
  {
    id: "web",
    name: "Optimize for web",
    category: "optimize",
    short: "Ready for a quicker first page.",
    description:
      "Linearize a single original PDF for progressive loading on compatible web servers and viewers. This is not image recompression and may increase file size.",
  },
  {
    id: "repair",
    name: "Recover PDF structure",
    category: "advanced",
    short: "Give a readable file a fresh structure.",
    description:
      "Use QPDF to rebuild structural tables and compress streams in a readable PDF. Recovery is best-effort; missing content and severely damaged files cannot be reconstructed.",
  },
  {
    id: "sanitize",
    name: "Remove hidden data",
    category: "advanced",
    short: "Share the page, not its history.",
    description:
      "Remove document information, XMP metadata, JavaScript and launch actions, automatic actions, embedded files, page thumbnails, private application data and unreferenced objects from one original PDF. Optionally remove annotations and links, or flatten form fields. Page content is kept as it is.",
  },
  {
    id: "attachments",
    name: "Attachments",
    category: "edit",
    short: "Everything that travels with it.",
    description:
      "List the files embedded in your PDFs and download one or all of them, or attach new files to one original PDF. Attached files are stored unchanged.",
  },
  {
    id: "extract-images",
    name: "Extract images",
    category: "convert",
    short: "The pictures, as they were placed.",
    description:
      "Save the raster images embedded in the selected pages to a ZIP. JPEG and JPEG 2000 images are copied byte for byte; RGB, grayscale and indexed images are saved as PNG. A report lists anything skipped.",
  },
];
// Category colours: one OKLCH band (tint L 0.966 C 0.028, tone L 0.555 C 0.135),
// hues spread around the wheel; organize shares the primary's hue.
const tones = {
  organize: ["#f0f2ff", "#6866bf"],
  edit: ["#e7faea", "#258846"],
  convert: ["#ffefe2", "#ad5907"],
  optimize: ["#ffedfa", "#a54f8c"],
  advanced: ["#e0f9ff", "#0082ab"],
};
let tool = tools[0],
  category = "all",
  sources = [],
  pages = [],
  busy = false,
  pageWindow = 0,
  activePage = null,
  previewViewport = null,
  renderVersion = 0,
  previewVersion = 0,
  resultURL = null,
  signatureDirty = false;
const thumbnailCache = new Map();
let pageHistory = [];
const disabledBeforeBusy = new Map();
let taskController = null,
  lastResult = null,
  recipe = null;
const readStored = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) || fallback;
  } catch {
    return fallback;
  }
};
const storedFavorites = readStored("pdf-studio-favorites", []);
const favorites = new Set(
  Array.isArray(storedFavorites) ? storedFavorites : [],
);
let presets = readStored("pdf-studio-presets", []);
if (!Array.isArray(presets)) presets = [];
let catalogExpanded = false;
const toolSettings = new Map();
const conciseCopy = {
  merge: "Combine PDFs in your chosen order.",
  split: "Export pages or groups as separate PDFs.",
  organize: "Drag, rotate, duplicate, or select pages.",
  compress: "Reduce size. Keep text or flatten pages.",
  edit: "Edit annotations, draw shapes, and grade exams.",
  sign: "Draw or type your signature.",
  watermark: "Stamp selected pages.",
  numbers: "Number selected pages.",
  "images-pdf": "One image per page.",
  "pdf-images": "Export pages as PNG or JPG.",
  "pdf-word": "Export selectable text to Word.",
  "word-pdf": "Turn DOCX or TXT into a PDF.",
  text: "Export selectable text.",
  crop: "Trim page margins.",
  redact: "Mark areas for permanent removal.",
  forms: "Fill an existing PDF form.",
  metadata: "Edit document information.",
  flatten: "Create a fixed, image-only PDF.",
  ocr: "Make scanned pages searchable.",
  compare: "Compare an original and a revision.",
  protect: "Encrypt with a password.",
  unlock: "Open a PDF with its password.",
  scan: "Clean up scanned pages.",
  resize: "Fit pages to one paper size.",
  nup: "Print two or four pages per sheet.",
  booklet: "Prepare folded, duplex booklets.",
  interleave: "Alternate pages from multiple files.",
  bates: "Add sequential reference IDs.",
  bookmarks: "Add a clickable document outline.",
  blank: "Find and omit visually blank pages.",
  web: "Prepare a PDF for progressive loading.",
  repair: "Rebuild readable PDF structures.",
  sanitize: "Strip metadata, scripts and embedded files.",
  attachments: "List, extract or add embedded files.",
  "extract-images": "Save embedded images as files.",
};
const cautions = {
  "pdf-word": "Text only. Layout and images are not preserved.",
  "word-pdf": "Text only. Layout and images are not preserved.",
  crop: "Cropped content remains recoverable.",
  redact: "Image-only output. Text, forms and links are removed.",
  sign: "Visual signature only; no identity verification.",
  flatten: "Image-only output. Text, forms and links are removed.",
  scan: "Image-only output. Use OCR next for searchable text.",
  ocr: "English / Spanish. Review recognized text.",
  compare: "Visual comparison, not semantic analysis.",
  protect: "No password recovery. Keep your password.",
  unlock: "Enter the password before adding the file.",
  blank: "Faint content may be removed. Review the report.",
  metadata: "Basic metadata only. Use Remove hidden data for the rest.",
  repair: "Best effort. Missing content cannot be restored.",
  sanitize: "Hidden data only. Visible page content is not checked.",
  attachments: "Attached files are not scanned. Open them with care.",
  "extract-images": "CMYK, JBIG2 and fax images are listed, not converted.",
};
let draggedPageId = null,
  previewZoom = 1;
function actionLabel() {
  return (
    {
      ocr: "Run OCR",
      compare: "Compare",
      protect: "Protect PDF",
      unlock: "Unlock PDF",
      repair: "Recover PDF",
      blank: "Remove blanks",
      web: "Optimize PDF",
      sanitize: "Remove hidden data",
      "extract-images": "Extract images",
      attachments:
        $("attach-mode")?.value === "attach" ? "Attach files" : "Extract all",
    }[tool.id] || "Export"
  );
}
function renderRunLabel() {
  $("run").replaceChildren(
    document.createTextNode(actionLabel()),
    uiIcon("right"),
  );
}
function updateCaution() {
  const message =
    tool.id === "compress" && $("compression")?.value !== "lossless"
      ? "Image-only output. Text, forms and links are removed."
      : cautions[tool.id] || "";
  $("tool-caution").textContent = message;
  $("tool-caution").hidden = !message;
}
const iconPaths = {
  merge: ["M6 3v5c0 3 6 3 6 6v7", "M18 3v5c0 3-6 3-6 6", "m8 17 4 4 4-4"],
  split: [
    "M12 3v5c0 3-6 3-6 6v7",
    "M12 8c0 3 6 3 6 6v7",
    "m3 18 3 3 3-3",
    "m15 18 3 3 3-3",
  ],
  organize: ["M3 3h7v7H3z", "M14 3h7v7h-7z", "M3 14h7v7H3z", "M14 14h7v7h-7z"],
  compress: [
    "M3 8h5V3",
    "M21 8h-5V3",
    "m8 8-6-6",
    "m16 8 6-6",
    "M3 16h5v5",
    "M21 16h-5v5",
    "m8 16-6 6",
    "m16 16 6 6",
  ],
  edit: ["M4 5h16", "M12 5v15", "M8 20h8", "M4 5v3", "M20 5v3"],
  sign: ["m15 4 5 5", "m4 15 12-12 5 5-12 12-6 1z", "M12 21h9"],
  watermark: ["m12 2 9 10-9 10L3 12z", "M8 12h8", "M12 8v8"],
  numbers: ["m10 3-4 18", "m18 3-4 18", "M4 9h17", "M2 15h17"],
  "images-pdf": [
    "M4 3h12l4 4v14H4z",
    "M15 3v5h5",
    "M7 17l3-4 3 3 2-2 3 3",
    "M8 9h.01",
  ],
  "pdf-images": [
    "M3 6h15v15H3z",
    "m6 17 4-5 3 3 2-2",
    "M7 9h.01",
    "M7 2h15v15",
  ],
  "pdf-word": ["M4 3h12l4 4v14H4z", "M15 3v5h5", "m6 11 2 7 3-5 3 5 2-7"],
  "word-pdf": ["M4 3h12l4 4v14H4z", "M15 3v5h5", "M7 13h9", "m13 10 3 3-3 3"],
  text: ["M4 5h16", "M4 10h16", "M4 15h16", "M4 20h10"],
  crop: ["M6 2v16h16", "M2 6h16v16", "m16 2 6 6", "m2 16 6 6"],
  redact: ["M4 3h12l4 4v14H4z", "M15 3v5h5", "M7 12h10v3H7z", "M7 18h6"],
  forms: [
    "M9 5h12",
    "M9 12h12",
    "M9 19h12",
    "m2 4 2 2 3-4",
    "m2 11 2 2 3-4",
    "M2 17h4v4H2z",
  ],
  metadata: [
    "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20",
    "M12 11v6",
    "M12 7h.01",
  ],
  flatten: ["m12 3 10 5-10 5L2 8z", "m2 12 10 5 10-5", "m2 17 10 5 10-5"],
  ocr: [
    "M3 8V3h5",
    "M16 3h5v5",
    "M21 16v5h-5",
    "M8 21H3v-5",
    "m8 16 4-9 4 9",
    "M10 13h4",
  ],
  compare: [
    "M2 4h8v16H2z",
    "M14 4h8v16h-8z",
    "M6 9h1",
    "M6 13h1",
    "M17 9h2",
    "M17 13h2",
  ],
  protect: ["M5 10h14v11H5z", "M8 10V7a4 4 0 0 1 8 0v3", "M12 14v3"],
  unlock: ["M5 10h14v11H5z", "M8 10V7a4 4 0 0 1 8 0", "M12 14v3"],
  scan: [
    "M3 3h6",
    "M3 3v6",
    "M21 3h-6",
    "M21 3v6",
    "M3 21h6",
    "M3 21v-6",
    "M21 21h-6",
    "M21 21v-6",
    "M7 9h10",
    "M7 13h10",
    "M7 17h6",
  ],
  resize: ["M4 4h16v16H4z", "m8 8 8 8", "M11 8H8v3", "M13 16h3v-3"],
  nup: ["M3 3h18v18H3z", "M12 3v18", "M3 12h18"],
  booklet: ["M2 5h7l3 2 3-2h7v15h-7l-3 2-3-2H2z", "M12 7v15"],
  interleave: [
    "M3 4h5v5H3z",
    "M16 4h5v5h-5z",
    "M9 15h6v6H9z",
    "M6 9v3h6v3",
    "M18 9v3h-6",
  ],
  bates: ["M3 5h18v14H3z", "M7 9v6", "M11 9h3v6h-3z", "M17 9v6"],
  bookmarks: ["M6 3h12v19l-6-4-6 4z"],
  blank: ["M4 3h12l4 4v14H4z", "M15 3v5h5", "M8 14h8"],
  web: [
    "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20",
    "M2 12h20",
    "M12 2c6 6 6 14 0 20",
    "M12 2c-6 6-6 14 0 20",
  ],
  repair: ["m14 5 5-2-2 5-3 1-8 10-3-3 10-8z"],
  sanitize: ["M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z", "m9 12 2 2 4-4"],
  attachments: [
    "m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.3 3.3 0 0 1 4.7 4.7l-8.4 8.4a1.7 1.7 0 0 1-2.4-2.4L14.5 7",
  ],
  "extract-images": [
    "M3 4h12v10H3z",
    "m5 12 3-4 2 3 2-2 3 3",
    "M7 7h.01",
    "M19 9v11",
    "m15.5 16.5 3.5 3.5 3.5-3.5",
  ],
};
function toolIcon(id) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  for (const d of iconPaths[id]) {
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}
function rememberPages(rotatedPage = null) {
  pageHistory.push(rotatedPage ? { rotatedId: rotatedPage.id } : {
    pages: pages.map((p) => ({ ...p, marks: p.marks.map((m) => ({ ...m })) })),
    sources: [...sources],
  });
  if (pageHistory.length > 20) pageHistory.shift();
  $("undo-pages").disabled = false;
}
function turnPage(entry, clockwise) {
  entry.rotation = (entry.rotation + (clockwise ? 90 : 270)) % 360;
  const rotate = (mark) => C.rotateMark(mark, clockwise);
  entry.marks = entry.marks.map(rotate);
  const history = markHistory.get(entry);
  if (history) {
    for (const key of ["undo", "redo"])
      history[key] = history[key].map((snapshot) => snapshot.map(rotate));
  }
}
function updateWorkflow(done = false) {
  for (const [id, current, complete] of [
    ["step-add", !pages.length, !!pages.length],
    ["step-refine", !!pages.length && !done, done],
    ["step-save", done, false],
  ]) {
    const node = $(id);
    node.classList.toggle("done", complete);
    if (current) node.setAttribute("aria-current", "step");
    else node.removeAttribute("aria-current");
  }
}
function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}
function status(message, error = false) {
  $("status").textContent = message;
  $("status").classList.toggle("error", error);
}
function sizes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  return bytes < 1024 * 1024
    ? `${(bytes / 1024).toFixed(1)} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
function renderTools() {
  const grid = $("tool-grid");
  grid.replaceChildren();
  const query = $("search").value.trim().toLowerCase();
  // Name matches first, then tools that only mention the words in their copy.
  const filtered = tools
    .filter(
      (t) =>
        (category === "all" ||
          t.category === category ||
          (category === "favorites" && favorites.has(t.id))) &&
        `${t.name} ${t.short} ${t.description}`.toLowerCase().includes(query),
    )
    .sort(
      (a, b) =>
        b.name.toLowerCase().includes(query) - a.name.toLowerCase().includes(query),
    );
  const compact = category === "all" && !$("search").value && !catalogExpanded;
  $("show-all-tools").hidden = category !== "all" || !!$("search").value;
  $("show-all-tools").textContent = catalogExpanded
    ? "Show less ↑"
    : `All ${tools.length} tools ↓`;
  for (const item of compact ? filtered.slice(0, 12) : filtered) {
    const wrapper = el("div", "tool-tile");
    const button = el(
      "button",
      `tool-card${tool.id === item.id ? " selected" : ""}`,
    );
    button.type = "button";
    button.setAttribute("aria-pressed", tool.id === item.id);
    const [tint, tone] = tones[item.category];
    wrapper.style.setProperty("--tint", tint);
    wrapper.style.setProperty("--tone", tone);
    button.title = conciseCopy[item.id];
    button.append(toolMiniature(item.id), el("h3", "", item.name));
    button.addEventListener("click", () => {
      if (busy) return;
      chooseTool(item);
      $("workspace").focus({ preventScroll: true });
      $("workspace").scrollIntoView({ behavior: "smooth", block: "start" });
    });
    const star = el("button", "favorite-button");
    star.append(uiIcon("star"));
    star.setAttribute("aria-label", `Favorite ${item.name}`);
    star.setAttribute("aria-pressed", String(favorites.has(item.id)));
    star.addEventListener("click", () => {
      if (favorites.has(item.id)) favorites.delete(item.id);
      else favorites.add(item.id);
      localStorage.setItem(
        "pdf-studio-favorites",
        JSON.stringify([...favorites]),
      );
      renderTools();
    });
    wrapper.append(button, star);
    grid.append(wrapper);
  }
  $("no-tools").hidden = filtered.length !== 0;
}
function field(label, id, value = "", type = "text", note = "") {
  const wrap = el("label", "field", label),
    input = el("input");
  input.id = id;
  input.type = type;
  input.value = value;
  if (type === "number") {
    input.min = 0;
    input.max = 9999;
    input.step = 1;
  }
  wrap.append(input);
  if (note) wrap.append(el("small", "", note));
  $("options").append(wrap);
  return input;
}
function select(label, id, choices) {
  const wrap = el("label", "field", label),
    input = el("select");
  input.id = id;
  for (const [value, text] of choices) {
    const opt = el("option", "", text);
    opt.value = value;
    input.append(opt);
  }
  wrap.append(input);
  $("options").append(wrap);
  return input;
}
function note(text) {
  let details = $("option-notes");
  if (!details) {
    details = el("details", "option-help");
    details.id = "option-notes";
    details.append(el("summary", "", "Notes"));
    $("options").append(details);
  }
  details.append(el("p", "option-note", text));
}
const markHistory = new WeakMap();
let selectedMark = null;
let gesture = null;
let draftMark = null;
let inlineText = null;
let lastTextClick = null;
let liveControl = null;
const editorFonts = new WeakMap();
let previewFont = null;
const defaultPins = ["✓", "−1", "Show units"];
let feedbackPins = [...defaultPins];
let currentPin = feedbackPins[0];
let rubric = [];
let activeQuestion = null;
let overviewOffset = 0;
const textTools = ["text", "equation", "score", "rubric"];
const wordModes = ["word-highlight", "word-underline"];
const showWords = createWordSelection($("word-selection"), (words) => {
  if (busy || !activePage || !previewViewport || !wordModes.includes($("mark-kind")?.value)) return;
  if (activePage.marks.length + words.length > 1000) {
    status("This selection exceeds the workspace limit of 1,000 marks per page.", true);
    return;
  }
  saveMarkChange(activePage);
  for (const word of words) {
    const mark = {kind: "highlight", left: word.left, top: word.top, w: word.w, h: word.h,
      size: 12, text: "", data: null, color: value("mark-color")};
    if (value("mark-kind") === "word-underline") {
      const [[x1, y1], [x2, y2]] = word.baseline.map(p => p.map(n => Math.max(0, Math.min(0.9999, n))));
      mark.kind = "line";
      mark.stroke = 1;
      mark.left = Math.min(x1, x2);
      mark.top = Math.min(y1, y2);
      mark.w = Math.max(0.0001, Math.abs(x2 - x1));
      mark.h = Math.max(0.0001, Math.abs(y2 - y1));
      mark.points = [[x1, y1], [x2, y2]].map(([x,y]) => [(x-mark.left)/mark.w,(y-mark.top)/mark.h]);
    }
    activePage.marks.push(markGeometry(mark));
  }
  renderMarks();
  status(`Marked ${words.length} word${words.length === 1 ? "" : "s"}.`);
});
function syncWordSelection() {
  const viewport = tool.id === "edit" && wordModes.includes($("mark-kind")?.value) ? previewViewport : null;
  const entry = activePage;
  showWords(viewport, async () => {
    const page = await entry.source.viewer.getPage(entry.index + 1);
    return wordBoxes(await page.getTextContent(), viewport, pdfjs.Util.transform);
  }, message => status(message));
}
function placingText() {
  return tool.id === "edit" && textTools.includes(value("mark-kind"));
}

const pageTools = ["edit", "sign", "redact", "crop"];
const cropEdges = ["top", "right", "bottom", "left"];
function selectingMark() {
  return $("mark-kind")?.value === "select";
}
function canSelectMark(mark) {
  if (tool.id === "redact") return mark.kind === "redact";
  if (tool.id === "sign") return mark.kind === "signature";
  return mark.kind !== "redact";
}
const quickPageTools = {
  edit: [
    ["text", "Text"],
    ["select", "Select"],
    ["pen", "Pen"],
    ["highlight", "Highlight"],
    ["word-highlight", "Highlight words"],
    ["word-underline", "Underline words"],
    ["eraser", "Erase stroke"],
    ["rectangle", "Rectangle"],
    ["arrow", "Arrow"],
    ["check", "Check"],
    ["cross", "Cross"],
    ["score", "Score"],
  ],
  redact: [
    ["redact", "Mark area"],
    ["select", "Select"],
  ],
  sign: [
    ["place", "Place signature"],
    ["select", "Select"],
  ],
};
function renderQuickPageTools() {
  const toolbar = $("page-tools");
  toolbar.replaceChildren();
  const choices = quickPageTools[tool.id] || [];
  toolbar.hidden = !choices.length;
  for (const [mode, label] of choices) {
    const button = markButton(label, () => {
      const select = $("mark-kind");
      if (select.value === mode) return;
      select.value = mode;
      select.dispatchEvent(new Event("change"));
    });
    button.dataset.mode = mode;
    toolbar.append(button);
  }
}
function updateEditOptions() {
  syncWordSelection();
  $("inspector-heading").textContent = selectedMark
    ? `Selected ${selectedMark.kind === "redact" ? "redaction" : selectedMark.kind}`
    : "Page settings";
  $("grading-tools").hidden = tool.id !== "edit" || !activePage;
  $("rubric-panel").hidden = $("grading-tools").hidden;
  if (!$("grading-tools").hidden) {
    $("page-reviewed").checked = !!activePage.reviewed;
    const exam = pages.filter(page => page.source === activePage.source);
    $("review-count").textContent = `${exam.filter(page => page.reviewed).length} of ${exam.length} reviewed`;
    for (const button of $("feedback-pins").children)
      button.setAttribute("aria-pressed", String(value("mark-kind") === "stamp" && button.textContent === currentPin));
    $("editor-help").textContent = value("mark-kind") === "stamp"
      ? `Click each answer to place “${currentPin}”. Choose Text or Select to finish.`
      : value("mark-kind") === "rubric" && activeQuestion
        ? `Click beside the answer to score ${activeQuestion.name} out of ${activeQuestion.max}.`
      : "Click to type, or drag to set a text box width. Drag text to move it, pull a side handle to wrap it, or double-click to edit.";
  }
  for (const button of $("page-tools").children)
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.mode === $("mark-kind")?.value),
    );
  if ($("selection-actions"))
    $("selection-actions").hidden = !selectedMark || !!inlineText;
  if ($("edit-text-on-page"))
    $("edit-text-on-page").hidden = selectedMark?.kind !== "text";
  $("marks").classList.toggle("placing-text", placingText());
  $("marks").classList.toggle("selecting", selectingMark());
  if ($("mark-kind"))
    $("marks").setAttribute(
      "aria-label",
      selectingMark()
        ? "Select marks with Enter, move with arrow keys, or press Delete"
        : placingText()
          ? "Use arrow keys to position new text, then press Enter. Press F2 to edit selected text."
          : "Place annotation: use arrow keys to position, then press Enter",
    );
  if (tool.id !== "edit") return;
  const kind = selectedMark?.kind || value("mark-kind");
  const penMode = value("mark-kind") === "pen";
  $("finger-ink").parentElement.hidden = !penMode && value("mark-kind") !== "eraser";
  $("straight-stroke").hidden = !penMode;
  if (!penMode) $("straight-stroke").setAttribute("aria-pressed", "false");
  if (penMode) $("editor-help").textContent = "Draw with a pen or mouse. Hold Shift or choose Straight stroke for a line.";
  if (value("mark-kind") === "eraser") $("editor-help").textContent = "Tap a pen stroke or a straight line to erase it. Undo restores the stroke.";
  if (wordModes.includes(value("mark-kind"))) $("editor-help").textContent = "Drag across printed words to mark a passage. Use the area highlighter for handwriting.";
  const textField = $("annotation-text");
  textField.parentElement.firstChild.textContent =
    { equation: "Equation", score: "Score or number" }[kind] || "Text";
  textField.placeholder =
    { equation: "x² + y² = 25", score: "8 / 10" }[kind] || "Enter feedback";
  const text = textTools.includes(kind) || (kind === "stamp" && currentPin !== "✓");
  const placing = value("mark-kind") !== "select" || !!selectedMark;
  const visibility = {
    "annotation-text": selectedMark?.kind === "text" && !inlineText,
    "font-size": placing && text,
    "mark-color": placing && !["image", "signature", "redact"].includes(kind),
    "mark-width": placing && !text && !["eraser", "stamp", ...wordModes].includes(kind),
    "mark-height": placing && !text && !["eraser", "stamp", ...wordModes].includes(kind),
    "mark-stroke": placing && C.shapeKinds.includes(kind),
    "annotation-image": kind === "image" && !selectedMark,
  };
  for (const [id, visible] of Object.entries(visibility))
    $(id).parentElement.hidden = !visible;
  $("equation-symbols").hidden = !placing || !text || kind === "stamp" || kind === "rubric" || !!selectedMark?.rubricId;
}
function renderFeedbackPins() {
  $("feedback-pins").replaceChildren();
  $("remove-pins").replaceChildren();
  for (const pin of feedbackPins) {
    $("feedback-pins").append(markButton(pin, async () => {
      if (busy || (inlineText && !(await commitInlineText()))) return;
      currentPin = pin;
      $("mark-kind").value = "stamp";
      selectMark(null);
      $("marks").focus({ preventScroll: true });
    }));
    $("remove-pins").append(markButton(`Remove ${pin}`, () => {
      if (busy) return;
      feedbackPins = feedbackPins.filter(item => item !== pin);
      if (currentPin === pin) currentPin = feedbackPins[0];
      if (!currentPin && value("mark-kind") === "stamp") $("mark-kind").value = "text";
      renderFeedbackPins();
      updateEditOptions();
    }));
  }
  const stamp = $("mark-kind")?.querySelector('option[value="stamp"]');
  if (stamp) stamp.disabled = !feedbackPins.length;
}
$("pin-form").addEventListener("submit", event => {
  event.preventDefault();
  if (busy) return;
  const input = $("new-pin");
  const pin = input.value.trim();
  if (!pin) return;
  if (!feedbackPins.includes(pin)) {
    if (feedbackPins.length >= 20) {
      status("Remove a pin before adding another. You can keep up to 20.", true);
      return;
    }
    feedbackPins.push(pin);
    if (!currentPin) currentPin = pin;
  }
  input.value = "";
  renderFeedbackPins();
  updateEditOptions();
  status("Feedback pinned.");
});
$("page-reviewed").addEventListener("change", () => {
  if (busy || !activePage) return;
  activePage.reviewed = $("page-reviewed").checked;
  const card = [...$("pages").children].find(node => node.dataset.pageId === activePage.id);
  if (card) card.querySelector(".page-label span").textContent = pageLabel(activePage, pages.indexOf(activePage));
  updateEditOptions();
  refreshRubric();
});
function pageLabel(entry, index) {
  return `Page ${index + 1}${entry.marks.length ? " · edited" : ""}${entry.reviewed ? " · reviewed" : ""}`;
}
function examPages() {
  return pages.filter(page => page.source === activePage.source);
}
function totalLabel(exam) {
  const { earned, possible, ungraded } = examTotals(exam, rubric);
  return `${earned} / ${possible} points · ${ungraded} ungraded`;
}
function refreshRubric() {
  if (!activePage || tool.id !== "edit") return;
  const exam = examPages();
  $("next-unreviewed").disabled = busy || !exam.some(page => page !== activePage && !page.reviewed);
  $("exam-score").hidden = !rubric.length;
  $("save-rubric").disabled = !rubric.length;
  if (rubric.length) $("exam-score").textContent = totalLabel(exam);
  const grades = pageGrades(activePage, rubric);
  const key = JSON.stringify([activePage.id, grades.map(({question, earned}) => [question.id, earned]), value("mark-kind"), activeQuestion?.id]);
  const rows = $("rubric-rows");
  if (rows.dataset.state === key) return;
  rows.dataset.state = key;
  rows.replaceChildren();
  if (!grades.length) return;
  // Keep definitions for scores that can still be restored with Undo or Redo.
  const usedQuestions = new Set();
  function collectScores(marks) {
    for (const mark of marks) if (mark.rubricId) usedQuestions.add(mark.rubricId);
  }
  for (const page of pages) {
    collectScores(page.marks);
    const history = markHistory.get(page);
    history?.undo.forEach(collectScores);
    history?.redo.forEach(collectScores);
  }
  for (const step of pageHistory) step.pages?.forEach(page => collectScores(page.marks));
  for (const {question, earned} of grades) {
    const row = el("div", "rubric-row");
    const choose = markButton(`${question.name} · ${earned ?? "Ungraded"} / ${question.max}`, async () => {
      if (busy || (inlineText && !(await commitInlineText()))) return;
      const existing = activePage.marks.find(mark => mark.rubricId === question.id);
      activeQuestion = question;
      $("mark-kind").value = "rubric";
      selectMark(existing || null);
      if (existing) startInlineText(existing);
      else $("marks").focus({ preventScroll: true });
    });
    choose.setAttribute("aria-pressed", String(activeQuestion === question && value("mark-kind") === "rubric"));
    row.append(choose);
    if (!usedQuestions.has(question.id)) {
      const remove = markButton("×", () => {
        if (busy || inlineText) return;
        rubric = rubric.filter(q => q !== question);
        if (activeQuestion === question) {
          activeQuestion = null;
          if (value("mark-kind") === "rubric") $("mark-kind").value = "text";
        }
        refreshRubric();
        updateEditOptions();
      });
      remove.setAttribute("aria-label", `Remove question ${question.name}`);
      row.append(remove);
    }
    rows.append(row);
  }
}
$("rubric-question-form").addEventListener("submit", event => {
  event.preventDefault();
  if (busy || !activePage) return;
  const name = value("rubric-name").trim();
  if (!name) return;
  if (rubric.length >= 500 || rubric.some(q => q.page === activePage.index && q.name === name)) {
    status("Use a different question name. A rubric can contain up to 500 questions.", true);
    return;
  }
  rubric.push({ id: crypto.randomUUID(), name, page: activePage.index, max: $("rubric-max").valueAsNumber });
  $("rubric-name").value = "";
  refreshRubric();
});
$("next-unreviewed").addEventListener("click", () => {
  const exam = examPages(), index = exam.indexOf(activePage);
  const next = [...exam.slice(index + 1), ...exam.slice(0, index)].find(page => !page.reviewed);
  if (next) openPreview(next);
});
$("save-rubric").addEventListener("click", () => {
  if (!rubric.length || busy) return;
  downloadFile(JSON.stringify({format: "pdf-studio-rubric", questions: rubric}, null, 2),
    "exam-rubric.json", "application/json");
});
$("load-rubric").addEventListener("change", async event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file || busy) return;
  setBusy(true);
  try {
    if (file.size > 512 * 1024) throw new Error("Rubric file is too large.");
    const template = JSON.parse(await file.text());
    if (template.format !== "pdf-studio-rubric" || !validRubric(template.questions))
      throw new Error("Choose a question rubric downloaded from PDF Studio.");
    const merged = [...rubric];
    for (const question of template.questions) {
      const prior = merged.find(q => q.id === question.id || (q.name === question.name && q.page === question.page));
      if (!prior) merged.push(question);
      else if (prior.name !== question.name || prior.max !== question.max || prior.page !== question.page)
        throw new Error(`The loaded rubric conflicts with ${prior.name}.`);
    }
    if (!validRubric(merged)) throw new Error("The combined rubric exceeds the question limit.");
    if (taskController.signal.aborted) return;
    rubric = merged;
    status("Rubric loaded.");
  } catch (error) {
    status(friendlyError(error), true);
  } finally {
    setBusy(false);
  }
});
async function jumpToExamMark(page, mark) {
  if (busy || (inlineText && !(await commitInlineText()))) return;
  $("exam-overview-dialog").close();
  await openPreview(page);
  if (!mark || page !== activePage || !previewViewport) return;
  $("mark-kind").value = "select";
  selectMark(mark);
  $("marks").querySelector(`[data-mark-index="${page.marks.indexOf(mark)}"]`)?.scrollIntoView({ block: "center", inline: "center" });
  $("marks").focus({ preventScroll: true });
}
async function showExamOverview() {
  const exam = examPages();
  $("exam-overview-summary").textContent = [activePage.source.name, $("review-count").textContent,
    rubric.length ? totalLabel(exam) : ""].filter(Boolean).join(" · ");
  const list = $("exam-overview-pages");
  list.replaceChildren();
  const images = [];
  for (const page of exam.slice(overviewOffset, overviewOffset + 12)) {
    const index = pages.indexOf(page) + 1;
    const row = el("article", "exam-page");
    const pageButton = markButton(`Page ${index} · ${page.reviewed ? "Reviewed" : "Unreviewed"}`, () => jumpToExamMark(page));
    const image = el("img");
    image.alt = "";
    pageButton.prepend(image);
    images.push({page, image});
    const comments = page.marks.filter(mark => mark.kind === "text" && !mark.rubricId);
    const details = el("details");
    details.append(el("summary", "", `${comments.length} comment${comments.length === 1 ? "" : "s"}`));
    for (const mark of comments) details.append(markButton(mark.text.slice(0, 120), () => jumpToExamMark(page, mark)));
    row.append(pageButton, details);
    for (const { question, mark, earned } of pageGrades(page, rubric)) {
      const grade = markButton(`${question.name} · ${earned ?? "Ungraded"} / ${question.max}`, async () => {
        await jumpToExamMark(page, mark);
        if (!mark && !busy && activePage === page && !inlineText) {
          activeQuestion = question;
          $("mark-kind").value = "rubric";
          $("rubric-panel").open = true;
          selectMark(null);
        }
      });
      row.append(grade);
    }
    list.append(row);
  }
  $("exam-overview-prev").disabled = overviewOffset === 0;
  $("exam-overview-next").disabled = overviewOffset + 12 >= exam.length;
  $("exam-overview-nav").hidden = exam.length <= 12;
  const dialog = $("exam-overview-dialog");
  if (!dialog.open) dialog.showModal();
  for (const { page, image } of images) {
    if (!dialog.open || !image.isConnected) break;
    try { image.src = await pageThumbnail(page); }
    catch { image.alt = "Preview unavailable"; }
  }
}
$("show-exam-overview").addEventListener("click", async () => {
  if (busy || (inlineText && !(await commitInlineText()))) return;
  overviewOffset = 12 * Math.floor(examPages().indexOf(activePage) / 12);
  showExamOverview();
});
$("close-exam-overview").addEventListener("click", () => $("exam-overview-dialog").close());
$("exam-overview-dialog").addEventListener("keydown", event => event.stopPropagation());
for (const [id, offset] of [["exam-overview-prev", -12], ["exam-overview-next", 12]]) {
  $(id).addEventListener("click", () => {
    overviewOffset += offset;
    showExamOverview();
  });
}
function saveMarkChange(entry) {
  draftRecovery.changed();
  const history = markHistory.get(entry) || { undo: [], redo: [] };
  history.undo.push([...entry.marks]);
  if (history.undo.length > 30) history.undo.shift();
  history.redo.length = 0;
  markHistory.set(entry, history);
}
function stepMarkHistory(direction) {
  draftRecovery.changed();
  if (!activePage || busy) return;
  const history = markHistory.get(activePage);
  const snapshot = history?.[direction].pop();
  if (snapshot) {
    history[direction === "undo" ? "redo" : "undo"].push([...activePage.marks]);
    activePage.marks = snapshot;
  } else if (direction === "undo" && !history && activePage.marks.length) {
    saveMarkChange(activePage);
    const created = markHistory.get(activePage);
    created.redo.push(created.undo.pop());
    activePage.marks.pop();
  }
  selectMark(null);
}
function selectMark(mark) {
  liveControl = null;
  selectedMark = mark;
  if (tool.id === "edit" && mark) {
    $("annotation-text").value = mark.text;
    $("font-size").value = mark.size;
    $("mark-color").value = mark.color;
    $("mark-width").value = Math.max(0.1, +(mark.w * 100).toFixed(2));
    $("mark-height").value = Math.max(0.1, +(mark.h * 100).toFixed(2));
    $("mark-stroke").value = mark.stroke || 2;
  }
  if (mark && tool.id === "sign")
    $("signature-width").value = +(mark.w * 100).toFixed(2);
  if (mark && tool.id === "redact") {
    $("redact-width").value = +(mark.w * 100).toFixed(2);
    $("redact-height").value = +(mark.h * 100).toFixed(2);
  }
  updateEditOptions();
  renderMarks();
}
function markButton(label, action) {
  const button = el("button", "text-button", label);
  button.type = "button";
  button.addEventListener("click", action);
  return button;
}
function addSelectionActions(duplicate = false) {
  const actions = el("div", "annotation-actions");
  actions.id = "selection-actions";
  if (tool.id !== "edit")
    actions.append(markButton("Apply changes", () => changeSelected("apply")));
  if (duplicate)
    actions.append(markButton("Duplicate", () => changeSelected("duplicate")));
  actions.append(markButton("Delete", () => changeSelected("delete")));
  $("options").append(actions);
}
function number(id, min, max) {
  const value = Number($(id).value);
  if (!Number.isFinite(value) || value < min || value > max)
    throw new Error(
      `Enter a value between ${min} and ${max} for ${$(id).parentElement.firstChild.textContent}.`,
    );
  return value;
}
const value = (id) => $(id).value;
function chooseTool(next) {
  if (inlineText)
    return commitInlineText().then((saved) => {
      if (saved) chooseTool(next);
    });
  if (tool) toolSettings.set(tool.id, captureSettings());
  tool = next;
  $("workspace-title").textContent = tool.name;
  $("tool-description").textContent = tool.description;
  $("tool-summary").textContent = conciseCopy[tool.id];
  $("tool-caution").hidden = !cautions[tool.id];
  $("tool-caution").textContent = cautions[tool.id] || "";
  document.querySelector(".tool-details").open = false;
  $("settings-icon").replaceChildren(toolIcon(tool.id));
  $("guide-title").textContent = tool.name;
  $("guide-text").textContent = ["edit", "sign", "redact"].includes(tool.id)
    ? "Add your PDF, click a page thumbnail, then click the large preview to place your mark. Export when it looks right."
    : tool.id === "crop"
      ? "Open a page and drag around the area to keep. Check the margins beside the preview before exporting."
      : tool.id === "forms"
        ? "Add one PDF with fillable fields. Complete the fields in the settings panel, then save your finished copy."
        : tool.id === "images-pdf"
          ? "Choose images, arrange their order, select a page size, and export your new document."
          : "Add your files, choose the pages you need, adjust the settings, then export your finished work.";
  $("load-example").hidden =
    ["images-pdf", "word-pdf", "forms"].includes(tool.id) || !!sources.length;
  $("options").replaceChildren();
  renderRunLabel();
  closePreview();
  const imageMode = tool.id === "images-pdf",
    textMode = tool.id === "word-pdf";
  $("file-input").accept = imageMode
    ? "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
    : textMode
      ? ".docx,.txt"
      : "application/pdf,.pdf";
  $("accept-hint").textContent = imageMode
    ? "JPG · PNG · WebP"
    : textMode
      ? "DOCX · TXT"
      : "PDF · 150 MB per file";
  if (tool.id === "split") {
    select("Split mode", "split-mode", [
      ["each", "One PDF per selected page"],
      ["groups", "Groups of pages"],
      ["ranges", "Custom ranges"],
      ["bookmarks", "Top-level bookmarks"],
    ]);
    field("Pages per group", "group-size", "2", "number");
    const ranges = field("Ranges · one PDF each", "split-ranges", "", "text", " ");
    ranges.placeholder = "1-3, 5, 8-";
    ranges.autocomplete = "off";
    ranges.spellcheck = false;
    ranges.title =
      "Page numbers in the current order. 8- runs to the last page; ranges may repeat pages.";
    ranges.addEventListener("input", updateSplitOptions);
    const sections = el("p", "option-note split-sections");
    sections.id = "split-sections";
    $("options").append(sections);
    $("split-mode").addEventListener("change", updateSplitOptions);
  }
  if (tool.id === "compress")
    select("Compression", "compression", [
      ["lossless", "Optimize structure · keep text"],
      ["balanced", "Balanced · 120 dpi, JPEG 75%"],
      ["small", "Smallest · 72 dpi, JPEG 50%"],
    ]);
  if (tool.id === "compress")
    select("Output mode", "batch-mode", [
      ["combined", "One combined PDF"],
      ["separate", "Each input PDF separately · ZIP"],
    ]);
  if (tool.id === "ocr") {
    select("Recognition language", "ocr-language", [
      ["eng", "English"],
      ["spa", "Spanish"],
      ["eng+spa", "English + Spanish"],
    ]);
    select("Output", "ocr-format", [
      ["pdf", "Searchable PDF"],
      ["text", "Recognized text · TXT"],
    ]);
    note(
      "The local OCR engine and language models load on demand. No pages are uploaded. Review names, numbers, and scan quality in the output.",
    );
  }
  if (tool.id === "compare") {
    field("Pixel tolerance (0–255)", "compare-threshold", "24", "number");
    note(
      "Add the original first and the revision second. All original pages are compared; page edits and partial selections are not accepted.",
    );
  }
  if (tool.id === "protect") {
    field("Password to open", "protect-password", "", "password");
    field("Confirm password", "protect-confirm", "", "password");
    note(
      "At least 8 characters. A separate random owner password is generated locally. Passwords are never saved in presets or workspace files.",
    );
  }
  if (tool.id === "unlock") {
    field(
      "Document password · enter before adding files",
      "unlock-password",
      "",
      "password",
    );
    note(
      "Enter the password first, then add the encrypted PDF. Once opened, export an unlocked copy or switch to any other tool.",
    );
  }
  if (tool.id === "scan") {
    select("Scan style", "scan-mode", [
      ["gray", "Grayscale"],
      ["bw", "Black & white"],
    ]);
    field("Contrast (0–100)", "scan-contrast", "20", "number");
    field("Black & white threshold (0–255)", "scan-threshold", "180", "number");
  }
  if (["resize", "nup", "booklet"].includes(tool.id)) {
    select("Paper size", "paper-size", [
      ["a4", "A4"],
      ["letter", "US Letter"],
      ["legal", "US Legal"],
      ["a3", "A3"],
    ]);
    if (tool.id !== "booklet")
      select("Orientation", "paper-orientation", [
        ["portrait", "Portrait"],
        ["landscape", "Landscape"],
      ]);
    if (tool.id === "nup") $("paper-orientation").value = "landscape";
    if (tool.id === "nup")
      select("Pages per sheet", "pages-per-sheet", [
        ["2", "2 pages"],
        ["4", "4 pages"],
      ]);
    field("Margin (pt)", "sheet-margin", "18", "number");
    if (tool.id !== "resize") field("Gutter (pt)", "sheet-gap", "12", "number");
  }
  if (tool.id === "interleave")
    select("Second file order", "interleave-reverse", [
      ["normal", "Keep current order"],
      ["reverse", "Reverse the second file"],
    ]);
  if (tool.id === "bates") {
    field("Prefix", "bates-prefix", "DOC-");
    field("Starting number", "bates-start", "1", "number");
    field("Number of digits", "bates-digits", "6", "number");
    field("Suffix", "bates-suffix", "");
  }
  if (tool.id === "bookmarks") {
    const label = el("label", "field", "Bookmarks · page | title"),
      input = el("textarea");
    input.id = "bookmark-lines";
    input.rows = 7;
    input.placeholder = "1 | Introduction\n3 | Findings";
    label.append(input);
    $("options").append(label);
    note(
      "Page numbers refer to the final selected page order. Titles support the PDF Unicode bookmark format.",
    );
  }
  if (tool.id === "blank") {
    field(
      "Maximum dark-pixel coverage (%)",
      "blank-coverage",
      "0.05",
      "number",
    ).step = "0.01";
    note(
      "Pages below this threshold are omitted. A report identifies every removed page; this detects visual emptiness, not hidden data.",
    );
  }
  if (tool.id === "edit") {
    select("Tool", "mark-kind", [
      ["text", "Text / feedback"],
      ["select", "Select / move"],
      ["equation", "Equation"],
      ["score", "Score / number"],
      ["rubric", "Rubric score"],
      ["stamp", "Pinned feedback"],
      ["check", "Check mark"],
      ["cross", "Cross mark"],
      ["pen", "Freehand pen"],
      ["eraser", "Erase pen stroke"],
      ["word-highlight", "Highlight words"],
      ["word-underline", "Underline words"],
      ["rectangle", "Rectangle"],
      ["ellipse", "Ellipse"],
      ["line", "Line"],
      ["arrow", "Arrow"],
      ["highlight", "Highlight"],
      ["image", "Image"],
    ]);
    const textField = field("Text", "annotation-text");
    field("Draw with a finger", "finger-ink", "", "checkbox");
    const straight = markButton("Straight stroke", () => {
      straight.setAttribute("aria-pressed", String(straight.getAttribute("aria-pressed") !== "true"));
    });
    straight.id = "straight-stroke";
    straight.setAttribute("aria-pressed", "false");
    $("options").append(straight);
    const textarea = el("textarea");
    textarea.id = textField.id;
    textarea.value = textField.value;
    textarea.rows = 3;
    textarea.maxLength = 10000;
    textField.replaceWith(textarea);
    const symbols = el("div", "equation-symbols");
    symbols.id = "equation-symbols";
    symbols.setAttribute("aria-label", "Equation symbols");
    for (const symbol of [
      "±",
      "×",
      "÷",
      "≤",
      "≥",
      "≈",
      "√",
      "π",
      "θ",
      "²",
      "³",
      "₁",
      "₂",
    ])
      symbols.append(
        markButton(symbol, () => {
          const input = inlineText?.input || textarea;
          if (input.parentElement.hidden) return;
          input.setRangeText(
            symbol,
            input.selectionStart,
            input.selectionEnd,
            "end",
          );
          input.focus();
          input.dispatchEvent(new Event("input", { bubbles: true }));
        }),
      );
    $("options").append(symbols);
    field("Font size (pt)", "font-size", "18", "number");
    field("Color", "mark-color", "#b51d39", "color");
    field("Width (% of page)", "mark-width", "30", "number").step = "any";
    field("Height (% of page)", "mark-height", "6", "number").step = "any";
    field("Stroke (pt)", "mark-stroke", "2", "number").step = "any";
    field("Image", "annotation-image", "", "file").accept =
      "image/png,image/jpeg";
    addSelectionActions(true);
    const editText = markButton("Edit on page", () =>
      startInlineText(selectedMark),
    );
    editText.id = "edit-text-on-page";
    $("selection-actions").prepend(editText);
    for (const id of ["font-size", "mark-color"])
      $(id).addEventListener("input", layoutInlineText);
    for (const id of ["annotation-text", "font-size", "mark-color", "mark-width", "mark-height", "mark-stroke"]) {
      const control = $(id);
      control.addEventListener("input", () => updateSelectedProperty(control));
      control.addEventListener("change", () => {
        updateSelectedProperty(control);
        liveControl = null;
      });
      control.addEventListener("blur", () => {
        liveControl = null;
        if (selectedMark && control.validationMessage) {
          status(control.validationMessage, true);
          control.setCustomValidity("");
          selectMark(selectedMark);
        }
      });
    }
    renderFeedbackPins();
    note(
      "Drag to draw shapes or highlight. Choose Select / move to edit, resize, duplicate, or delete a mark. Click to type on the page. Double-click text to edit it, or press F2 when text is selected.",
    );
  }
  if (tool.id === "sign") {
    select("Mode", "mark-kind", [
      ["place", "Place signature"],
      ["select", "Select / move"],
    ]);
    note(
      "Draw your signature below, or type your name. Open a page to place it.",
    );
    const canvas = el("canvas", "signature-pad");
    canvas.id = "signature";
    canvas.width = 660;
    canvas.height = 240;
    canvas.setAttribute(
      "aria-label",
      "Draw your signature here, or use the name field below.",
    );
    $("options").append(canvas);
    const clear = el("button", "text-button", "Clear signature");
    clear.addEventListener("click", () => {
      canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
      $("signature-text").value = "";
      signatureDirty = false;
    });
    $("options").append(clear);
    field("Or type your name", "signature-text", "").addEventListener(
      "input",
      (event) => {
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = "#243047";
        ctx.font = "italic 72px Georgia, serif";
        ctx.fillText(event.target.value, 20, 150, 620);
        signatureDirty = !!event.target.value.trim();
      },
    );
    field("Signature width (% of page)", "signature-width", "28", "number");
    setupSignature(canvas);
    addSelectionActions();
  }
  if (tool.id === "watermark") {
    field("Watermark text", "watermark-text", "DRAFT");
    field("Font size (pt)", "watermark-size", "48", "number");
    field("Opacity (%)", "watermark-opacity", "20", "number");
    field("Color", "watermark-color", "#6373c0", "color");
  }
  if (tool.id === "numbers") {
    field("Start at", "number-start", "1", "number");
    field("Prefix", "number-prefix", "");
    select("Position", "number-position", [
      ["bottom", "Bottom center"],
      ["top", "Top center"],
    ]);
  }
  if (tool.id === "images-pdf")
    select("Page size", "image-page", [
      ["fit", "Fit to image"],
      ["a4", "A4 · portrait"],
      ["letter", "US Letter · portrait"],
    ]);
  if (tool.id === "pdf-images") {
    select("Image format", "image-format", [
      ["png", "PNG · lossless"],
      ["jpeg", "JPG · smaller"],
    ]);
    select("Resolution", "image-dpi", [
      ["144", "144 dpi · standard"],
      ["216", "216 dpi · high"],
      ["72", "72 dpi · screen"],
    ]);
  }
  if (tool.id === "crop") {
    select("Apply margins to", "crop-scope", [
      ["all", "All selected pages"],
      ["page", "This page"],
    ]).addEventListener("change", () => {
      showCropSettings();
      if (value("crop-scope") === "page" && !activePage) {
        const first = pages.find((entry) => entry.selected && entry.source.kind === "pdf");
        if (first) openPreview(first);
      }
      renderMarks();
    });
    for (const edge of cropEdges) {
      const label = edge[0].toUpperCase() + edge.slice(1);
      const input = field(
        `${label} trim (pt)`,
        `crop-${edge}`,
        "20",
        "number",
      );
      input.step = "any";
      input.max = 10000;
      input.dataset.sharedTrim = input.value;
      input.addEventListener("input", recordCropMargins);
    }
    const reset = markButton("Reset margins", () => setCropMargins([0, 0, 0, 0]));
    reset.id = "reset-crop";
    $("options").append(reset);
    note(
      "Choose This page to trim pages individually. Pages without individual margins keep their full size. Cropped material remains recoverable.",
    );
  }
  if (tool.id === "redact") {
    select("Mode", "mark-kind", [
      ["redact", "Mark area"],
      ["select", "Select / move"],
    ]);
    field("Area width (% of page)", "redact-width", "35", "number");
    field("Area height (% of page)", "redact-height", "5", "number");
    addSelectionActions();
    const review = el("section", "redaction-review");
    review.id = "redaction-review";
    const total = el("strong");
    total.id = "redaction-count";
    total.setAttribute("role", "status");
    const picker = el("select");
    picker.id = "redaction-pages";
    picker.setAttribute("aria-label", "Marked pages included in export");
    const visit = markButton("Open marked page", () => {
      const entry = pages.find((page) => page.id === picker.value);
      if (entry) openPreview(entry);
    });
    review.append(total, picker, visit);
    $("options").append(review);
    note(
      "Drag around sensitive material or click to place a preset area. Export creates a new image-only PDF at 144 dpi.",
    );
  }
  if (tool.id === "metadata") {
    for (const name of ["Title", "Author", "Subject", "Keywords"])
      field(name, `meta-${name.toLowerCase()}`, "");
    note(
      "Blank fields clear the corresponding value. Works with exactly one PDF; all its pages are kept.",
    );
  }
  if (tool.id === "forms") {
    const fields = el("div");
    fields.id = "form-fields";
    $("options").append(fields);
    renderFormFields();
  }
  if (tool.id === "sanitize") {
    checkbox("Also remove annotations and links", "sanitize-annotations").title =
      "Comments, highlights, stamps and links. Form fields are handled separately.";
    checkbox("Flatten form fields", "sanitize-forms").title =
      "Draw current field values into the page and remove the fillable fields.";
    const found = el("div", "inventory");
    found.id = "hidden-data";
    found.setAttribute("aria-live", "polite");
    $("options").append(found);
    for (const id of ["sanitize-annotations", "sanitize-forms"])
      $(id).addEventListener("change", renderHiddenData);
  }
  if (tool.id === "attachments") {
    select("Action", "attach-mode", [
      ["extract", "Extract all · ZIP"],
      ["attach", "Attach files to the PDF"],
    ]);
    const picker = el("label", "secondary file-button attach-picker"),
      input = el("input");
    picker.id = "attach-picker";
    picker.append(uiIcon("plus"), document.createTextNode("Choose files"));
    input.type = "file";
    input.multiple = true;
    input.id = "attach-files";
    input.addEventListener("change", () => addPendingAttachments(input));
    picker.append(input);
    const list = el("div", "inventory");
    list.id = "attachment-list";
    $("options").append(picker, list);
    $("attach-mode").addEventListener("change", () => {
      renderRunLabel();
      renderAttachments();
    });
  }
  if (tool.id === "extract-images") {
    const found = el("div", "inventory");
    found.id = "image-inventory";
    $("options").append(found);
  }
  if (
    ![
      "images-pdf",
      "word-pdf",
      "forms",
      "metadata",
      "compare",
      "unlock",
      "web",
      "repair",
      "sanitize",
      "attachments",
    ].includes(tool.id)
  )
    field(
      "Select page ranges",
      "page-ranges",
      "",
      "text",
      "e.g. 1, 3-5 (current page order)",
    ).addEventListener("change", applyRange);
  if (["merge", "organize"].includes(tool.id))
    note(
      "Use the arrows under each page to reorder it. Uncheck a page to leave it out, or duplicate it with +.",
    );
  if (tool.id === "flatten")
    note(
      "Exports at 144 dpi. Rasterization can increase file size and removes accessibility tags.",
    );
  if (tool.id === "pdf-word" || tool.id === "word-pdf")
    note(
      "Text-to-PDF uses an embedded Noto Sans font for Latin, Greek, and Cyrillic text. Complex-script shaping and source layout reconstruction are not supported.",
    );
  if (
    sources.length &&
    sources.some((s) => s.kind !== (imageMode ? "image" : "pdf"))
  )
    note(
      "This tool needs a different file type. Clear the workspace to start with new files.",
    );
  restoreSettings(toolSettings.get(tool.id));
  updateCaution();
  if ($("compression"))
    $("compression").addEventListener("change", updateCaution);
  if ($("option-notes")) $("options").append($("option-notes"));
  if ($("mark-kind"))
    $("mark-kind").addEventListener("change", async () => {
      if (inlineText && !(await commitInlineText())) {
        $("mark-kind").value = inlineText.mode;
        return;
      }
      selectMark(null);
      if (tool.id !== "edit") return;
      if (["check", "cross"].includes(value("mark-kind"))) {
        $("mark-width").value = 5;
        $("mark-height").value = 4;
      } else if (
        C.shapeKinds.includes(value("mark-kind")) ||
        value("mark-kind") === "highlight"
      ) {
        $("mark-width").value = 30;
        $("mark-height").value = 6;
      }
    });
  updateEditOptions();
  renderRunLabel();
  renderInventories();
  renderRecipe();
  renderTools();
  updateSummary();
  status(sources.length ? "Ready." : "Add files to start.");
}
function checkbox(label, id) {
  const wrap = el("label", "field check-field"),
    input = el("input");
  input.type = "checkbox";
  input.id = id;
  wrap.append(input, document.createTextNode(label));
  $("options").append(wrap);
  return wrap;
}
function inventory(rows, empty) {
  if (!rows.length) return el("p", "option-note", empty);
  const list = el("ul", "inventory-list");
  for (const [label, count, action] of rows) {
    const item = el("li");
    item.append(el("span", "", label));
    if (count !== undefined && count !== null) item.append(el("b", "", String(count)));
    if (action) item.append(action);
    list.append(item);
  }
  return list;
}
const outlineCache = new WeakMap(),
  attachmentCache = new WeakMap();
function sourceOutline(source) {
  if (!outlineCache.has(source)) {
    let starts = [];
    try {
      starts = source.kind === "pdf" ? T.outlineStarts(source.doc) : [];
    } catch {
      starts = [];
    }
    outlineCache.set(source, starts);
  }
  return outlineCache.get(source);
}
function bookmarkPlan(entries) {
  const starts = sources.flatMap((source) =>
    sourceOutline(source)
      .filter((start) => start.index !== null)
      .map((start) => ({ key: `${source.id}:${start.index}`, title: start.title })),
  );
  return T.bookmarkGroups(
    entries.map((entry) => `${entry.source.id}:${entry.index}`),
    starts,
  );
}
function updateSplitOptions() {
  if (tool.id !== "split" || !$("split-mode")) return;
  const mode = value("split-mode"),
    input = $("split-ranges"),
    hint = input.parentElement.querySelector("small");
  $("group-size").parentElement.hidden = mode !== "groups";
  input.parentElement.hidden = mode !== "ranges";
  // Custom ranges name their own pages, so the selection field has no effect.
  if ($("page-ranges")) $("page-ranges").parentElement.hidden = mode === "ranges";
  let message = "",
    invalid = false;
  if (mode === "ranges" && input.value.trim() && pages.length) {
    try {
      const count = T.parseSplitRanges(input.value, pages.length).length;
      message = `${count} PDF${count === 1 ? "" : "s"}`;
    } catch (error) {
      message = error.message;
      invalid = true;
    }
  }
  hint.textContent = message;
  hint.classList.toggle("error", invalid);
  input.setAttribute("aria-invalid", String(invalid));
  const sections = $("split-sections");
  sections.hidden = mode !== "bookmarks" || !pages.length;
  if (!sections.hidden) {
    try {
      const count = bookmarkPlan(pages.filter((page) => page.selected)).length;
      sections.textContent = `${count} section${count === 1 ? "" : "s"}`;
      sections.classList.remove("error");
    } catch (error) {
      sections.textContent = error.message;
      sections.classList.add("error");
    }
  }
}
let hiddenScan = 0;
async function renderHiddenData() {
  const host = $("hidden-data");
  if (!host) return;
  const scan = ++hiddenScan;
  if (sources.length !== 1 || sources[0].kind !== "pdf") {
    host.replaceChildren(
      el("p", "option-note", sources.length ? "Use exactly one PDF." : ""),
    );
    return;
  }
  if (sources[0].size > 60 * 1024 * 1024) {
    host.replaceChildren(el("p", "option-note", "Findings appear in the report after export."));
    return;
  }
  host.setAttribute("aria-busy", "true");
  try {
    await new Promise((resolve) => setTimeout(resolve));
    const doc = await P.PDFDocument.load(sources[0].bytes.slice(), {
      updateMetadata: false,
    });
    const rows = T.removeHiddenData(doc, {
      annotations: $("sanitize-annotations")?.checked,
      forms: $("sanitize-forms")?.checked,
    });
    if (scan !== hiddenScan || !host.isConnected) return;
    host.replaceChildren(
      el("strong", "inventory-title", "Found"),
      inventory(
        rows.map((row) => [row.label, row.count]),
        "Nothing hidden found.",
      ),
    );
  } catch (error) {
    if (scan === hiddenScan) host.replaceChildren(el("p", "option-note", friendlyError(error)));
  } finally {
    if (scan === hiddenScan) host.setAttribute("aria-busy", "false");
  }
}
function sourceAttachments(source) {
  if (!attachmentCache.has(source)) {
    let list = [];
    try {
      list = source.kind === "pdf" ? T.listAttachments(source.doc) : [];
    } catch {
      list = [];
    }
    attachmentCache.set(source, list);
  }
  return attachmentCache.get(source);
}
let pendingAttachments = [];
async function addPendingAttachments(input) {
  const files = Array.from(input.files || []);
  input.value = "";
  let total = pendingAttachments.reduce((n, file) => n + file.bytes.length, 0);
  for (const file of files) {
    if (total + file.size > 100 * 1024 * 1024) {
      status("Attachments are limited to 100 MB in total.", true);
      break;
    }
    pendingAttachments.push({
      id: crypto.randomUUID(),
      name: T.baseName(file.name),
      type: file.type,
      lastModified: file.lastModified,
      bytes: new Uint8Array(await file.arrayBuffer()),
    });
    total += file.size;
  }
  renderAttachments();
}
function iconButton(icon, label, action) {
  const button = el("button", "icon-button inventory-action");
  button.type = "button";
  button.setAttribute("aria-label", label);
  button.title = label;
  button.append(uiIcon(icon));
  button.addEventListener("click", action);
  return button;
}
function renderAttachments() {
  const host = $("attachment-list");
  if (!host) return;
  const attach = value("attach-mode") === "attach";
  $("attach-picker").hidden = !attach;
  const existing = sources.flatMap((source) =>
    sourceAttachments(source).map((item) => ({ source, item })),
  );
  const rows = existing.map(({ source, item }) => [
    `${item.name}${sources.length > 1 ? ` · ${source.name}` : ""}${item.where === "Document" ? "" : ` · ${item.where}`}`,
    item.size === null ? "" : sizes(item.size),
    iconButton("down", `Download ${item.name}`, () => {
      try {
        downloadFile(
          T.attachmentBytes(item),
          item.name,
          item.mime || "application/octet-stream",
        );
      } catch (error) {
        status(friendlyError(error), true);
      }
    }),
  ]);
  const parts = [
    el("strong", "inventory-title", "In this PDF"),
    inventory(rows, sources.length ? "No embedded files." : "Add a PDF to list its files."),
  ];
  if (attach)
    parts.push(
      el("strong", "inventory-title", "To attach"),
      inventory(
        pendingAttachments.map((file) => [
          file.name,
          sizes(file.bytes.length),
          iconButton("close", `Remove ${file.name}`, () => {
            pendingAttachments = pendingAttachments.filter((item) => item.id !== file.id);
            renderAttachments();
          }),
        ]),
        "No files chosen.",
      ),
    );
  host.replaceChildren(...parts);
}
function imageItems(entries) {
  return entries.map((entry) => ({
    doc: entry.source.doc,
    pageIndex: entry.index,
    pageNumber: pages.indexOf(entry) + 1,
    sourceKey: entry.source.id,
  }));
}
function renderImageInventory() {
  const host = $("image-inventory");
  if (!host) return;
  const entries = pages.filter((page) => page.selected && page.source.kind === "pdf");
  if (!entries.length) {
    host.replaceChildren();
    return;
  }
  try {
    const { images, pages: withImages } = T.imageInventory(imageItems(entries));
    host.replaceChildren(
      inventory(
        [
          ["Images", images],
          ["Pages with images", withImages],
        ],
        "",
      ),
    );
  } catch (error) {
    host.replaceChildren(el("p", "option-note", friendlyError(error)));
  }
}
function renderInventories() {
  updateSplitOptions();
  renderHiddenData();
  renderAttachments();
  renderImageInventory();
}
function applyRange() {
  try {
    const chosen = new Set(C.parseRanges(value("page-ranges"), pages.length));
    rememberPages();
    pages.forEach((p, i) => (p.selected = chosen.has(i)));
    renderPages();
    updateSummary();
  } catch (error) {
    status(error.message, true);
  }
}
function updateSummary() {
  draftRecovery.changed();
  refreshOutputPreview();
  updateSplitOptions();
  renderImageInventory();
  const count = pages.filter((p) => p.selected).length;
  if ($("crop-scope"))
    $("crop-scope").options[0].textContent =
      `All ${count} selected page${count === 1 ? "" : "s"}`;
  refreshRedactionReview();
  $("file-summary").textContent =
    `${sources.length} file${sources.length === 1 ? "" : "s"} · ${sizes(sources.reduce((n, s) => n + s.size, 0))}`;
  $("selection-summary").textContent =
    `${count} of ${pages.length} pages selected`;
  const wholeDocument = [
    "forms",
    "metadata",
    "compare",
    "unlock",
    "web",
    "repair",
    "sanitize",
    "attachments",
  ].includes(tool.id);
  $("export-count").textContent = !pages.length
    ? "Add files"
    : wholeDocument
      ? sources.length === 1
        ? "Whole document"
        : `${sources.length} documents`
      : `${count} page${count === 1 ? "" : "s"} selected`;
  $("run").disabled = busy || count === 0;
  $("document-area").hidden = !sources.length;
  $("dropzone").hidden = !!sources.length;
  $("load-example").hidden =
    !!sources.length || ["images-pdf", "word-pdf", "forms"].includes(tool.id);
  updateWorkflow();
  $("undo-pages").disabled = busy || !pageHistory.length;
}
function newPage(source, index) {
  return {
    id: crypto.randomUUID(),
    source,
    index,
    rotation: 0,
    selected: true,
    marks: [],
  };
}
async function addFiles(fileList) {
  if (busy || !fileList.length) return;
  setBusy(true);
  status("Opening your files…");
  let errors = [];
  for (const file of fileList) {
    let source;
    try {
      if (file.size > 150 * 1024 * 1024)
        throw new Error(
          "Files over 150 MB may exceed browser memory. Choose a smaller file.",
        );
      if (
        sources.reduce((n, s) => n + s.size, 0) + file.size >
        250 * 1024 * 1024
      )
        throw new Error("Workspace limit is 250 MB. Clear some files first.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      source = {
        id: crypto.randomUUID(),
        name: file.name,
        size: file.size,
        bytes,
        kind: "pdf",
      };
      if (tool.id === "images-pdf") {
        if (!/\.(jpe?g|png|webp)$/i.test(file.name))
          throw new Error("Choose a JPG, PNG, or WebP image.");
        const bitmap = await createImageBitmap(file);
        if (bitmap.width * bitmap.height > 40e6) {
          bitmap.close();
          throw new Error("Image exceeds 40 megapixels. Resize it first.");
        }
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext("2d").drawImage(bitmap, 0, 0);
        bitmap.close();
        source.data = canvas.toDataURL("image/png");
        source.width = canvas.width;
        source.height = canvas.height;
        source.kind = "image";
        if (taskController.signal.aborted)
          throw new DOMException("Processing cancelled.", "AbortError");
        sources.push(source);
        pages.push(newPage(source, 0));
      } else {
        if (tool.id === "word-pdf") {
          if (/\.docx$/i.test(file.name)) {
            // Only inflate document.xml, and reject archives with excessive declared output.
            let declaredSize = 0;
            const entries = fflate.unzipSync(bytes, {
              filter: (entry) => {
                declaredSize += entry.originalSize || 0;
                if (declaredSize > 50 * 1024 * 1024)
                  throw new Error("DOCX expanded size exceeds 50 MB.");
                return entry.name === "word/document.xml";
              },
            });
            if (!entries["word/document.xml"])
              throw new Error("This is not a supported DOCX document.");
            const xml = new DOMParser().parseFromString(
              new TextDecoder().decode(entries["word/document.xml"]),
              "application/xml",
            );
            if (xml.querySelector("parsererror"))
              throw new Error("The DOCX document XML is invalid.");
            const ns =
              "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
            const text = Array.from(xml.getElementsByTagNameNS(ns, "p"))
              .map((p) =>
                Array.from(p.getElementsByTagNameNS(ns, "t"))
                  .map((t) => t.textContent)
                  .join(""),
              )
              .join("\n");
            source.bytes = await (await C.textPdf(text)).save();
          } else if (/\.txt$/i.test(file.name))
            source.bytes = await (
              await C.textPdf(
                new TextDecoder("utf-8", { fatal: true }).decode(bytes),
              )
            ).save();
          else throw new Error("Choose a DOCX or UTF-8 TXT file.");
        } else if (
          !/\.pdf$/i.test(file.name) &&
          file.type !== "application/pdf"
        )
          throw new Error("Choose a PDF document for this tool.");
        if (tool.id === "unlock")
          source.bytes = await Premium.qpdf(
            source.bytes,
            { mode: "unlock", password: value("unlock-password") },
            taskController.signal,
          );
        if (tool.id === "repair")
          source.bytes = await Premium.recover(
            source.bytes,
            taskController.signal,
          );
        source.doc = await P.PDFDocument.load(source.bytes.slice());
        source.viewer = await pdfjs.getDocument({
          data: source.bytes.slice(),
          cMapUrl: "../../pdfjs/web/cmaps/",
          cMapPacked: true,
          standardFontDataUrl: "../../pdfjs/web/standard_fonts/",
          wasmUrl: "../../pdfjs/web/wasm/",
          isEvalSupported: false,
        }).promise;
        if (taskController.signal.aborted)
          throw new DOMException("Processing cancelled.", "AbortError");
        sources.push(source);
        for (let i = 0; i < source.doc.getPageCount(); i++)
          pages.push(newPage(source, i));
      }
    } catch (error) {
      if (source?.viewer && !sources.includes(source))
        await source.viewer.destroy();
      errors.push(`${file.name}: ${friendlyError(error)}`);
      if (taskController.signal.aborted) break;
    }
  }
  $("file-input").value = "";
  pageWindow = 0;
  closePreview();
  pageHistory = [];
  $("undo-pages").disabled = true;
  setBusy(false);
  renderFiles();
  renderPages();
  if (tool.id === "forms") renderFormFields();
  renderHiddenData();
  renderAttachments();
  if (sources.length && value("output-name") === "studio-document")
    $("output-name").value = C.safeName(
      sources[0].name.replace(/\.[^.]+$/, "") + "-studio",
    );
  status(errors.length ? errors.join(" ") : "Ready.", !!errors.length);
}
function friendlyError(error) {
  if (error.name === "AbortError")
    return "Processing cancelled. Your original files are unchanged.";
  if (
    /EncryptedPDFError|is encrypted|password.protected/i.test(
      `${error.name} ${error.message}`,
    )
  )
    return "This PDF is encrypted. Choose Unlock PDF, enter its password, then add the file again.";
  if (/WinAnsi|encode/i.test(error.message))
    return "This text includes characters the export font cannot represent. Choose supported text or remove those characters.";
  return (
    error.message || "The file could not be processed. Try another document."
  );
}
function setBusy(state) {
  if (state) taskController = new AbortController();
  busy = state;
  $("progress").hidden = !state;
  if (state) $("progress").removeAttribute("value");
  $("processing").hidden = !state;
  $("run").classList.toggle("working", state);
  $("run").replaceChildren(
    document.createTextNode(state ? "Processing…" : actionLabel()),
    uiIcon("right"),
  );
  if (state) {
    $("processing-label").textContent = sources.length
      ? "Processing…"
      : "Opening files…";
    const curtain = el("div", "busy-curtain");
    curtain.id = "busy-curtain";
    const inner = el("div");
    inner.append(
      el("span", "spinner"),
      el("strong", "", "Opening files…"),
      el("small", "", "On your device."),
    );
    curtain.append(inner);
    $("dropzone").append(curtain);
  } else $("busy-curtain")?.remove();
  document
    .querySelectorAll(
      "#options input,#options select,#options textarea,#options button,#grading-tools input,#grading-tools button,#rubric-panel input,#rubric-panel button,#page-tools button,#redo-mark,#output-name,#add-files,#clear,#select-all,#select-none,#file-input,#prev-pages,#next-pages,#undo-mark,#undo-pages,#load-example,#close-preview,.file-row button,.page-card button,.page-card input",
    )
    .forEach((input) => {
      if (state) {
        disabledBeforeBusy.set(input, input.disabled);
        input.disabled = true;
      } else input.disabled = disabledBeforeBusy.get(input) || false;
    });
  if (!state) disabledBeforeBusy.clear();
  $("undo-pages").disabled = state || !pageHistory.length;
  document
    .querySelectorAll(
      "#save-project,#open-project,#save-preset,#presets,#delete-preset,#search-pages,#reverse-pages,#odd-pages,#even-pages,#continue-result,#next-recipe",
    )
    .forEach((input) => (input.disabled = state));
  $("cancel-task").hidden = !state;
  $("run").disabled = state || !pages.some((p) => p.selected);
  $("workspace").setAttribute("aria-busy", String(state));
  if (!state && activePage) renderMarks();
  if (!state) draftRecovery.changed();
}
function renderFiles() {
  $("file-list").replaceChildren();
  sources.forEach((source, index) => {
    const row = el("div", "file-row"),
      name = el("span", "file-name", source.name);
    name.title = source.name;
    row.append(
      el("span", "", String(index + 1).padStart(2, "0")),
      name,
      el("span", "file-size", sizes(source.size)),
    );
    for (const [label, delta] of [
      ["↑", -1],
      ["↓", 1],
    ]) {
      const button = el("button", "secondary", label);
      button.setAttribute(
        "aria-label",
        `Move ${source.name} ${delta < 0 ? "up" : "down"}`,
      );
      button.disabled = index + delta < 0 || index + delta >= sources.length;
      button.addEventListener("click", () => {
        rememberPages();
        [sources[index], sources[index + delta]] = [
          sources[index + delta],
          sources[index],
        ];
        // Moving a file deliberately regroups its pages in the new file order.
        pages = sources.flatMap((s) => pages.filter((p) => p.source === s));
        closePreview();
        renderFiles();
        renderPages();
        updateSummary();
      });
      row.append(button);
    }
    const remove = el("button", "text-button", "×");
    remove.setAttribute("aria-label", `Remove ${source.name}`);
    remove.addEventListener("click", async () => {
      sources = sources.filter((s) => s !== source);
      pages = pages.filter((p) => p.source !== source);
      pageHistory = [];
      thumbnailCache.clear();
      await source.viewer?.destroy();
      closePreview();
      renderFiles();
      renderPages();
      updateSummary();
      if (tool.id === "forms") renderFormFields();
      renderHiddenData();
      renderAttachments();
    });
    row.append(remove);
    $("file-list").append(row);
  });
  updateSummary();
}
async function renderedPage(entry, dpi = 72) {
  const page = await entry.source.viewer.getPage(entry.index + 1);
  let scale = dpi / 72;
  const base = page.getViewport({
    scale: 1,
    rotation: (((page.rotate + entry.rotation) % 360) + 360) % 360,
  });
  if (base.width * base.height * scale * scale > 24e6)
    scale = Math.sqrt(24e6 / (base.width * base.height));
  const viewport = page.getViewport({
    scale,
    rotation: (((page.rotate + entry.rotation) % 360) + 360) % 360,
  });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({
    canvasContext: canvas.getContext("2d"),
    viewport,
    background: "rgb(255,255,255)",
  }).promise;
  return { canvas, viewport };
}
async function pageThumbnail(entry) {
  const key = `${entry.source.id}:${entry.index}:${entry.rotation}`;
  let data = thumbnailCache.get(key);
  if (!data) {
    const { canvas } = await renderedPage(entry, 20);
    data = canvas.toDataURL("image/png");
    if (thumbnailCache.size > 96) thumbnailCache.clear();
    thumbnailCache.set(key, data);
    canvas.width = canvas.height = 1;
  }
  return data;
}
async function renderPages() {
  const version = ++renderVersion;
  $("pages").replaceChildren();
  pageWindow = Math.min(
    pageWindow,
    Math.max(0, Math.ceil(pages.length / 24) - 1),
  );
  const start = pageWindow * 24,
    end = Math.min(start + 24, pages.length);
  $("page-window").textContent = pages.length
    ? `${start + 1}–${end} of ${pages.length}`
    : "No pages";
  $("prev-pages").disabled = pageWindow === 0;
  $("next-pages").disabled = end >= pages.length;
  const tasks = [];
  for (let index = start; index < end; index++) {
    const entry = pages[index],
      card = el("div", `page-card${entry === activePage ? " active" : ""}`),
      preview = el("button", "page-preview");
    preview.setAttribute(
      "aria-label",
      `Open page ${index + 1} from ${entry.source.name}`,
    );
    card.dataset.pageId = entry.id;
    preview.draggable = true;
    preview.title = "Drag to reorder · Click to preview";
    preview.addEventListener("dragstart", (event) => {
      if (busy) {
        event.preventDefault();
        return;
      }
      draggedPageId = entry.id;
      event.dataTransfer.setData("text/plain", entry.id);
      event.dataTransfer.effectAllowed = "move";
      card.classList.add("is-dragging");
    });
    preview.addEventListener("dragend", () => {
      draggedPageId = null;
      document
        .querySelectorAll(".is-dragging,.drop-target")
        .forEach((node) => node.classList.remove("is-dragging", "drop-target"));
      $("dropzone").classList.remove("dragging");
    });
    card.addEventListener("dragover", (event) => {
      if (!draggedPageId || busy) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      card.classList.add("drop-target");
    });
    card.addEventListener("dragleave", (event) => {
      if (!card.contains(event.relatedTarget))
        card.classList.remove("drop-target");
    });
    card.addEventListener("drop", (event) => {
      if (!draggedPageId || busy) return;
      event.preventDefault();
      event.stopPropagation();
      const from = pages.findIndex((page) => page.id === draggedPageId),
        to = pages.indexOf(entry);
      draggedPageId = null;
      $("dropzone").classList.remove("dragging");
      if (from < 0 || from === to) {
        card.classList.remove("drop-target");
        return;
      }
      rememberPages();
      const [moved] = pages.splice(from, 1);
      pages.splice(to, 0, moved);
      closePreview();
      renderPages();
      updateSummary();
      status("Page moved.");
    });
    preview.addEventListener("click", () => openPreview(entry));
    card.append(preview);
    const label = el("label", "page-label"),
      checkbox = el("input");
    checkbox.type = "checkbox";
    checkbox.checked = entry.selected;
    checkbox.setAttribute("aria-label", `Include page ${index + 1}`);
    checkbox.addEventListener("change", () => {
      rememberPages();
      entry.selected = checkbox.checked;
      if ($("page-ranges")) $("page-ranges").value = "";
      updateSummary();
    });
    label.append(
      checkbox,
      el(
        "span",
        "",
        pageLabel(entry, index),
      ),
    );
    card.append(label);
    const actions = el("div", "page-actions");
    const more = el("button", "page-actions-toggle", "More actions");
    more.type = "button";
    more.setAttribute("aria-label", `More actions for page ${index + 1}`);
    more.setAttribute("aria-expanded", "false");
    more.addEventListener("click", () => {
      const expanded = actions.classList.toggle("expanded");
      more.setAttribute("aria-expanded", String(expanded));
    });
    actions.append(more);
    for (const [symbol, title, action] of [
      [
        "←",
        "Move page left",
        () => {
          if (index > 0)
            [pages[index - 1], pages[index]] = [pages[index], pages[index - 1]];
        },
      ],
      [
        "↻",
        "Rotate page 90 degrees",
        () => {
          turnPage(entry, true);
          status("Page and annotations rotated.");
        },
      ],
      [
        "+",
        "Duplicate page",
        () =>
          pages.splice(index + 1, 0, {
            ...entry,
            id: crypto.randomUUID(),
            marks: entry.marks.map((m) => ({ ...m })),
          }),
      ],
      [
        "→",
        "Move page right",
        () => {
          if (index < pages.length - 1)
            [pages[index + 1], pages[index]] = [pages[index], pages[index + 1]];
        },
      ],
    ]) {
      const button = el("button");
      button.append(
        uiIcon(
          { "←": "left", "→": "right", "↻": "rotate", "+": "copy" }[symbol],
        ),
      );
      button.setAttribute("aria-label", `${title} (${index + 1})`);
      button.className = symbol === "↻" ? "page-rotate" : "page-secondary";
      button.append(el("span", "page-action-label", symbol === "↻" ? "Rotate" : title));
      button.title = title;
      button.addEventListener("click", async () => {
        if (inlineText && !(await commitInlineText())) return;
        const rotating = symbol === "↻";
        rememberPages(rotating ? entry : null);
        action();
        if (rotating && activePage === entry) openPreview(entry);
        else closePreview();
        renderPages();
        updateSummary();
      });
      actions.append(button);
    }
    card.append(actions);
    $("pages").append(card);
    tasks.push({ entry, preview });
  }
  // Sequential thumbnail rendering bounds memory usage for large documents.
  for (const { entry, preview } of tasks) {
    if (version !== renderVersion) return;
    try {
      if (entry.source.kind === "image") {
        const image = el("img", "image-thumb");
        image.draggable = false;
        image.src = entry.source.data;
        image.alt = entry.source.name;
        image.style.transform = `rotate(${entry.rotation}deg)`;
        preview.append(image);
      } else {
        const data = await pageThumbnail(entry);
        if (version !== renderVersion) return;
        const image = el("img", "image-thumb");
        image.draggable = false;
        image.src = data;
        image.alt = `Page ${entry.index + 1}`;
        preview.append(image);
      }
    } catch (error) {
      preview.textContent = "Preview unavailable";
      preview.title = friendlyError(error);
    }
  }
}
function closePreview() {
  draftRecovery.changed();
  showWords(null);
  ++previewVersion;
  clearInlineText();
  lastTextClick = null;
  $("tool-options").append($("options"));
  $("annotation-inspector").hidden = true;
  $("redo-mark").hidden = true;
  $("marks").classList.remove("selecting", "placing-text");
  $("marks").setAttribute(
    "aria-label",
    "Place annotation: use arrow keys to position, then press Enter",
  );
  selectedMark = gesture = draftMark = null;
  activePage = null;
  previewFont = null;
  liveControl = null;
  showCropSettings();
  previewViewport = null;
  $("editor").hidden = true;
  $("marks").replaceChildren();
  document
    .querySelectorAll(".page-card.active")
    .forEach((card) => card.classList.remove("active"));
}
function setPreviewZoom(next) {
  draftRecovery.changed();
  previewZoom = Math.min(3, Math.max(1, next));
  const stage = $("preview-stage"),
    base = Math.min(stage.parentElement.clientWidth - 16, 600);
  stage.style.width = previewZoom === 1 ? "" : `${base * previewZoom}px`;
  stage.classList.toggle("zoomed", previewZoom > 1);
  $("zoom-level").textContent =
    previewZoom === 1 ? "Fit" : `${Math.round(previewZoom * 100)}%`;
  $("zoom-out").disabled = previewZoom === 1;
  $("zoom-in").disabled = previewZoom === 3;
  renderMarks();
}
async function openPreview(entry) {
  if (busy || entry.source.kind !== "pdf") return;
  if (inlineText && !(await commitInlineText())) return;
  const zoom = activePage ? previewZoom : 1;
  lastTextClick = null;
  const version = ++previewVersion;
  selectedMark = gesture = draftMark = null;
  activePage = entry;
  if (tool.id === "edit" && value("mark-kind") === "rubric" && activeQuestion?.page !== entry.index) {
    activeQuestion = null;
    $("mark-kind").value = "text";
  }
  showWords(null);
  showCropSettings();
  previewViewport = null;
  document
    .querySelectorAll(".page-card")
    .forEach((card) =>
      card.classList.toggle("active", card.dataset.pageId === entry.id),
    );
  try {
    let font = null;
    if (tool.id === "edit" || entry.marks.some(mark => mark.boxWidth)) {
      if (!editorFonts.has(entry.source.doc))
        editorFonts.set(entry.source.doc, C.fontFor(entry.source.doc));
      try {
        font = await editorFonts.get(entry.source.doc);
      } catch (error) {
        editorFonts.delete(entry.source.doc);
        throw error;
      }
    }
    const { canvas, viewport } = await renderedPage(entry, 100);
    if (version !== previewVersion) {
      canvas.width = canvas.height = 1;
      return;
    }
    previewViewport = viewport;
    previewFont = font;
    $("preview").width = canvas.width;
    $("preview").height = canvas.height;
    $("preview").getContext("2d").drawImage(canvas, 0, 0);
    canvas.width = canvas.height = 1;
    $("editor").hidden = false;
    const editing = tool.id === "edit";
    const hasSettings = pageTools.includes(tool.id);
    const cropping = tool.id === "crop";
    $("annotation-inspector").hidden = !hasSettings;
    $("undo-mark").hidden = cropping;
    $("redo-mark").hidden = !hasSettings || cropping;
    $("previous-edit-page").hidden = $("next-edit-page").hidden = !hasSettings;
    $("previous-edit-page").disabled = pages.indexOf(entry) === 0;
    $("next-edit-page").disabled = pages.indexOf(entry) === pages.length - 1;
    if (hasSettings) $("annotation-inspector").append($("options"));
    renderQuickPageTools();
    updateEditOptions();
    $("editor-label").textContent =
      `Page ${pages.indexOf(entry) + 1} · ${entry.source.name}`;
    if (!editing) $("editor-help").textContent = {
          crop: "Drag around the area to keep, adjust its corner handles, or enter exact margins.",
          redact:
            "Drag to mark sensitive areas, or choose Select / move to adjust them.",
          sign: "Click to place your signature, or choose Select / move to adjust it.",
        }[tool.id] || "Page Up / Down to browse.";
    $("marks").tabIndex = ["edit", "sign", "redact"].includes(tool.id) ? 0 : -1;
    setPreviewZoom(zoom);
    $("editor").scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (error) {
    status(friendlyError(error), true);
  }
}
function renderMarks() {
  $("marks").replaceChildren();
  if (!gesture && !busy) refreshRubric();
  if (!gesture) refreshRedactionReview();
  if (!activePage || !previewViewport) return;
  $("redo-mark").disabled =
    busy || !!inlineText || !markHistory.get(activePage)?.redo.length;
  $("undo-mark").disabled =
    busy ||
    !!inlineText ||
    !(
      markHistory.get(activePage)?.undo.length ||
      (!markHistory.has(activePage) && activePage.marks.length)
    );
  if (tool.id === "crop") renderCropOverlay();
  for (const [axis, at] of Object.entries(gesture?.guides || {})) {
    const guide = el("span", `margin-guide ${axis}`);
    guide.style[axis === "x" ? "left" : "top"] = `${at * 100}%`;
    $("marks").append(guide);
  }
  layoutInlineText();
  const renderedWidth = $("preview-stage").getBoundingClientRect().width;
  const marks = activePage.marks.map((mark) =>
    mark === gesture?.mark && draftMark ? draftMark : mark,
  );
  if (draftMark && !gesture?.mark && draftMark.kind !== "crop")
    marks.push(draftMark);
  for (const [index, mark] of marks.entries()) {
    const node = el("span", "mark");
    if (mark.kind === "text-box") node.classList.add("draft-text-box");
    if (canSelectMark(mark)) node.dataset.markIndex = index;
    node.classList.toggle(
      "selected",
      mark === selectedMark || (mark === draftMark && !!gesture?.mark),
    );
    node.style.left = `${mark.left * 100}%`;
    node.style.top = `${mark.top * 100}%`;
    node.style.width = `${mark.w * 100}%`;
    node.style.height = `${mark.h * 100}%`;
    let content = node;
    const turn = markTurn(mark, previewViewport);
    if (turn && !["highlight", "redact"].includes(mark.kind)) {
      content = el("span");
      const scale = renderedWidth / previewViewport.width;
      Object.assign(content.style, {
        position: "absolute",
        width: `${mark.width * previewViewport.scale * scale}px`,
        height: `${mark.height * previewViewport.scale * scale}px`,
        left: turn === 90 || turn === 180 ? "100%" : "0",
        top: turn === 180 || turn === 270 ? "100%" : "0",
        transformOrigin: "top left",
        transform: `rotate(${turn}deg)`,
      });
      node.append(content);
    }
    if (mark.kind === "text") {
      if (inlineText?.original === mark) continue;
      node.classList.add("mark-text");
      node.title =
        tool.id === "edit" ? "Drag to move. Double-click to edit." : "";
      content.textContent = mark.boxWidth ? wrappedMarkText(mark) : mark.text;
      if (mark.boxWidth) content.style.whiteSpace = "pre";
      node.style.color = mark.color;
      node.style.fontSize = `${(mark.size * previewViewport.scale * renderedWidth) / previewViewport.width}px`;
    } else if (C.shapeKinds.includes(mark.kind)) {
      const ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns, "svg");
      svg.classList.add("mark-shape");
      svg.setAttribute("viewBox", `0 0 ${mark.width} ${mark.height}`);
      svg.setAttribute("preserveAspectRatio", "none");
      for (const points of C.shapePaths(mark)) {
        const line = document.createElementNS(ns, "polyline");
        line.setAttribute(
          "points",
          points
            .map(([x, y]) => `${x * mark.width},${y * mark.height}`)
            .join(" "),
        );
        line.setAttribute("fill", "none");
        line.setAttribute("stroke", mark.color);
        line.setAttribute("stroke-width", mark.stroke);
        line.setAttribute("stroke-linecap", "round");
        line.setAttribute("stroke-linejoin", "round");
        svg.append(line);
      }
      content.append(svg);
    } else if (mark.kind === "signature" || mark.kind === "image") {
      const image = el("img");
      image.src = mark.data;
      image.alt = "";
      content.append(image);
    } else if (mark.kind !== "text-box")
      node.style.background =
        mark.kind === "redact" ? "#000" : `${mark.color}4d`;
    if (mark.kind === "text" && mark === selectedMark && !gesture && tool.id === "edit") {
      const sides = turn % 180 ? ["top", "bottom"] : ["left", "right"];
      node.append(...sides.map(resizeGrip));
    } else if (selectingMark() && mark === selectedMark && !gesture)
      node.append(resizeGrip());
    $("marks").append(node);
  }
}
function cropMargins() {
  return cropEdges.map((edge) => number(`crop-${edge}`, 0, 10000));
}
function showCropSettings() {
  const scope = $("crop-scope");
  if (!scope) return;
  const individual = scope.value === "page";
  cropEdges.forEach((edge, index) => {
    const input = $(`crop-${edge}`);
    input.value = individual ? (activePage?.cropTrim?.[index] ?? 0) : input.dataset.sharedTrim;
    input.disabled = individual && !activePage;
  });
  $("reset-crop").disabled = individual && !activePage;
}
function recordCropMargins() {
  const inputs = cropEdges.map((edge) => $(`crop-${edge}`));
  if (value("crop-scope") === "all")
    inputs.forEach((input) => (input.dataset.sharedTrim = input.value));
  else if (activePage && inputs.every((input) => input.validity.valid))
    activePage.cropTrim = cropMargins();
  renderMarks();
}
function refreshRedactionReview() {
  const review = $("redaction-review");
  if (!review) return;
  const marked = [];
  let total = 0;
  pages.forEach((page, index) => {
    if (!page.selected) return;
    const count = page.marks.filter((mark) => mark.kind === "redact").length;
    if (count) {
      marked.push([page.id, index + 1, count]);
      total += count;
    }
  });
  const key = JSON.stringify(marked);
  const picker = $("redaction-pages");
  if (review.dataset.list !== key) {
    review.dataset.list = key;
    const previous = picker.value;
    picker.replaceChildren();
    for (const [id, index, count] of marked)
      picker.add(new Option(`Page ${index} · ${count} region${count === 1 ? "" : "s"}`, id));
    if (marked.some(([id]) => id === previous)) picker.value = previous;
    $("redaction-count").textContent =
      `${total} region${total === 1 ? "" : "s"} on ${marked.length} selected page${marked.length === 1 ? "" : "s"}`;
    picker.hidden = review.querySelector("button").hidden = !total;
  }
  if (review.dataset.active !== (activePage?.id || "")) {
    review.dataset.active = activePage?.id || "";
    if (marked.some(([id]) => id === activePage?.id)) picker.value = activePage.id;
  }
}
function setCropMargins(values) {
  cropEdges.forEach((edge, index) => {
    $(`crop-${edge}`).value = +Math.max(0, values[index]).toFixed(2);
  });
  recordCropMargins();
}
function activeCropBox() {
  return activePage.source.doc.getPage(activePage.index).getCropBox();
}
function pdfBounds({ left, top, w, h }) {
  const viewport = previewViewport;
  const [x1, y1] = viewport.convertToPdfPoint(
    left * viewport.width,
    top * viewport.height,
  );
  const [x2, y2] = viewport.convertToPdfPoint(
    (left + w) * viewport.width,
    (top + h) * viewport.height,
  );
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  };
}
function resizeGrip(corner = "end") {
  const grip = el("span", "resize-grip");
  grip.dataset.resize = corner;
  grip.setAttribute("aria-hidden", "true");
  return grip;
}
function visibleCropArea() {
  const box = activeCropBox();
  try {
    const [top, right, bottom, left] = cropMargins();
    if (left + right >= box.width || top + bottom >= box.height) return;
    const v = previewViewport;
    const [x1, y1] = v.convertToViewportPoint(box.x + left, box.y + bottom);
    const [x2, y2] = v.convertToViewportPoint(
      box.x + box.width - right,
      box.y + box.height - top,
    );
    return {
      left: Math.min(x1, x2) / v.width,
      top: Math.min(y1, y2) / v.height,
      w: Math.abs(x2 - x1) / v.width,
      h: Math.abs(y2 - y1) / v.height,
    };
  } catch {
    return;
  }
}
function renderCropOverlay() {
  const area = draftMark || visibleCropArea();
  if (!area) return;
  const overlay = el("span", "crop-guide");
  overlay.style.left = `${area.left * 100}%`;
  overlay.style.top = `${area.top * 100}%`;
  overlay.style.width = `${area.w * 100}%`;
  overlay.style.height = `${area.h * 100}%`;
  if (!gesture) overlay.append(resizeGrip("start"), resizeGrip());
  $("marks").append(overlay);
}
function markTurn(mark, viewport) {
  return (viewport.rotation - (mark.angle ?? viewport.rotation) + 360) % 360;
}
function markGeometry(mark, viewport = previewViewport) {
  const { kind, left, top } = mark;
  const w = Math.min(mark.w, 1 - left);
  const h = Math.min(mark.h, 1 - top);
  const turn = kind === "highlight" ? 0 : markTurn(mark, viewport);
  // The annotation's local bottom-left corner moves around the visible box.
  const [x, y] = viewport.convertToPdfPoint(
    (left + (turn === 180 || turn === 270 ? w : 0)) * viewport.width,
    (top + (turn === 0 || turn === 270 ? h : 0)) * viewport.height,
  );
  const boxWidth = (w * viewport.width) / viewport.scale;
  const boxHeight = (h * viewport.height) / viewport.scale;
  const result = {
    ...mark,
    w,
    h,
    x,
    y,
    width: turn % 180 ? boxHeight : boxWidth,
    height: turn % 180 ? boxWidth : boxHeight,
    angle: mark.angle ?? viewport.rotation,
  };
  if (kind === "highlight") {
    const [bx, by] = viewport.convertToPdfPoint(
      (left + w) * viewport.width,
      top * viewport.height,
    );
    Object.assign(result, {
      x: Math.min(x, bx),
      y: Math.min(y, by),
      width: Math.abs(x - bx),
      height: Math.abs(y - by),
    });
  }
  return result;
}
function pointerPoint(event) {
  const rect = $("marks").getBoundingClientRect();
  return [
    Math.max(0, Math.min(0.999, (event.clientX - rect.left) / rect.width)),
    Math.max(0, Math.min(0.999, (event.clientY - rect.top) / rect.height)),
  ];
}
const wrappedMarks = new WeakMap();
function wrappedMarkText(mark) {
  if (!wrappedMarks.has(mark))
    wrappedMarks.set(mark, C.annotationLines(mark, previewFont).join("\n"));
  return wrappedMarks.get(mark);
}
function sizeTextMark(mark, viewport) {
  const lines = C.annotationLines(mark, previewFont);
  const textWidth = mark.boxWidth || Math.max(
    ...lines.map(line => previewFont.widthOfTextAtSize(line, mark.size)),
  );
  const textHeight = lines.length * mark.size * 1.2;
  const sideways = markTurn(mark, viewport) % 180 !== 0;
  mark.w = ((sideways ? textHeight : textWidth) * viewport.scale) / viewport.width;
  mark.h = ((sideways ? textWidth : textHeight) * viewport.scale) / viewport.height;
  if (mark.boxWidth && (mark.w > 1.000001 || mark.h > 1.000001)) return false;
  mark.left = Math.min(mark.left, Math.max(0, 1 - mark.w));
  mark.top = Math.min(mark.top, Math.max(0, 1 - mark.h));
  return true;
}
function editMarkProperties(
  mark,
  viewport,
  text = $("annotation-text")?.value,
) {
  if (!["image", "signature", "redact"].includes(mark.kind))
    mark.color = value("mark-color");
  if (mark.kind === "text") {
    mark.size = number("font-size", 1, 200);
    mark.text = text.replace(/\r/g, "").replace(/\t/g, "    ");
    if (mark.rubricId) {
      const question = rubric.find(q => q.id === mark.rubricId);
      mark.text = `${scoreValue(mark.text, question)} / ${question.max}`;
    }
    if (!mark.text.trim()) throw new Error("Enter the text to add first.");
    C.assertTextSupported(mark.text, previewFont);
    if (!sizeTextMark(mark, viewport))
      throw new Error("Widen the text box, shorten the text, or reduce its font size to fit this page.");
  } else {
    mark.w = number("mark-width", 0.1, 100) / 100;
    mark.h = number("mark-height", 0.1, 100) / 100;
  }
  if (C.shapeKinds.includes(mark.kind))
    mark.stroke = number("mark-stroke", 0.25, 30);
  return markGeometry(mark, viewport);
}
function updateSelectedProperty(control) {
  if (!selectedMark || !previewViewport || busy || inlineText) return;
  const props = {
    "annotation-text": "text", "font-size": "size", "mark-color": "color",
    "mark-width": "w", "mark-height": "h", "mark-stroke": "stroke",
  };
  const prop = props[control.id];
  let next = control.type === "number" ? control.valueAsNumber : control.value;
  if (prop === "w" || prop === "h") next /= 100;
  control.setCustomValidity("");
  if (selectedMark[prop] === next) return;
  try {
    let mark = { ...selectedMark };
    if (prop === "color") mark.color = next;
    else if (prop === "size" || prop === "text") {
      mark = editMarkProperties(mark, previewViewport);
    } else {
      mark[prop] = prop === "stroke"
        ? number(control.id, 0.25, 30)
        : number(control.id, 0.1, 100) / 100;
      mark.left = Math.min(mark.left, 1 - mark.w);
      mark.top = Math.min(mark.top, 1 - mark.h);
      mark = markGeometry(mark);
    }
    if (liveControl !== control) saveMarkChange(activePage);
    liveControl = control;
    activePage.marks[activePage.marks.indexOf(selectedMark)] = mark;
    selectedMark = mark;
    renderMarks();
  } catch (error) {
    control.setCustomValidity(friendlyError(error));
  }
}
function layoutInlineText() {
  if (!inlineText || !previewViewport) return;
  const { input, panel, mark } = inlineText;
  const width = $("preview-stage").clientWidth;
  const scale = (previewViewport.scale * width) / previewViewport.width;
  const size = Number($("font-size").value);
  input.style.fontSize = `${Math.max(12, (size > 0 && size <= 200 ? size : mark.size) * scale)}px`;
  input.style.color = $("mark-color").value;
  const context = $("preview").getContext("2d");
  context.save();
  context.font = `${input.style.fontSize} StudioDocument, Arial, sans-serif`;
  const textWidth = Math.max(
    ...input.value.split("\n").map((line) => context.measureText(line).width),
  );
  context.restore();
  const inputWidth = mark.boxWidth ? mark.boxWidth * scale + 10 : Math.max(164, textWidth + 16, mark.w * width);
  input.style.width = `${Math.min(width - 8, inputWidth)}px`;
  const left = Math.max(
    0,
    Math.min(mark.left * width, width - panel.offsetWidth),
  );
  panel.style.left = `${left}px`;
  input.style.height = "auto";
  input.style.height = `${input.scrollHeight + 2}px`;
  panel.style.top = `${Math.max(0, Math.min(mark.top * $("preview-stage").clientHeight, $("preview-stage").clientHeight - panel.offsetHeight))}px`;
}
function clearInlineText() {
  const draft = inlineText;
  inlineText = null;
  draft?.panel.remove();
}
function startInlineText(original, point, boxWidth) {
  if (tool.id !== "edit" || !previewViewport || busy || inlineText) return;
  const scoring = !original && value("mark-kind") === "rubric";
  if (scoring) {
    if (activeQuestion?.page !== activePage.index) {
      $("rubric-panel").open = true;
      status("Add or select a question in the rubric for this page.");
      return;
    }
    const prior = activePage.marks.find(mark => mark.rubricId === activeQuestion.id);
    if (prior) return startInlineText(prior);
  }
  const [left, top] = point || [original.left, original.top];
  if (selectedMark !== original) selectMark(original || null);
  const mark = original || {
    kind: "text",
    left,
    top,
    w: 0,
    size: 18,
    data: null,
    boxWidth,
    ...(scoring && {rubricId: activeQuestion.id}),
  };
  const panel = el("div", "inline-text");
  const input = el("textarea");
  input.id = "inline-annotation-text";
  input.setAttribute("aria-label", "Text annotation on page");
  input.rows = 1;
  input.wrap = mark.boxWidth ? "soft" : "off";
  input.maxLength = 10000;
  input.value = original?.text || "";
  input.placeholder =
    { equation: "Type an equation", score: "Type a score" }[
      value("mark-kind")
    ] || "Type here";
  if (mark.rubricId) {
    const question = rubric.find(q => q.id === mark.rubricId);
    input.placeholder = `${question.name} · 0–${question.max}`;
    input.setAttribute("aria-label", `Score for ${question.name} out of ${question.max}`);
  }
  const actions = el("div", "inline-text-actions");
  const error = el("small", "inline-text-error");
  error.setAttribute("role", "alert");
  error.hidden = true;
  actions.append(
    markButton("Done", () => commitInlineText(true)),
    markButton("Cancel", cancelInlineText),
  );
  panel.append(input, actions, error);
  $("preview-stage").append(panel);
  inlineText = {
    panel,
    input,
    mark,
    original,
    error,
    mode: value("mark-kind"),
  };
  updateEditOptions();
  renderMarks();
  input.focus({ preventScroll: true });
  input.setSelectionRange(input.value.length, input.value.length);
  input.addEventListener("input", layoutInlineText);
  panel.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (
      event.key === "Escape" ||
      (event.key === "Enter" && (event.ctrlKey || event.metaKey))
    ) {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") cancelInlineText();
      else commitInlineText(true);
    }
  });
}
function cancelInlineText() {
  if (busy) return;
  clearInlineText();
  updateEditOptions();
  renderMarks();
  $("marks").focus({ preventScroll: true });
}
async function commitInlineText(focusPage = false) {
  if (!inlineText) return true;
  if (busy) return false;
  const { mark, original, input, error } = inlineText;
  const entry = activePage;
  const viewport = previewViewport;
  if (!input.value.trim() && !original) {
    cancelInlineText();
    return true;
  }
  input.readOnly = true;
  setBusy(true);
  try {
    const updated = editMarkProperties(
      { ...mark },
      viewport,
      input.value,
    );
    if (
      taskController.signal.aborted ||
      entry !== activePage ||
      viewport !== previewViewport
    )
      return false;
    saveMarkChange(entry);
    if (original) entry.marks[entry.marks.indexOf(original)] = updated;
    else entry.marks.push(updated);
    clearInlineText();
    selectMark(updated);
    status(original ? "Text updated." : "Text added.");
    if (focusPage) $("marks").focus({ preventScroll: true });
    return true;
  } catch (failure) {
    error.textContent = friendlyError(failure);
    error.hidden = false;
    layoutInlineText();
    input.focus({ preventScroll: true });
    return false;
  } finally {
    input.readOnly = false;
    setBusy(false);
  }
}
async function changeSelected(action) {
  if (busy || !selectedMark || !activePage) return;
  const entry = activePage,
    mark = selectedMark,
    viewport = previewViewport;
  const index = entry.marks.indexOf(mark);
  if (index < 0) return;
  setBusy(true);
  try {
    let replacement;
    if (action === "apply") {
      const update = { ...mark };
      if (tool.id === "sign") {
        update.w = number("signature-width", 0.1, 100) / 100;
        update.h = (mark.h * update.w) / mark.w;
        update.left = Math.min(mark.left, Math.max(0, 1 - update.w));
        update.top = Math.min(mark.top, Math.max(0, 1 - update.h));
      } else if (tool.id === "redact") {
        update.w = number("redact-width", 0.1, 100) / 100;
        update.h = number("redact-height", 0.1, 100) / 100;
      }
      replacement = markGeometry(update, viewport);
    }
    if (action === "duplicate")
      replacement = markGeometry(
        {
          ...mark,
          left: Math.max(0, Math.min(mark.left + 0.02, 1 - mark.w)),
          top: Math.max(0, Math.min(mark.top + 0.02, 1 - mark.h)),
        },
        viewport,
      );
    if (
      entry !== activePage ||
      viewport !== previewViewport ||
      taskController.signal.aborted
    )
      return;
    saveMarkChange(entry);
    if (action === "duplicate") {
      delete replacement.rubricId;
      entry.marks.push(replacement);
    }
    else entry.marks.splice(index, 1, ...(replacement ? [replacement] : []));
    selectMark(replacement || null);
    status(
      {
        apply: "Changes applied.",
        duplicate: "Mark duplicated.",
        delete: "Mark deleted.",
      }[action],
    );
  } catch (error) {
    status(friendlyError(error), true);
  } finally {
    setBusy(false);
  }
}
async function addMark(event) {
  if (
    busy ||
    !activePage ||
    !previewViewport ||
    !["edit", "sign", "redact"].includes(tool.id)
  )
    return;
  if (inlineText) {
    await commitInlineText(true);
    return;
  }
  const mode = value("mark-kind");
  if (["select", "pen", "eraser", ...wordModes].includes(mode)) return;
  if (placingText()) {
    startInlineText(null, pointerPoint(event));
    return;
  }
  setBusy(true);
  try {
    const target = activePage,
      viewport = previewViewport;
    const [left, top] = pointerPoint(event);
    const kind =
      tool.id === "sign"
        ? "signature"
        : tool.id === "redact"
          ? "redact"
          : mode === "stamp"
            ? currentPin === "✓" ? "check" : "text"
          : ["equation", "score"].includes(mode)
            ? "text"
            : mode;
    let mark = {
      kind,
      left,
      top,
      w: 0.3,
      h: 0.05,
      data: null,
      text: "",
      size: 18,
      color: "#5065c9",
    };
    if (kind === "signature") {
      if (!signatureDirty) throw new Error("Draw your signature first.");
      mark.data = $("signature").toDataURL("image/png");
      mark.w = number("signature-width", 1, 100) / 100;
      mark.h = mark.w * (240 / 660) * (viewport.width / viewport.height);
    } else if (kind === "redact") {
      mark.w = number("redact-width", 1, 100) / 100;
      mark.h = number("redact-height", 1, 100) / 100;
    } else if (mode === "stamp" && kind === "check") {
      mark.color = value("mark-color");
      mark.stroke = 2;
      mark.w = 0.05;
      mark.h = mark.w * viewport.width / viewport.height;
      mark.left = Math.min(mark.left, 1 - mark.w);
      mark.top = Math.min(mark.top, 1 - mark.h);
    } else {
      mark = editMarkProperties(mark, viewport, mode === "stamp" ? currentPin : undefined);
      if (kind === "image") {
        const file = $("annotation-image").files[0];
        if (!file)
          throw new Error("Choose a PNG or JPG annotation image first.");
        if (file.size > 10 * 1024 * 1024)
          throw new Error("Annotation images must be under 10 MB.");
        mark.data = await readDataURL(file);
      }
    }
    if (taskController.signal.aborted)
      throw new DOMException("Processing cancelled.", "AbortError");
    if (activePage !== target || previewViewport !== viewport) return;
    mark = markGeometry(mark, viewport);
    saveMarkChange(target);
    target.marks.push(mark);
    renderMarks();
    status("Mark added. Export to save it into your document.");
  } catch (error) {
    status(friendlyError(error), true);
  } finally {
    setBusy(false);
  }
}
function readDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Could not read the image."));
    reader.readAsDataURL(file);
  });
}
function setupSignature(canvas) {
  signatureDirty = false;
  let drawing = false;
  const ctx = canvas.getContext("2d");
  ctx.strokeStyle = "#243047";
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const point = (e) => {
    const r = canvas.getBoundingClientRect();
    return [
      ((e.clientX - r.left) * canvas.width) / r.width,
      ((e.clientY - r.top) * canvas.height) / r.height,
    ];
  };
  canvas.addEventListener("pointerdown", (e) => {
    if (busy) return;
    drawing = true;
    canvas.setPointerCapture(e.pointerId);
    ctx.beginPath();
    ctx.moveTo(...point(e));
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drawing || busy) return;
    ctx.lineTo(...point(e));
    ctx.stroke();
    signatureDirty = true;
  });
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"])
    canvas.addEventListener(name, () => (drawing = false));
}
function renderFormFields() {
  const host = $("form-fields");
  if (!host) return;
  host.replaceChildren();
  if (sources.length !== 1 || sources[0].kind !== "pdf") {
    host.append(
      el(
        "p",
        "option-note",
        "Add exactly one PDF to inspect its fillable fields.",
      ),
    );
    return;
  }
  try {
    const fields = sources[0].doc.getForm().getFields();
    if (!fields.length) {
      host.append(
        el(
          "p",
          "option-note",
          "No standard fillable fields found. Use Edit & annotate to place text on a flat form.",
        ),
      );
      return;
    }
    for (const item of fields) {
      const label = el("label", "field form-field-name", item.getName());
      let input;
      if (item instanceof P.PDFTextField) {
        input = el("input");
        input.value = item.getText() || "";
      } else if (item instanceof P.PDFCheckBox) {
        input = el("input");
        input.type = "checkbox";
        input.checked = item.isChecked();
      } else if (
        item instanceof P.PDFDropdown ||
        item instanceof P.PDFRadioGroup ||
        item instanceof P.PDFOptionList
      ) {
        input = el("select");
        const blank = el("option", "", "(No selection)");
        blank.value = "";
        input.append(blank);
        for (const option of item.getOptions()) {
          const node = el("option", "", option);
          node.value = option;
          input.append(node);
        }
        const selected =
          item instanceof P.PDFRadioGroup
            ? item.getSelected()
            : item.getSelected()[0];
        input.value = selected || "";
      } else continue;
      input.dataset.formName = item.getName();
      label.append(input);
      host.append(label);
    }
    const label = el("label", "field"),
      check = el("input");
    check.type = "checkbox";
    check.id = "flatten-form";
    check.checked = true;
    label.append(check, document.createTextNode("Flatten filled fields"));
    host.append(label);
  } catch (error) {
    host.append(el("p", "option-note", friendlyError(error)));
  }
}
async function extractText(entry) {
  const page = await entry.source.viewer.getPage(entry.index + 1),
    content = await page.getTextContent();
  let text = "",
    previousY = null;
  for (const item of content.items) {
    if (!("str" in item)) continue;
    const y = item.transform[5];
    if (
      previousY !== null &&
      Math.abs(y - previousY) > 3 &&
      !text.endsWith("\n")
    )
      text += "\n";
    text += item.str + (item.hasEOL ? "\n" : " ");
    previousY = y;
  }
  return text.trim();
}
function announceProgress(i, total) {
  if (taskController?.signal.aborted)
    throw new DOMException("Processing cancelled.", "AbortError");
  $("progress").max = total;
  $("progress").value = i;
  status(`Processing page ${i} of ${total}…`);
}
function requireOriginal(count = 1) {
  if (
    sources.length !== count ||
    sources.some((source) => source.kind !== "pdf")
  )
    throw new Error(
      `This tool needs exactly ${count} original PDF${count === 1 ? "" : "s"}.`,
    );
  const original = sources.flatMap((source) =>
    Array.from({ length: source.doc.getPageCount() }, (_, index) => ({
      source,
      index,
    })),
  );
  if (
    pages.length !== original.length ||
    pages.some(
      (page, i) =>
        !page.selected ||
        page.source !== original[i].source ||
        page.index !== original[i].index ||
        page.rotation ||
        page.marks.length,
    )
  )
    throw new Error(
      "This tool works with original PDFs. Clear and re-add your files to reset page edits and selections.",
    );
}
function report(title, rows) {
  const host = $("analysis-panel");
  host.replaceChildren(el("h3", "", title));
  const list = el("ul");
  for (const row of rows) list.append(el("li", "", row));
  host.append(list);
  host.hidden = false;
}
async function withRenderedEntries(entries, action) {
  if (!entries.some((entry) => entry.marks.length)) return action(renderedPage);
  const doc = await C.assemble(entries);
  await C.applyMarks(doc, entries);
  const viewer = await pdfjs.getDocument({
    data: await doc.save(),
    standardFontDataUrl: "../../pdfjs/web/standard_fonts/",
    cMapUrl: "../../pdfjs/web/cmaps/",
    cMapPacked: true,
    wasmUrl: "../../pdfjs/web/wasm/",
  }).promise;
  const indices = new Map(entries.map((entry, index) => [entry.id, index]));
  try {
    return await action((entry, dpi) =>
      renderedPage(
        { source: { viewer }, index: indices.get(entry.id), rotation: 0 },
        dpi,
      ),
    );
  } finally {
    await viewer.destroy();
  }
}
function sheetSettings() {
  const dimensions = {
    a4: [595.28, 841.89],
    letter: [612, 792],
    legal: [612, 1008],
    a3: [841.89, 1190.55],
  };
  let [width, height] = dimensions[value("paper-size")];
  if (tool.id === "booklet" || value("paper-orientation") === "landscape")
    [width, height] = [height, width];
  return {
    mode: tool.id === "booklet" ? "booklet" : "nup",
    count:
      tool.id === "resize"
        ? 1
        : tool.id === "booklet"
          ? 2
          : Number(value("pages-per-sheet")),
    width,
    height,
    margin: number("sheet-margin", 0, 200),
    gap: tool.id === "resize" ? 0 : number("sheet-gap", 0, 200),
  };
}
async function runAdvanced(entries) {
  const signal = taskController.signal,
    progress = announceProgress;
  if (tool.id === "ocr")
    return withRenderedEntries(entries, (render) =>
      Premium.ocr(entries, render, {
        language: value("ocr-language"),
        format: value("ocr-format"),
        signal,
        progress: (label, fraction) => {
          if (signal.aborted) return;
          $("progress").max = 1;
          $("progress").value = Number.isFinite(fraction) ? fraction : 0;
          status(label);
        },
      }),
    );
  if (tool.id === "scan")
    return {
      doc: await withRenderedEntries(entries, (render) =>
        Premium.clean(entries, render, {
          mode: value("scan-mode"),
          contrast: number("scan-contrast", 0, 100),
          threshold: number("scan-threshold", 0, 255),
          progress,
          signal,
        }),
      ),
    };
  if (tool.id === "compare") {
    requireOriginal(2);
    const result = await Premium.compare(sources, renderedPage, {
      threshold: number("compare-threshold", 0, 255),
      progress,
      signal,
    });
    report(
      "Comparison results",
      result.rows.map((row) => `Page ${row.page}: ${row.change}`),
    );
    return {
      doc: result.doc,
      message: `Comparison ready. ${result.rows.filter((row) => row.changed).length} of ${result.rows.length} page pairs differ visually. Review the PDF report.`,
    };
  }
  if (["unlock", "web", "repair"].includes(tool.id)) {
    requireOriginal();
    if (tool.id === "unlock") return { bytes: sources[0].bytes };
    return {
      bytes: await Premium.qpdf(sources[0].bytes, { mode: tool.id }, signal),
    };
  }
  if (tool.id === "protect") {
    const password = value("protect-password");
    if (Array.from(password).length < 8)
      throw new Error("Use a password with at least 8 characters.");
    if (password.includes("\0"))
      throw new Error("Passwords cannot contain a null character.");
    if (password !== value("protect-confirm"))
      throw new Error("The passwords do not match.");
    const doc = await C.assemble(entries);
    await C.applyMarks(doc, entries);
    const owner = Array.from(crypto.getRandomValues(new Uint8Array(24)), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
    return {
      bytes: await Premium.qpdf(
        await doc.save(),
        { mode: "protect", password, owner },
        signal,
      ),
      protected: true,
    };
  }
  if (tool.id === "interleave") {
    const groups = sources.map((source) =>
      entries.filter((entry) => entry.source === source),
    );
    if (groups.length < 2)
      throw new Error("Add at least two PDFs to alternate their pages.");
    if (value("interleave-reverse") === "reverse") groups[1].reverse();
    const reordered = X.interleave(groups),
      doc = await C.assemble(reordered);
    await C.applyMarks(doc, reordered);
    return { doc };
  }
  if (tool.id === "blank") {
    const coverage = number("blank-coverage", 0, 5) / 100,
      kept = [],
      removed = [];
    await withRenderedEntries(entries, async (render) => {
      for (let i = 0; i < entries.length; i++) {
        progress(i + 1, entries.length);
        const { canvas } = await render(entries[i], 36),
          data = canvas
            .getContext("2d")
            .getImageData(0, 0, canvas.width, canvas.height).data;
        let dark = 0;
        for (let j = 0; j < data.length; j += 4)
          if (Math.min(data[j], data[j + 1], data[j + 2]) < 220) dark++;
        if (dark / (data.length / 4) <= coverage)
          removed.push(
            `Page ${pages.indexOf(entries[i]) + 1} · ${entries[i].source.name}`,
          );
        else kept.push(entries[i]);
        canvas.width = canvas.height = 1;
      }
    });
    report(
      "Blank-page detection",
      removed.length
        ? removed.map((name) => `Removed: ${name}`)
        : ["No blank pages found."],
    );
    if (!kept.length)
      throw new Error(
        "Every selected page was classified as blank. Lower the threshold or choose a different tool.",
      );
    const doc = await C.assemble(kept);
    await C.applyMarks(doc, kept);
    return {
      doc,
      message: `Removed ${removed.length} visually blank pages; kept ${kept.length}. Review the report and keep the original.`,
    };
  }
  if (tool.id === "compress" && value("batch-mode") === "separate") {
    const files = {},
      mode = value("compression");
    let index = 0;
    for (const source of sources) {
      const group = entries.filter((entry) => entry.source === source);
      if (!group.length) continue;
      progress(++index, sources.length);
      let doc =
        mode === "lossless"
          ? await C.assemble(group)
          : await rasterPdf(
              group,
              mode === "small" ? 72 : 120,
              mode === "small" ? 0.5 : 0.75,
            );
      if (mode === "lossless") await C.applyMarks(doc, group);
      let bytes = await doc.save();
      if (
        mode === "lossless" &&
        group.length === source.doc.getPageCount() &&
        group.every(
          (entry, i) =>
            entry.index === i && !entry.rotation && !entry.marks.length,
        ) &&
        bytes.length > source.bytes.length
      )
        bytes = source.bytes;
      files[
        `${String(index).padStart(3, "0")}-${C.safeName(source.name.replace(/\.pdf$/i, ""))}.pdf`
      ] = bytes;
    }
    return {
      bytes: C.zip(files),
      extension: "zip",
      mime: "application/zip",
      message: `Batch ready. ${index} separately compressed PDFs are in your ZIP.`,
    };
  }
  const doc = await C.assemble(entries);
  await C.applyMarks(doc, entries);
  if (["resize", "nup", "booklet"].includes(tool.id)) {
    const result = await X.impose(doc, sheetSettings());
    return { doc: result };
  }
  if (tool.id === "bookmarks") X.addBookmarks(doc, value("bookmark-lines"));
  if (tool.id === "bates") {
    const start = number("bates-start", 0, 999999999),
      digits = number("bates-digits", 1, 12);
    if (!Number.isInteger(start) || !Number.isInteger(digits))
      throw new Error("Starting number and digit count must be whole numbers.");
    const font = await C.fontFor(doc);
    for (let i = 0; i < entries.length; i++) {
      const page = doc.getPage(i),
        original = await entries[i].source.viewer.getPage(entries[i].index + 1),
        viewport = original.getViewport({
          scale: 1,
          rotation: page.getRotation().angle,
        }),
        text =
          value("bates-prefix") +
          String(start + i).padStart(digits, "0") +
          value("bates-suffix"),
        textWidth = font.widthOfTextAtSize(text, 10);
      if (textWidth > viewport.width - 30)
        throw new Error(
          "The Bates identifier is too long for a page. Shorten its prefix or suffix.",
        );
      const [x, y] = viewport.convertToPdfPoint(
        (viewport.width - textWidth) / 2,
        viewport.height - 18,
      );
      page.drawText(text, {
        x,
        y,
        size: 10,
        font,
        rotate: P.degrees(viewport.rotation),
      });
    }
  }
  return { doc };
}
async function rasterPdf(entries, dpi, quality, redact = false) {
  const output = await P.PDFDocument.create();
  // Bake annotations into a temporary PDF so the renderer and export agree.
  const marked = await C.assemble(entries);
  await C.applyMarks(marked, entries);
  const viewer = await pdfjs.getDocument({
    data: await marked.save(),
    standardFontDataUrl: "../../pdfjs/web/standard_fonts/",
    cMapUrl: "../../pdfjs/web/cmaps/",
    cMapPacked: true,
    wasmUrl: "../../pdfjs/web/wasm/",
  }).promise;
  try {
    for (let i = 0; i < entries.length; i++) {
      announceProgress(i + 1, entries.length);
      const page = await viewer.getPage(i + 1),
        base = page.getViewport({ scale: 1 });
      let scale = dpi / 72;
      if (base.width * base.height * scale * scale > 24e6)
        scale = Math.sqrt(24e6 / (base.width * base.height));
      const viewport = page.getViewport({ scale }),
        canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext("2d");
      await page.render({
        canvasContext: ctx,
        viewport,
        background: "rgb(255,255,255)",
      }).promise;
      if (redact) {
        ctx.fillStyle = "#000";
        for (const mark of entries[i].marks.filter(
          (m) => m.kind === "redact",
        )) {
          const x = Math.floor(mark.left * canvas.width),
            y = Math.floor(mark.top * canvas.height);
          ctx.fillRect(
            x,
            y,
            Math.ceil(mark.w * canvas.width) + 1,
            Math.ceil(mark.h * canvas.height) + 1,
          );
        }
      }
      const image = await output.embedJpg(
          canvas.toDataURL("image/jpeg", quality),
        ),
        target = output.addPage([base.width, base.height]);
      target.drawImage(image, {
        x: 0,
        y: 0,
        width: base.width,
        height: base.height,
      });
      canvas.width = canvas.height = 1;
    }
  } finally {
    await viewer.destroy();
  }
  return output;
}
async function run() {
  if (inlineText && !(await commitInlineText())) return;
  if (busy) return;
  let entries = pages.filter((p) => p.selected);
  if (!entries.length) {
    status("Select at least one page.", true);
    return;
  }
  if ($("page-ranges")?.value.trim()) {
    try {
      const requested = C.parseRanges(value("page-ranges"), pages.length);
      entries = requested.map((i) => pages[i]);
    } catch (error) {
      status(error.message, true);
      return;
    }
  }
  setBusy(true);
  status("Preparing your document…");
  try {
    if (
      tool.id !== "images-pdf" &&
      entries.some((e) => e.source.kind !== "pdf")
    )
      throw new Error(
        "This tool needs PDF files. Clear the workspace and choose PDFs.",
      );
    if (
      tool.id !== "redact" &&
      entries.some((e) => e.marks.some((m) => m.kind === "redact"))
    )
      throw new Error(
        "This workspace contains redaction marks. Export with Redact PDF to permanently remove the content, or undo those marks first.",
      );
    let bytes,
      extension = "pdf",
      mime = "application/pdf",
      doc,
      message = null;
    let premiumResult;
    if (
      [
        "ocr",
        "compare",
        "protect",
        "unlock",
        "scan",
        "resize",
        "nup",
        "booklet",
        "interleave",
        "bates",
        "bookmarks",
        "blank",
        "web",
        "repair",
      ].includes(tool.id) ||
      (tool.id === "compress" && value("batch-mode") === "separate")
    ) {
      premiumResult = await runAdvanced(entries);
      ({ bytes, doc } = premiumResult);
      extension = premiumResult.extension || "pdf";
      mime = premiumResult.mime || "application/pdf";
    } else if (tool.id === "images-pdf") {
      if (entries.some((e) => e.source.kind !== "image"))
        throw new Error(
          "Clear the workspace and choose image files for this tool.",
        );
      doc = await P.PDFDocument.create();
      for (const entry of entries) {
        const s = entry.source,
          image = await doc.embedPng(s.data),
          mode = value("image-page");
        const { width, height, box } = imagePlacement(s, mode);
        const page = doc.addPage([width, height]);
        page.drawImage(image, box);
        page.setRotation(P.degrees(entry.rotation));
      }
    } else if (tool.id === "forms" || tool.id === "metadata") {
      if (sources.length !== 1)
        throw new Error(
          "This tool works with exactly one PDF. Remove the other files first.",
        );
      if (
        pages.length !== sources[0].doc.getPageCount() ||
        entries.length !== pages.length ||
        pages.some((p, i) => p.index !== i || p.rotation || p.marks.length)
      )
        throw new Error(
          "Forms and document details keep the original document. Clear and re-add the PDF to reset page changes first.",
        );
      doc = await P.PDFDocument.load(sources[0].bytes.slice());
      if (tool.id === "metadata") {
        doc.setTitle(value("meta-title"));
        doc.setAuthor(value("meta-author"));
        doc.setSubject(value("meta-subject"));
        doc.setKeywords(
          value("meta-keywords")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        );
        doc.setCreator("");
        doc.setProducer("");
      } else {
        const form = doc.getForm();
        if (form.hasXFA())
          throw new Error(
            "XFA forms are not supported. Use a standard AcroForm PDF.",
          );
        for (const input of document.querySelectorAll("[data-form-name]")) {
          const f = form.getField(input.dataset.formName);
          if (f instanceof P.PDFTextField) f.setText(input.value);
          else if (f instanceof P.PDFCheckBox)
            input.checked ? f.check() : f.uncheck();
          else if (input.value) f.select(input.value);
          else if (f instanceof P.PDFRadioGroup) f.clear();
          else f.clear();
        }
        if ($("flatten-form")?.checked) form.flatten();
      }
    } else if (tool.id === "text" || tool.id === "pdf-word") {
      const text = [];
      for (let i = 0; i < entries.length; i++) {
        announceProgress(i + 1, entries.length);
        text.push(await extractText(entries[i]));
      }
      if (!text.some((t) => t.trim()))
        throw new Error(
          "No selectable text found. Use OCR · searchable PDF first, then continue with the searchable result.",
        );
      if (tool.id === "text") {
        bytes = new TextEncoder().encode(text.join("\n\n\f\n\n"));
        extension = "txt";
        mime = "text/plain;charset=utf-8";
      } else {
        bytes = C.textDocx(text);
        extension = "docx";
        mime =
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      }
    } else if (tool.id === "pdf-images") {
      // Include user annotations in image conversion.
      doc = await C.assemble(entries);
      await C.applyMarks(doc, entries);
      const viewer = await pdfjs.getDocument({
        data: await doc.save(),
        standardFontDataUrl: "../../pdfjs/web/standard_fonts/",
        cMapUrl: "../../pdfjs/web/cmaps/",
        cMapPacked: true,
        wasmUrl: "../../pdfjs/web/wasm/",
      }).promise;
      const files = {};
      try {
        for (let i = 0; i < entries.length; i++) {
          announceProgress(i + 1, entries.length);
          const fake = { source: { viewer }, index: i, rotation: 0 },
            { canvas } = await renderedPage(fake, Number(value("image-dpi"))),
            format = value("image-format");
          const blob = await new Promise((resolve) =>
            canvas.toBlob(resolve, `image/${format}`, 0.9),
          );
          if (!blob)
            throw new Error("Image rendering failed. Try a lower resolution.");
          files[
            `page-${String(i + 1).padStart(3, "0")}.${format === "jpeg" ? "jpg" : "png"}`
          ] = new Uint8Array(await blob.arrayBuffer());
          canvas.width = canvas.height = 1;
        }
      } finally {
        await viewer.destroy();
      }
      bytes = C.zip(files);
      extension = "zip";
      mime = "application/zip";
      doc = null;
    } else if (tool.id === "split") {
      const mode = value("split-mode"),
        pad = (n) => String(n).padStart(3, "0"),
        parts = [];
      if (mode === "ranges")
        for (const range of T.parseSplitRanges(value("split-ranges"), pages.length))
          parts.push({
            name:
              range.first === range.last
                ? `page-${pad(range.first + 1)}`
                : `pages-${pad(range.first + 1)}-${pad(range.last + 1)}`,
            items: pages.slice(range.first, range.last + 1),
          });
      else if (mode === "bookmarks")
        bookmarkPlan(entries).forEach((group, i) =>
          parts.push({
            name: `${String(i + 1).padStart(2, "0")}-${C.safeName(group.title ?? "front matter").slice(0, 60)}`,
            items: group.indices.map((index) => entries[index]),
          }),
        );
      else {
        const group =
          mode === "each" ? 1 : number("group-size", 1, entries.length);
        if (!Number.isInteger(group))
          throw new Error("Pages per group must be a whole number.");
        for (let i = 0; i < entries.length; i += group) {
          const items = entries.slice(i, i + group);
          parts.push({
            name: `pages-${pad(i + 1)}-${pad(i + items.length)}`,
            items,
          });
        }
      }
      if (
        mode !== "ranges" &&
        entries.some((entry) => entry.source.kind !== "pdf")
      )
        throw new Error("This tool needs PDF files.");
      const files = {},
        names = T.uniqueNames(parts.map((part) => `${part.name}.pdf`));
      for (let i = 0; i < parts.length; i++) {
        announceProgress(i + 1, parts.length);
        const part = await C.assemble(parts[i].items);
        await C.applyMarks(part, parts[i].items);
        files[names[i]] = await part.save();
      }
      bytes = C.zip(files);
      extension = "zip";
      mime = "application/zip";
      message = `${parts.length} PDF${parts.length === 1 ? "" : "s"} in your ZIP.`;
    } else if (tool.id === "sanitize") {
      requireOriginal();
      const clean = await P.PDFDocument.load(sources[0].bytes.slice(), {
        updateMetadata: false,
      });
      const rows = T.removeHiddenData(clean, {
        annotations: $("sanitize-annotations").checked,
        forms: $("sanitize-forms").checked,
      });
      report(
        "Hidden data removed",
        rows.length
          ? rows.map((row) => `${row.label}: ${row.count}`)
          : ["Nothing hidden was found."],
      );
      bytes = await clean.save({
        useObjectStreams: true,
        updateFieldAppearances: false,
      });
      const total = rows.reduce((n, row) => n + row.count, 0);
      message = total
        ? `Removed ${total} hidden item${total === 1 ? "" : "s"}. Review the report.`
        : "Nothing hidden was found. Your copy is ready.";
    } else if (tool.id === "attachments") {
      if (value("attach-mode") === "attach") {
        requireOriginal();
        if (!pendingAttachments.length)
          throw new Error("Choose files to attach first.");
        const host = await P.PDFDocument.load(sources[0].bytes.slice(), {
          updateMetadata: false,
        });
        await T.attachFiles(host, pendingAttachments);
        bytes = await host.save({
          useObjectStreams: true,
          updateFieldAppearances: false,
        });
        message = `Attached ${pendingAttachments.length} file${pendingAttachments.length === 1 ? "" : "s"}. ${sizes(bytes.length)}`;
        pendingAttachments = [];
      } else {
        const found = sources.flatMap((source) =>
          sourceAttachments(source).map((item) => ({ source, item })),
        );
        if (!found.length) throw new Error("No embedded files found.");
        const prefix = (source) =>
          sources.length > 1
            ? `${C.safeName(source.name.replace(/\.pdf$/i, ""))}/`
            : "";
        const names = T.uniqueNames(
            found.map(({ source, item }) => prefix(source) + item.name),
          ),
          files = {};
        found.forEach(({ item }, i) => {
          files[names[i]] = T.attachmentBytes(item);
        });
        report(
          "Attachments",
          found.map(
            ({ item }, i) =>
              `${names[i]} · ${sizes(files[names[i]].length)}${item.where === "Document" ? "" : ` · ${item.where}`}`,
          ),
        );
        bytes = C.zip(files);
        extension = "zip";
        mime = "application/zip";
        message = `${found.length} file${found.length === 1 ? "" : "s"} in your ZIP.`;
      }
    } else if (tool.id === "extract-images") {
      const items = imageItems(entries),
        seen = new Set(),
        files = {},
        exported = [],
        skipped = [];
      for (let i = 0; i < items.length; i++) {
        announceProgress(i + 1, items.length);
        if (i % 8 === 7) await new Promise((resolve) => setTimeout(resolve));
        const part = T.extractImages([items[i]], { seen });
        Object.assign(files, part.files);
        exported.push(...part.exported);
        skipped.push(...part.skipped);
      }
      report("Image extraction", [
        ...exported.map(
          (image) =>
            `${image.name} · ${image.width} × ${image.height} · ${image.format}${image.notes.length ? ` · ${image.notes.join(" and ")} not included` : ""}`,
        ),
        ...skipped.map(
          (item) =>
            `Skipped on page ${item.page}${item.width ? ` (${item.width} × ${item.height})` : ""}: ${item.reason}.`,
        ),
      ]);
      if (!exported.length)
        throw new Error(
          skipped.length
            ? "No image could be extracted. See the report."
            : "The selected pages contain no embedded images.",
        );
      bytes = C.zip(files);
      extension = "zip";
      mime = "application/zip";
      message = `${exported.length} image${exported.length === 1 ? "" : "s"} extracted${skipped.length ? `, ${skipped.length} skipped` : ""}.`;
    } else if (
      tool.id === "redact" ||
      tool.id === "flatten" ||
      (tool.id === "compress" && value("compression") !== "lossless")
    ) {
      if (
        tool.id === "redact" &&
        !entries.some((e) => e.marks.some((m) => m.kind === "redact"))
      )
        throw new Error("Mark at least one area to redact before exporting.");
      const small = tool.id === "compress" && value("compression") === "small";
      doc = await rasterPdf(
        entries,
        small ? 72 : tool.id === "compress" ? 120 : 144,
        small ? 0.5 : tool.id === "compress" ? 0.75 : 0.95,
        tool.id === "redact",
      );
    } else {
      doc = await C.assemble(entries);
      await C.applyMarks(doc, entries);
      if (tool.id === "watermark") {
        const text = value("watermark-text");
        if (!text.trim()) throw new Error("Enter watermark text.");
        const size = number("watermark-size", 1, 300),
          opacity = number("watermark-opacity", 1, 100) / 100,
          font = await C.fontFor(doc);
        C.assertTextSupported(text, font);
        for (const page of doc.getPages()) {
          const box = page.getCropBox(),
            width = font.widthOfTextAtSize(text, size);
          if (width > box.width - 16)
            throw new Error(
              "Watermark is too wide. Reduce the font size or shorten the text.",
            );
          page.drawText(text, {
            x: box.x + (box.width - width) / 2,
            y: box.y + box.height / 2,
            size,
            font,
            color: C.hex(value("watermark-color")),
            opacity,
          });
        }
      }
      if (tool.id === "numbers") {
        const start = number("number-start", 0, 99999);
        if (!Number.isInteger(start))
          throw new Error("Starting page number must be a whole number.");
        const font = await C.fontFor(doc);
        doc.getPages().forEach((page, i) => {
          const text = value("number-prefix") + String(start + i),
            width = font.widthOfTextAtSize(text, 10),
            box = page.getCropBox();
          C.assertTextSupported(text, font);
          page.drawText(text, {
            x: box.x + (box.width - width) / 2,
            y:
              box.y +
              (value("number-position") === "top" ? box.height - 25 : 18),
            size: 10,
            font,
            color: P.rgb(0.25, 0.3, 0.4),
          });
        });
      }
      if (tool.id === "crop") {
        const individual = value("crop-scope") === "page";
        const shared = individual ? null : cropMargins();
        for (const [index, page] of doc.getPages().entries()) {
          const entry = entries[index];
          const margins = shared ?? (entry === activePage ? cropMargins() : entry.cropTrim);
          if (!margins) continue;
          const [t, r, b, l] = margins;
          const box = page.getCropBox();
          if (l + r >= box.width || t + b >= box.height)
            throw new Error(
              `These margins would remove page ${pages.indexOf(entry) + 1}. Choose smaller trim values.`,
            );
          page.setCropBox(
            box.x + l,
            box.y + b,
            box.width - l - r,
            box.height - t - b,
          );
        }
      }
    }
    if (doc) bytes = await doc.save({ useObjectStreams: true });
    let originalKept = false;
    if (
      tool.id === "compress" &&
      extension === "pdf" &&
      value("compression") === "lossless" &&
      sources.length === 1 &&
      entries.length === sources[0].doc.getPageCount() &&
      entries.every(
        (e, i) => e.index === i && !e.rotation && !e.marks.length,
      ) &&
      bytes.length >= sources[0].bytes.length
    ) {
      bytes = sources[0].bytes;
      originalKept = true;
    }
    if (taskController.signal.aborted)
      throw new DOMException("Processing cancelled.", "AbortError");
    saveResult(
      bytes,
      `${C.safeName(value("output-name"))}.${extension}`,
      mime,
      { protected: premiumResult?.protected },
    );
    updateWorkflow(true);
    const originalSize = sources.reduce((sum, s) => sum + s.size, 0),
      delta = originalSize
        ? Math.round((1 - bytes.length / originalSize) * 100)
        : 0;
    status(
      premiumResult?.message ||
        message ||
        `${originalKept ? "Already optimized; the original was kept." : "Done. Your download is ready."} ${sizes(bytes.length)}${tool.id === "compress" ? (delta > 0 ? ` · ${delta}% smaller than the input.` : " · No size reduction. Try image compression for image-heavy PDFs.") : ""}`,
    );
  } catch (error) {
    status(friendlyError(error), true);
  } finally {
    setBusy(false);
  }
}
function saveResult(bytes, name, mime, options = {}) {
  if (resultURL) URL.revokeObjectURL(resultURL);
  resultURL = URL.createObjectURL(new Blob([bytes], { type: mime }));
  lastResult = {
    bytes,
    name,
    mime,
    protected: !!options.protected,
    toolId: tool.id,
  };
  const link = $("download");
  link.href = resultURL;
  link.download = name;
  link.hidden = false;
  $("result-card").hidden = false;
  $("result-details").textContent = `${name} · ${sizes(bytes.length)}`;
  link.click();
  $("continue-result").hidden =
    mime !== "application/pdf" || !!options.protected;
  renderRecipe();
}
async function clearWorkspace() {
  if (busy) return;
  setBusy(true);
  ++renderVersion;
  closePreview();
  for (const source of sources) await source.viewer?.destroy();
  sources = [];
  pages = [];
  pageHistory = [];
  lastResult = null;
  thumbnailCache.clear();
  if (resultURL) URL.revokeObjectURL(resultURL);
  resultURL = null;
  $("download").hidden = true;
  $("result-card").hidden = true;
  $("analysis-panel").hidden = true;
  $("search-results").hidden = true;
  $("search-count").textContent = "";
  $("file-input").value = "";
  $("output-name").value = "studio-document";
  pendingAttachments = [];
  renderFiles();
  renderPages();
  if (tool.id === "forms") renderFormFields();
  renderHiddenData();
  renderAttachments();
  status("Workspace cleared.");
  setBusy(false);
}
function captureSettings() {
  const settings = {};
  for (const input of document.querySelectorAll(
    "#options input,#options select,#options textarea",
  )) {
    if (
      !input.id ||
      ["page-ranges", "redaction-pages"].includes(input.id) ||
      ["file", "password"].includes(input.type) ||
      /^signature|annotation-text/.test(input.id)
    )
      continue;
    settings[input.id] =
      input.dataset.sharedTrim ?? (input.type === "checkbox" ? input.checked : input.value);
  }
  return settings;
}
function restoreSettings(settings) {
  if (!settings || typeof settings !== "object") return;
  for (const [id, val] of Object.entries(settings)) {
    const input = $(id);
    if (
      !input ||
      !$("options").contains(input) ||
      ["file", "password"].includes(input.type)
    )
      continue;
    if (input.type === "checkbox") input.checked = !!val;
    else if (
      typeof val === "string" &&
      (input.tagName !== "SELECT" ||
        [...input.options].some((option) => !option.disabled && option.value === val))
    ) {
      input.value = val;
      if (input.dataset.sharedTrim !== undefined) input.dataset.sharedTrim = val;
    }
  }
  showCropSettings();
  updateEditOptions();
  updateCaution();
  renderRunLabel();
  if (tool.id === "split") updateSplitOptions();
  refreshOutputPreview();
}
function renderPresets() {
  const select = $("presets");
  select.replaceChildren(el("option", "", "Choose a preset…"));
  for (const preset of presets) {
    const option = el("option", "", preset.name);
    option.value = preset.id;
    select.append(option);
  }
}
function downloadFile(bytes, name, mime) {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime })),
    link = el("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function buildProject() {
  const files = {},
    manifest = {
      format: "pdf-studio",
      version: 1,
      tool: tool.id,
      settings: captureSettings(),
      feedbackPins,
      rubric,
      currentPin: currentPin || "",
      output: value("output-name"),
      sources: sources.map((source, index) => {
        const path = `sources/${index}.bin`;
        files[path] = source.bytes;
        return { id: source.id, name: source.name, kind: source.kind, path };
      }),
      pages: pages.map((page) => ({
        id: page.id,
        source: page.source.id,
        index: page.index,
        rotation: page.rotation,
        cropTrim: page.cropTrim,
        selected: page.selected,
        reviewed: !!page.reviewed,
        marks: page.marks,
      })),
    };
  return { manifest, files };
}
async function saveProject() {
  if (inlineText && !(await commitInlineText())) return;
  if (busy) return;
  if (!sources.length) {
    status("Add documents before saving a workspace.", true);
    return;
  }
  setBusy(true);
  try {
    const { manifest, files } = buildProject();
    files["workspace.json"] = new TextEncoder().encode(
      JSON.stringify(manifest),
    );
    downloadFile(
      C.zip(files),
      `${C.safeName(value("output-name"))}.pdfstudio`,
      "application/zip",
    );
    status("Workspace saved. Includes originals and placed signatures.");
  } catch (error) {
    status(friendlyError(error), true);
  } finally {
    setBusy(false);
  }
}
function validateProject(manifest, files) {
  if (
    manifest?.format !== "pdf-studio" ||
    manifest.version !== 1 ||
    !Array.isArray(manifest.sources) ||
    !Array.isArray(manifest.pages) ||
    !manifest.sources.length ||
    !manifest.pages.length ||
    typeof manifest.output !== "string" ||
    typeof manifest.tool !== "string" ||
    manifest.sources.length > 100 ||
    manifest.pages.length > 10000
  )
    throw new Error("Unsupported or oversized PDF Studio workspace.");
  if (manifest.feedbackPins !== undefined && (
    !Array.isArray(manifest.feedbackPins) || manifest.feedbackPins.length > 20 ||
    manifest.feedbackPins.some(pin => typeof pin !== "string" || !pin.trim() || pin.length > 160) ||
    new Set(manifest.feedbackPins).size !== manifest.feedbackPins.length
  )) throw new Error("Workspace feedback pins are invalid.");
  if (manifest.rubric !== undefined && !validRubric(manifest.rubric))
    throw new Error("Workspace question rubric is invalid.");
  const sourceIds = new Set(),
    pageIds = new Set();
  for (const source of manifest.sources) {
    if (
      typeof source.id !== "string" ||
      sourceIds.has(source.id) ||
      typeof source.name !== "string" ||
      source.name.length > 255 ||
      !["pdf", "image"].includes(source.kind) ||
      !/^sources\/\d+\.bin$/.test(source.path) ||
      !files[source.path] ||
      !files[source.path].length ||
      files[source.path].length > 150 * 1024 * 1024
    )
      throw new Error("Workspace source files are invalid.");
    sourceIds.add(source.id);
  }
  for (const page of manifest.pages) {
    if (
      typeof page.id !== "string" ||
      pageIds.has(page.id) ||
      !sourceIds.has(page.source) ||
      !Number.isInteger(page.index) ||
      page.index < 0 ||
      ![0, 90, 180, 270].includes(page.rotation) ||
      typeof page.selected !== "boolean" ||
      (page.reviewed !== undefined && typeof page.reviewed !== "boolean") ||
      (page.cropTrim !== undefined &&
        (!Array.isArray(page.cropTrim) || page.cropTrim.length !== 4 ||
          !page.cropTrim.every((n) => Number.isFinite(n) && n >= 0 && n <= 10000))) ||
      !Array.isArray(page.marks) ||
      page.marks.length > 1000
    )
      throw new Error("Workspace pages are invalid.");
    pageIds.add(page.id);
    const scored = new Set();
    for (const mark of page.marks) {
      if (mark.rubricId !== undefined) {
        const question = manifest.rubric?.find(q => q.id === mark.rubricId && q.page === page.index);
        if (!question || mark.kind !== "text" || typeof mark.text !== "string" || scored.has(question.id))
          throw new Error("Workspace rubric scores are invalid.");
        scoreValue(mark.text, question);
        scored.add(question.id);
      }
      if (mark.boxWidth !== undefined && (mark.kind !== "text" ||
          !Number.isFinite(mark.boxWidth) || mark.boxWidth <= 0 || mark.boxWidth > 1e7))
        throw new Error("Workspace text box width is invalid.");
      if (
        ![
          "text",
          "highlight",
          "image",
          "signature",
          "redact",
          ...C.shapeKinds,
        ].includes(mark.kind) ||
        ![
          "left",
          "top",
          "w",
          "h",
          "x",
          "y",
          "width",
          "height",
          "angle",
          "size",
        ].every((key) => Number.isFinite(mark[key])) ||
        !["left", "top", "w", "h"].every(
          (key) => mark[key] >= 0 && mark[key] <= 1,
        ) ||
        mark.left + mark.w > 1.01 ||
        mark.top + mark.h > 1.01 ||
        Math.abs(mark.x) > 1e7 ||
        Math.abs(mark.y) > 1e7 ||
        mark.width < 0 ||
        mark.height < 0 ||
        mark.width > 1e7 ||
        mark.height > 1e7 ||
        !/^#[\da-f]{6}$/i.test(mark.color) ||
        typeof mark.text !== "string" ||
        mark.text.length > 10000
      )
        throw new Error("Workspace annotations are invalid.");
      if (
        C.shapeKinds.includes(mark.kind) &&
        (!(mark.stroke >= 0.25 && mark.stroke <= 30) ||
          mark.width <= 0 ||
          mark.height <= 0 ||
          ((mark.kind === "pen" || mark.points !== undefined) &&
            (!Array.isArray(mark.points) ||
              mark.points.length < 2 ||
              mark.points.length > 2000 ||
              (mark.kind !== "pen" && mark.points.length !== 2) ||
              !mark.points.every(
                (point) =>
                  Array.isArray(point) &&
                  point.length === 2 &&
                  point.every(
                    (coordinate) =>
                      Number.isFinite(coordinate) &&
                      coordinate >= 0 &&
                      coordinate <= 1,
                  ),
              ))))
      )
        throw new Error("Workspace drawing annotations are invalid.");
      if (
        ["signature", "image"].includes(mark.kind) &&
        (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(mark.data) ||
          mark.data.length > 15 * 1024 * 1024)
      )
        throw new Error("Workspace image annotations are invalid.");
    }
  }
}
async function readProjectFile(file) {
  if (file.size > 250 * 1024 * 1024)
    throw new Error("Workspace archive exceeds 250 MB.");
  let expanded = 0;
  const files = fflate.unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (entry) => {
      expanded += entry.originalSize || 0;
      if (expanded > 300 * 1024 * 1024)
        throw new Error("Workspace expands beyond 300 MB.");
      return (
        entry.name === "workspace.json" ||
        /^sources\/\d+\.bin$/.test(entry.name)
      );
    },
  });
  if (
    !files["workspace.json"] ||
    files["workspace.json"].length > 50 * 1024 * 1024
  )
    throw new Error("Workspace manifest is missing or oversized.");
  const manifest = JSON.parse(
    new TextDecoder().decode(files["workspace.json"]),
  );
  return { manifest, files };
}
async function openProject(file, recovered = null) {
  if ((!file && !recovered) || busy) return false;
  let restoredWorkspace = false;
  setBusy(true);
  const loaded = [];
  try {
    const { manifest, files } = recovered || await readProjectFile(file);
    validateProject(manifest, files);
    for (const descriptor of manifest.sources) {
      if (taskController.signal.aborted)
        throw new DOMException("Processing cancelled.", "AbortError");
      const source = {
        ...descriptor,
        bytes: files[descriptor.path],
        size: files[descriptor.path].length,
      };
      if (source.kind === "pdf") {
        source.doc = await P.PDFDocument.load(source.bytes.slice());
        source.viewer = await pdfjs.getDocument({
          data: source.bytes.slice(),
          standardFontDataUrl: "../../pdfjs/web/standard_fonts/",
          cMapUrl: "../../pdfjs/web/cmaps/",
          cMapPacked: true,
          wasmUrl: "../../pdfjs/web/wasm/",
        }).promise;
      } else {
        const bitmap = await createImageBitmap(new Blob([source.bytes]));
        if (bitmap.width * bitmap.height > 40e6) {
          bitmap.close();
          throw new Error("A workspace image exceeds 40 megapixels.");
        }
        const canvas = el("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext("2d").drawImage(bitmap, 0, 0);
        bitmap.close();
        source.data = canvas.toDataURL("image/png");
        source.width = canvas.width;
        source.height = canvas.height;
        canvas.width = canvas.height = 1;
      }
      loaded.push(source);
    }
    const restored = manifest.pages.map((page) => {
      const source = loaded.find((source) => source.id === page.source);
      if (page.index >= (source.doc?.getPageCount() || 1))
        throw new Error("A workspace page points outside its document.");
      return { ...page, source };
    });
    if (taskController.signal.aborted)
      throw new DOMException("Processing cancelled.", "AbortError");
    ++renderVersion;
    closePreview();
    for (const source of sources) await source.viewer?.destroy();
    sources = loaded;
    pages = restored;
    feedbackPins = manifest.feedbackPins || [...defaultPins];
    rubric = manifest.rubric || [];
    activeQuestion = null;
    delete $("rubric-rows").dataset.state;
    currentPin = feedbackPins.includes(manifest.currentPin) ? manifest.currentPin : feedbackPins[0];
    pageHistory = [];
    thumbnailCache.clear();
    pageWindow = 0;
    lastResult = null;
    if (resultURL) URL.revokeObjectURL(resultURL);
    resultURL = null;
    $("result-card").hidden = true;
    $("analysis-panel").hidden = true;
    $("search-results").hidden = true;
    chooseTool(tools.find((item) => item.id === manifest.tool) || tools[0]);
    restoreSettings(manifest.settings);
    $("output-name").value = C.safeName(manifest.output);
    renderFiles();
    renderPages();
    restoredWorkspace = true;
    status(
      "Workspace restored. Your page arrangement and placed marks are ready.",
    );
  } catch (error) {
    for (const source of loaded)
      if (!sources.includes(source)) await source.viewer?.destroy();
    status(friendlyError(error), true);
  } finally {
    setBusy(false);
    $("open-project").value = "";
  }
  return restoredWorkspace;
}
const recipes = {
  review: { name: "Document review", steps: ["compare", "edit", "sign"] },
  scan: { name: "Scanned documents", steps: ["scan", "ocr", "pdf-word"] },
  print: { name: "Print & share", steps: ["booklet", "compress", "protect"] },
};
function renderRecipe() {
  $("recipe-bar").hidden = !recipe;
  if (!recipe) {
    if ($("next-recipe")) $("next-recipe").hidden = true;
    return;
  }
  $("recipe-label").textContent = recipe.name;
  $("recipe-steps").replaceChildren();
  for (const id of recipe.steps) {
    const item = tools.find((t) => t.id === id),
      button = el(
        "button",
        `recipe-step${tool.id === id ? " current" : ""}`,
        item.name,
      );
    button.addEventListener("click", () => {
      if (!busy) chooseTool(item);
    });
    $("recipe-steps").append(button);
  }
  const index = recipe.steps.indexOf(tool.id),
    next = recipe.steps[index + 1];
  if ($("next-recipe")) {
    $("next-recipe").hidden =
      !next ||
      !lastResult ||
      lastResult.toolId !== tool.id ||
      lastResult.mime !== "application/pdf" ||
      lastResult.protected;
    $("next-recipe").textContent = next
      ? `Continue to ${tools.find((t) => t.id === next).name} →`
      : "";
  }
}
async function continueWithResult(nextTool) {
  if (
    busy ||
    !lastResult ||
    lastResult.mime !== "application/pdf" ||
    lastResult.protected
  )
    return;
  const input =
    tool.id === "compare" && recipe === recipes.review
      ? { bytes: sources[1].bytes, name: sources[1].name }
      : lastResult;
  setBusy(true);
  let source;
  try {
    const bytes = input.bytes.slice();
    source = {
      id: crypto.randomUUID(),
      name: input.name.replace(/\.[^.]+$/, ".pdf"),
      bytes,
      size: bytes.length,
      kind: "pdf",
    };
    source.doc = await P.PDFDocument.load(bytes.slice());
    source.viewer = await pdfjs.getDocument({
      data: bytes.slice(),
      standardFontDataUrl: "../../pdfjs/web/standard_fonts/",
      cMapUrl: "../../pdfjs/web/cmaps/",
      cMapPacked: true,
      wasmUrl: "../../pdfjs/web/wasm/",
    }).promise;
    if (taskController.signal.aborted)
      throw new DOMException("Processing cancelled.", "AbortError");
    ++renderVersion;
    closePreview();
    for (const old of sources) await old.viewer?.destroy();
    sources = [source];
    pages = Array.from({ length: source.doc.getPageCount() }, (_, index) =>
      newPage(source, index),
    );
    pageHistory = [];
    pageWindow = 0;
    thumbnailCache.clear();
    lastResult = null;
    if (resultURL) URL.revokeObjectURL(resultURL);
    resultURL = null;
    $("result-card").hidden = true;
    $("analysis-panel").hidden = true;
    $("search-results").hidden = true;
    $("search-count").textContent = "";
    chooseTool(
      nextTool ||
        tools.find(
          (item) =>
            item.id ===
            (["images-pdf", "word-pdf", "compare", "unlock"].includes(tool.id)
              ? "organize"
              : tool.id),
        ),
    );
    renderFiles();
    renderPages();
    $("workspace").scrollIntoView({ behavior: "smooth" });
    status("Result is now the active document.");
  } catch (error) {
    if (source?.viewer && !sources.includes(source))
      await source.viewer.destroy();
    status(friendlyError(error), true);
  } finally {
    setBusy(false);
  }
}
async function searchPages() {
  if (busy) return;
  const query = value("page-search").trim().toLocaleLowerCase();
  $("search-results").replaceChildren();
  if (!query) {
    $("search-results").hidden = true;
    $("search-count").textContent = "";
    return;
  }
  setBusy(true);
  const matches = [];
  try {
    for (let i = 0; i < pages.length; i++) {
      announceProgress(i + 1, pages.length);
      const entry = pages[i];
      if (entry.source.kind !== "pdf") continue;
      const text = await extractText(entry),
        index = text.toLocaleLowerCase().indexOf(query);
      if (index >= 0) {
        matches.push(i);
        const button = el("button", "search-result"),
          line = el("strong", "", `Page ${i + 1} · ${entry.source.name}`),
          snippet = el(
            "span",
            "",
            text.slice(Math.max(0, index - 45), index + query.length + 75),
          );
        button.append(line, snippet);
        button.addEventListener("click", () => openPreview(entry));
        $("search-results").append(button);
      }
    }
    $("search-count").textContent = `${matches.length} matching pages`;
    $("search-results").hidden = false;
    if (!matches.length)
      $("search-results").append(
        el(
          "p",
          "option-note",
          "No matching text. Scanned pages may need OCR first.",
        ),
      );
    status("Document search complete. Click a result to open its page.");
  } catch (error) {
    status(friendlyError(error), true);
  } finally {
    setBusy(false);
  }
}
$("file-input").addEventListener("change", (event) =>
  addFiles(Array.from(event.target.files)),
);
$("add-files").addEventListener("click", () => $("file-input").click());
$("clear").addEventListener("click", clearWorkspace);
$("run").addEventListener("click", run);
$("search").addEventListener("input", renderTools);
document.querySelectorAll("[data-category]").forEach((button) =>
  button.addEventListener("click", () => {
    category = button.dataset.category;
    document.querySelectorAll("[data-category]").forEach((b) => {
      b.classList.toggle("active", b === button);
      b.setAttribute("aria-pressed", String(b === button));
    });
    renderTools();
  }),
);
$("theme").addEventListener("click", () => {
  const theme =
    document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("theme-preference", theme);
});
for (const [id, selected] of [
  ["select-all", true],
  ["select-none", false],
])
  $(id).addEventListener("click", () => {
    rememberPages();
    pages.forEach((p) => (p.selected = selected));
    if ($("page-ranges")) $("page-ranges").value = "";
    renderPages();
    updateSummary();
  });
$("undo-pages").addEventListener("click", async () => {
  if (!pageHistory.length || busy) return;
  if (inlineText && !(await commitInlineText())) return;
  const previous = pageHistory.pop();
  if (previous.rotatedId) {
    const entry = pages.find((item) => item.id === previous.rotatedId);
    if (entry) {
      turnPage(entry, false);
      if (entry === activePage) openPreview(entry);
    }
    renderPages();
    updateSummary();
    status("Page rotation undone.");
    return;
  }
  pages = previous.pages;
  sources = previous.sources;
  closePreview();
  if ($("page-ranges")) $("page-ranges").value = "";
  renderFiles();
  renderPages();
  updateSummary();
  status("Last page arrangement restored.");
});
$("load-example").addEventListener("click", async () => {
  if (busy) return;
  try {
    const doc = await P.PDFDocument.create(),
      font = await doc.embedFont(P.StandardFonts.Helvetica);
    for (let i = 0; i < 3; i++) {
      const page = doc.addPage([595, 842]);
      page.drawRectangle({
        x: 0,
        y: 680,
        width: 595,
        height: 162,
        color: P.rgb(0.92, 0.94, 0.99),
      });
      page.drawText(
        [
          "Room for better ideas.",
          "A fresh perspective.",
          "Ready for what is next.",
        ][i],
        { x: 45, y: 740, size: 27, font, color: P.rgb(0.22, 0.28, 0.43) },
      );
      page.drawText(
        `PDF Studio / Sample page ${i + 1}\n\nThis is a sample document, created in your browser.\nTry rearranging pages, adding a note, or exporting a copy.\n\nYour documents stay on your device.`,
        { x: 45, y: 620, size: 13, font, lineHeight: 23 },
      );
    }
    await addFiles([
      new File([await doc.save()], "studio-example.pdf", {
        type: "application/pdf",
      }),
    ]);
  } catch (error) {
    status(friendlyError(error), true);
  }
});
$("prev-pages").addEventListener("click", () => {
  pageWindow--;
  renderPages();
});
$("next-pages").addEventListener("click", () => {
  pageWindow++;
  renderPages();
});
$("close-preview").addEventListener("click", async () => {
  if (!inlineText || (await commitInlineText())) closePreview();
});
$("undo-mark").addEventListener("click", () => stepMarkHistory("undo"));
$("redo-mark").addEventListener("click", () => stepMarkHistory("redo"));
function browseAnnotationPage(offset) {
  if (!activePage || busy) return;
  const neighbor = pages[pages.indexOf(activePage) + offset];
  if (neighbor) openPreview(neighbor);
}
$("previous-edit-page").addEventListener("click", () =>
  browseAnnotationPage(-1),
);
$("next-edit-page").addEventListener("click", () => browseAnnotationPage(1));
let ignorePlacementClick = false;
let fingerPan = null;
function eraseStroke(event) {
  const bounds = $("marks").getBoundingClientRect();
  const x = event.clientX - bounds.left, y = event.clientY - bounds.top;
  for (const mark of [...activePage.marks].reverse()) {
    if (!["pen", "line"].includes(mark.kind)) continue;
    const path = C.shapePaths(mark)[0].map(point => {
      const pdf = C.annotationPoint(mark, point);
      const [u, v] = previewViewport.convertToViewportPoint(pdf.x, pdf.y);
      return [u * bounds.width / previewViewport.width, v * bounds.height / previewViewport.height];
    });
    const radius = 7 + mark.stroke * bounds.width * previewViewport.scale / (2 * previewViewport.width);
    if (!path.slice(1).some(([bx, by], i) => {
      const [ax, ay] = path[i], dx = bx - ax, dy = by - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(x - ax - t * dx, y - ay - t * dy) <= radius;
    })) continue;
    saveMarkChange(activePage);
    activePage.marks.splice(activePage.marks.indexOf(mark), 1);
    selectMark(null);
    status("Stroke erased.");
    return;
  }
}
function snapTextEdge(value, axis, event, extent = 0) {
  if (event.altKey) return value;
  const dimension = axis === "x" ? "width" : "height";
  const margin = Math.min(0.1, 36 * previewViewport.scale / previewViewport[dimension]);
  const tolerance = 6 / $("marks").getBoundingClientRect()[dimension];
  for (const guide of [margin, 1 - margin]) {
    for (const edge of [value, value + extent]) {
      if (Math.abs(edge - guide) <= tolerance) {
        gesture.guides[axis] = guide;
        return value + guide - edge;
      }
    }
  }
  return value;
}
$("marks").addEventListener("pointerdown", (event) => {
  ignorePlacementClick = false;
  if (
    busy ||
    !previewViewport ||
    !pageTools.includes(tool.id) ||
    event.button !== 0
  )
    return;
  let kind = tool.id === "crop" ? "crop" : value("mark-kind");
  if (tool.id === "edit" && ["eraser", "pen"].includes(kind)) {
    if (event.pointerType === "touch" && !$("finger-ink").checked) {
      if (!fingerPan && !gesture) {
        fingerPan = {id: event.pointerId, x: event.clientX, y: event.clientY};
        $("marks").setPointerCapture(event.pointerId);
      }
      return;
    }
    if (kind === "eraser") {
      eraseStroke(event);
      return;
    }
    if (event.shiftKey || $("straight-stroke").getAttribute("aria-pressed") === "true") {
      kind = "line";
      $("straight-stroke").setAttribute("aria-pressed", "false");
    }
  }
  const origin = pointerPoint(event);
  if (inlineText || gesture) return;
  const resize = event.target.closest("[data-resize]")?.dataset.resize;
  const node = event.target.closest("[data-mark-index]");
  const mark = node ? activePage.marks[Number(node.dataset.markIndex)] : null;
  if (kind === "select" || (placingText() && mark?.kind === "text")) {
    if (
      !resize &&
      mark?.kind === "text" &&
      tool.id === "edit" &&
      lastTextClick?.mark === mark &&
      event.timeStamp - lastTextClick.time < 450
    ) {
      ignorePlacementClick = true;
      lastTextClick = null;
      startInlineText(mark);
      return;
    }
    selectMark(mark);
    if (!mark) return;
    gesture = { mark, origin, resize };
  } else if (placingText()) {
    gesture = { kind: "text-box", origin };
  } else {
    if (
      ![
        "rectangle",
        "ellipse",
        "line",
        "arrow",
        "pen",
        "highlight",
        "redact",
        "crop",
      ].includes(kind)
    )
      return;
    try {
      const stroke = C.shapeKinds.includes(kind)
        ? number("mark-stroke", 0.25, 30)
        : undefined;
      const crop = kind === "crop" && resize ? visibleCropArea() : null;
      gesture = {
        kind,
        origin,
        resize,
        crop,
        points: [origin],
        stroke,
        color: $("mark-color")?.value || "#000000",
      };
    } catch (error) {
      status(friendlyError(error), true);
      return;
    }
  }
  gesture.pointer = event.pointerId;
  $("marks").setPointerCapture(event.pointerId);
  $("marks").focus({ preventScroll: true });
});
$("marks").addEventListener("pointermove", (event) => {
  if (fingerPan?.id === event.pointerId) {
    const view = $("preview-stage").parentElement;
    const dx = fingerPan.x - event.clientX, dy = fingerPan.y - event.clientY;
    const previous = view.scrollTop;
    view.scrollBy(dx, dy);
    window.scrollBy(0, dy - (view.scrollTop - previous));
    fingerPan.x = event.clientX;
    fingerPan.y = event.clientY;
    return;
  }
  if (gesture?.pointer !== event.pointerId || !previewViewport || busy) return;
  const end = pointerPoint(event);
  const [dx, dy] = end.map((coordinate, i) => coordinate - gesture.origin[i]);
  if (!draftMark && Math.hypot(dx, dy) < 0.004) return;
  gesture.guides = {};
  if (gesture.kind === "text-box") {
    const startX = snapTextEdge(gesture.origin[0], "x", event);
    const endX = snapTextEdge(end[0], "x", event);
    draftMark = {
      kind: "text-box", left: Math.min(startX, endX),
      top: snapTextEdge(Math.min(gesture.origin[1], end[1]), "y", event),
      w: Math.abs(endX - startX), h: Math.max(0.02, Math.abs(dy)),
    };
  } else if (gesture.mark) {
    const mark = gesture.mark;
    if (mark.kind === "text" && gesture.resize) {
      const vertical = ["top", "bottom"].includes(gesture.resize);
      const start = vertical ? mark.top : mark.left;
      const finish = start + (vertical ? mark.h : mark.w);
      const axis = vertical ? "y" : "x";
      const dimension = vertical ? previewViewport.height : previewViewport.width;
      const minimum = Math.min(1, Math.max(12, mark.size) * previewViewport.scale / dimension);
      const leading = ["left", "top"].includes(gesture.resize);
      const delta = vertical ? dy : dx;
      const edge = snapTextEdge((leading ? start : finish) + delta, axis, event);
      const newStart = leading ? Math.max(0, Math.min(finish - minimum, edge)) : start;
      const newEnd = leading ? finish : Math.min(1, Math.max(start + minimum, edge));
      const resized = { ...mark, boxWidth: (newEnd - newStart) * dimension / previewViewport.scale };
      resized[vertical ? "top" : "left"] = newStart;
      if (sizeTextMark(resized, previewViewport)) draftMark = markGeometry(resized);
    } else if (gesture.resize) {
      let w = Math.min(1 - mark.left, Math.max(0.005, mark.w + dx));
      let h = Math.min(1 - mark.top, Math.max(0.005, mark.h + dy));
      if (["image", "signature"].includes(mark.kind)) {
        const factor = Math.max(
          0.03,
          1 + (dx * mark.w + dy * mark.h) / (mark.w ** 2 + mark.h ** 2),
        );
        const fit = Math.min(
          factor,
          (1 - mark.left) / mark.w,
          (1 - mark.top) / mark.h,
        );
        w = mark.w * fit;
        h = mark.h * fit;
      }
      draftMark = markGeometry({ ...mark, w, h });
    } else {
      const left = mark.kind === "text" ? snapTextEdge(mark.left + dx, "x", event, mark.w) : mark.left + dx;
      const top = mark.kind === "text" ? snapTextEdge(mark.top + dy, "y", event, mark.h) : mark.top + dy;
      draftMark = markGeometry({
        ...mark,
        left: Math.max(0, Math.min(1 - mark.w, left)),
        top: Math.max(0, Math.min(1 - mark.h, top)),
      });
    }
  } else if (gesture.crop) {
    const { left, top, w, h } = gesture.crop;
    if (gesture.resize === "start") {
      const x = Math.min(left + w - 0.005, Math.max(0, left + dx));
      const y = Math.min(top + h - 0.005, Math.max(0, top + dy));
      draftMark = {
        kind: "crop",
        left: x,
        top: y,
        w: left + w - x,
        h: top + h - y,
      };
    } else {
      draftMark = {
        kind: "crop",
        left,
        top,
        w: Math.max(0.005, Math.min(1 - left, w + dx)),
        h: Math.max(0.005, Math.min(1 - top, h + dy)),
      };
    }
  } else {
    const { kind, origin, color, stroke } = gesture;
    if (kind === "pen" && gesture.points.length < 2000) {
      const [lastX, lastY] = gesture.points.at(-1);
      if (Math.hypot(end[0] - lastX, end[1] - lastY) >= 0.001)
        gesture.points.push(end);
    }
    const points = kind === "pen" ? gesture.points : [origin, end];
    const left = Math.min(...points.map(([x]) => x));
    const top = Math.min(...points.map(([, y]) => y));
    const w = Math.max(0.001, Math.max(...points.map(([x]) => x)) - left);
    const h = Math.max(0.001, Math.max(...points.map(([, y]) => y)) - top);
    draftMark = markGeometry({
      kind,
      left,
      top,
      w,
      h,
      color,
      stroke,
      size: 18,
      text: "",
      data: null,
      ...(["pen", "line", "arrow"].includes(kind) && {
        points: points.map(([x, y]) => [(x - left) / w, (y - top) / h]),
      }),
    });
  }
  if (!gestureFrame)
    gestureFrame = requestAnimationFrame(() => {
      gestureFrame = 0;
      if (gesture) renderMarks();
    });
});
let gestureFrame = 0;
function finishGesture(event) {
  if (fingerPan?.id === event.pointerId) fingerPan = null;
  if (gesture?.pointer !== event.pointerId) return;
  const { mark: previous, kind, resize } = gesture;
  const result = draftMark;
  gesture = draftMark = null;
  if (previous && event.type === "pointerup") {
    ignorePlacementClick = true;
    lastTextClick =
      !result && previous.kind === "text"
        ? { mark: previous, time: event.timeStamp }
        : null;
  }
  if (event.type === "pointerup" && result && !busy) {
    ignorePlacementClick = true;
    if (kind === "text-box") {
      const width = result.w * previewViewport.width / previewViewport.scale;
      startInlineText(null, [result.left, result.top], width >= 12 ? width : undefined);
      return;
    }
    if (kind === "crop") {
      const { x, y, width, height } = pdfBounds(result);
      const box = activeCropBox();
      setCropMargins([
        box.y + box.height - y - height,
        box.x + box.width - x - width,
        y - box.y,
        x - box.x,
      ]);
      return;
    }
    saveMarkChange(activePage);
    if (previous) {
      activePage.marks[activePage.marks.indexOf(previous)] = result;
      selectMark(result);
    } else activePage.marks.push(result);
    status(
      previous ? (resize ? "Mark resized." : "Mark moved.") : "Mark added.",
    );
  }
  renderMarks();
}
for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
  $("marks").addEventListener(event, finishGesture);
$("marks").addEventListener("click", (event) => {
  if (!ignorePlacementClick) addMark(event);
  ignorePlacementClick = false;
});
let cursorX = 0.2,
  cursorY = 0.2;
$("marks").addEventListener("keydown", (event) => {
  if (
    !busy &&
    !inlineText &&
    activePage &&
    tool.id !== "crop" &&
    (event.ctrlKey || event.metaKey)
  ) {
    const key = event.key.toLowerCase();
    if (key === "z" || key === "y") {
      event.preventDefault();
      stepMarkHistory(key === "y" || event.shiftKey ? "redo" : "undo");
      return;
    }
  }
  const step = event.shiftKey ? 0.1 : 0.01;
  if (
    ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter", " "].includes(
      event.key,
    )
  )
    event.preventDefault();
  if (
    event.key === "F2" &&
    selectedMark?.kind === "text" &&
    tool.id === "edit"
  ) {
    event.preventDefault();
    startInlineText(selectedMark);
    return;
  }
  if (
    !busy &&
    (selectingMark() || (placingText() && selectedMark)) &&
    activePage &&
    previewViewport
  ) {
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      changeSelected("delete");
    }
    if (event.key === "Enter" || event.key === " ") {
      if (placingText()) {
        if (inlineText) commitInlineText(true);
        else if (selectedMark?.kind === "text") startInlineText(selectedMark);
        return;
      }
      const marks = activePage.marks.filter(canSelectMark);
      const next = marks.indexOf(selectedMark) + 1;
      selectMark(marks[next % marks.length] || null);
    }
    const delta = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }[event.key];
    if (selectedMark && delta) {
      const mark = selectedMark;
      const replacement = markGeometry({
        ...mark,
        left: Math.max(0, Math.min(1 - mark.w, mark.left + delta[0])),
        top: Math.max(0, Math.min(1 - mark.h, mark.top + delta[1])),
      });
      saveMarkChange(activePage);
      activePage.marks[activePage.marks.indexOf(mark)] = replacement;
      selectMark(replacement);
    }
    return;
  }
  if (event.key === "ArrowLeft") cursorX = Math.max(0, cursorX - step);
  if (event.key === "ArrowRight") cursorX = Math.min(0.98, cursorX + step);
  if (event.key === "ArrowUp") cursorY = Math.max(0, cursorY - step);
  if (event.key === "ArrowDown") cursorY = Math.min(0.98, cursorY + step);
  $("marks").style.setProperty("--cursor-x", `${cursorX * 100}%`);
  $("marks").style.setProperty("--cursor-y", `${cursorY * 100}%`);
  if (event.key === "Enter" || event.key === " ") {
    const rect = $("marks").getBoundingClientRect();
    addMark({
      clientX: rect.left + cursorX * rect.width,
      clientY: rect.top + cursorY * rect.height,
    });
  }
});
new ResizeObserver(() => {
  if (activePage) renderMarks();
}).observe($("preview-stage"));
for (const event of ["dragenter", "dragover"])
  $("workspace").addEventListener(event, (e) => {
    e.preventDefault();
    if (!busy) $("dropzone").classList.add("dragging");
  });
$("workspace").addEventListener("dragleave", (e) => {
  if (!$("workspace").contains(e.relatedTarget))
    $("dropzone").classList.remove("dragging");
});
$("workspace").addEventListener("drop", (e) => {
  e.preventDefault();
  $("dropzone").classList.remove("dragging");
  addFiles(Array.from(e.dataTransfer.files));
});
document.addEventListener("keydown", (e) => {
  if (
    !busy &&
    activePage &&
    ["PageUp", "PageDown"].includes(e.key) &&
    !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)
  ) {
    const index = pages.indexOf(activePage) + (e.key === "PageDown" ? 1 : -1);
    if (pages[index]) {
      e.preventDefault();
      openPreview(pages[index]);
    }
  }
  if (
    (e.key === "/" &&
      !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) ||
    (e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey) && !e.altKey)
  ) {
    e.preventDefault();
    $("search").focus();
    $("search").select();
  }
  if (e.key === "Escape") {
    if (gesture) {
      gesture = draftMark = null;
      ignorePlacementClick = true;
      renderMarks();
    } else if (inlineText) cancelInlineText();
    else if (placingText() && selectedMark && e.target === $("marks"))
      selectMark(null);
    else closePreview();
  }
  if (
    e.key === "Enter" &&
    (e.ctrlKey || e.metaKey) &&
    !busy &&
    !$("run").disabled
  ) {
    e.preventDefault();
    run();
  }
});
const cancelTask = el("button", "secondary", "Cancel processing");
cancelTask.id = "cancel-task";
cancelTask.hidden = true;
cancelTask.addEventListener("click", () => {
  taskController?.abort();
  status("Cancelling at the next processing boundary…");
});
$("progress").after(cancelTask);
const continueResult = el("button", "secondary", "Keep editing →");
continueResult.id = "continue-result";
continueResult.hidden = true;
continueResult.addEventListener("click", () => continueWithResult());
$("result-card").lastElementChild.append(continueResult);
const nextRecipe = el("button", "secondary");
nextRecipe.id = "next-recipe";
nextRecipe.hidden = true;
nextRecipe.addEventListener("click", () => {
  const next = recipe?.steps[recipe.steps.indexOf(tool.id) + 1];
  if (next) continueWithResult(tools.find((item) => item.id === next));
});
$("result-card").lastElementChild.append(nextRecipe);
$("show-all-tools").addEventListener("click", () => {
  catalogExpanded = !catalogExpanded;
  renderTools();
});
$("save-project").addEventListener("click", saveProject);
$("open-project").addEventListener("change", (event) =>
  openProject(event.target.files[0]),
);
$("save-preset").addEventListener("click", () => {
  const name = value("preset-name").trim() || `${tool.name} preset`;
  const preset = {
    id: crypto.randomUUID(),
    name: name.slice(0, 100),
    tool: tool.id,
    settings: captureSettings(),
  };
  presets = presets.filter((item) => item.name !== preset.name);
  presets.push(preset);
  if (presets.length > 30) presets.shift();
  localStorage.setItem("pdf-studio-presets", JSON.stringify(presets));
  renderPresets();
  $("presets").value = preset.id;
  status(`Saved: ${preset.name}. No files, passwords or signatures.`);
});
$("presets").addEventListener("change", () => {
  if (busy) return;
  const preset = presets.find((item) => item.id === value("presets"));
  if (!preset) return;
  const next = tools.find((item) => item.id === preset.tool);
  if (!next) return;
  chooseTool(next);
  restoreSettings(preset.settings);
  $("workspace").scrollIntoView({ behavior: "smooth" });
  status(
    `Applied preset: ${preset.name}. Add files or use the current workspace.`,
  );
});
$("delete-preset").addEventListener("click", () => {
  presets = presets.filter((item) => item.id !== value("presets"));
  localStorage.setItem("pdf-studio-presets", JSON.stringify(presets));
  renderPresets();
});
$("search-pages").addEventListener("click", searchPages);
async function insertBlankPage(before) {
  if (busy || !pages.length) return;
  const chosen = pages.flatMap((page, index) => (page.selected ? [index] : []));
  const at = chosen.length
    ? before
      ? chosen[0]
      : chosen[chosen.length - 1] + 1
    : pages.length;
  const neighbour = pages[before ? at : at - 1] || pages[at] || pages[0];
  if (neighbour.source.kind !== "pdf") return;
  setBusy(true);
  try {
    const original = neighbour.source.doc.getPage(neighbour.index),
      box = original.getCropBox(),
      turn =
        (((original.getRotation().angle + neighbour.rotation) % 360) + 360) % 360,
      [width, height] =
        turn % 180 ? [box.height, box.width] : [box.width, box.height];
    const blank = await P.PDFDocument.create();
    blank.addPage([width, height]);
    const bytes = await blank.save();
    const source = {
      id: crypto.randomUUID(),
      name: "Blank page",
      size: bytes.length,
      bytes,
      kind: "pdf",
      doc: await P.PDFDocument.load(bytes.slice()),
      viewer: await pdfjs.getDocument({
        data: bytes.slice(),
        standardFontDataUrl: "../../pdfjs/web/standard_fonts/",
        isEvalSupported: false,
      }).promise,
    };
    rememberPages();
    sources.push(source);
    const page = newPage(source, 0);
    pages.splice(at, 0, page);
    if ($("page-ranges")) $("page-ranges").value = "";
    closePreview();
    renderFiles();
    renderPages();
    updateSummary();
    status(`Blank page inserted as page ${at + 1}.`);
  } catch (error) {
    status(friendlyError(error), true);
  } finally {
    setBusy(false);
  }
}
$("blank-page").addEventListener("click", (event) =>
  insertBlankPage(event.shiftKey || event.altKey),
);
// Rail keyboard: Ctrl/Cmd+K or "/" to search, arrows through the tool grid.
function toolCards() {
  return [...document.querySelectorAll("#tool-grid .tool-card")];
}
function gridColumns() {
  return Math.max(
    1,
    getComputedStyle($("tool-grid")).gridTemplateColumns.split(" ").filter(Boolean)
      .length,
  );
}
$("search").addEventListener("keydown", (event) => {
  const cards = toolCards();
  if (event.key === "ArrowDown" && cards.length) {
    event.preventDefault();
    cards[0].focus();
  } else if (event.key === "Enter" && cards.length) {
    event.preventDefault();
    cards[0].click();
  } else if (event.key === "Escape" && $("search").value) {
    event.preventDefault();
    event.stopPropagation();
    $("search").value = "";
    renderTools();
  }
});
$("tool-grid").addEventListener("keydown", (event) => {
  const cards = toolCards(),
    index = cards.indexOf(document.activeElement);
  if (index < 0) return;
  const columns = gridColumns(),
    step = {
      ArrowRight: 1,
      ArrowLeft: -1,
      ArrowDown: columns,
      ArrowUp: -columns,
      Home: -index,
      End: cards.length - 1 - index,
    }[event.key];
  if (step === undefined) return;
  event.preventDefault();
  const next = index + step;
  if (next < 0 && event.key === "ArrowUp") $("search").focus();
  else cards[Math.min(cards.length - 1, Math.max(0, next))].focus();
});
$("page-search").addEventListener("keydown", (event) => {
  if (event.key === "Enter") searchPages();
});
for (const [id, action] of [
  ["reverse-pages", () => pages.reverse()],
  [
    "odd-pages",
    () => pages.forEach((page, index) => (page.selected = index % 2 === 0)),
  ],
  [
    "even-pages",
    () => pages.forEach((page, index) => (page.selected = index % 2 === 1)),
  ],
])
  $(id).addEventListener("click", () => {
    if (busy) return;
    rememberPages();
    action();
    if ($("page-ranges")) $("page-ranges").value = "";
    closePreview();
    renderPages();
    updateSummary();
  });
document.querySelectorAll("[data-recipe]").forEach((button) =>
  button.addEventListener("click", () => {
    if (busy) return;
    recipe = recipes[button.dataset.recipe];
    chooseTool(tools.find((item) => item.id === recipe.steps[0]));
    $("workspace").scrollIntoView({ behavior: "smooth" });
  }),
);
$("close-recipe").addEventListener("click", () => {
  recipe = null;
  renderRecipe();
});
$("zoom-in").addEventListener("click", () =>
  setPreviewZoom(previewZoom + 0.25),
);
$("zoom-out").addEventListener("click", () =>
  setPreviewZoom(previewZoom - 0.25),
);
$("zoom-fit").addEventListener("click", () => setPreviewZoom(1));
$("zoom-in").replaceChildren(uiIcon("plus"));
$("zoom-out").replaceChildren(uiIcon("minus"));
$("theme").replaceChildren(uiIcon("theme"));
document.querySelector(".brand-mark").replaceChildren(uiIcon("file"));
document.querySelector(".search>span").replaceChildren(uiIcon("search"));
document.querySelector(".upload-icon").replaceChildren(uiIcon("upload"));
document
  .querySelectorAll("[data-recipe]")
  .forEach((button) =>
    button.prepend(
      toolIcon(
        { review: "compare", scan: "ocr", print: "booklet" }[
          button.dataset.recipe
        ],
      ),
    ),
  );
const refreshOutputPreview = createOutputPreview({
  host: $("output-preview"),
  getState: () => ({ tool: tool.id, entries: pages.filter((entry) => entry.selected) }),
  value, number, sheetSettings, withRenderedEntries, extractText,
  async renderDocument(document) {
    const viewer = await pdfjs.getDocument({
      data: await document.save(),
      standardFontDataUrl: "../../pdfjs/web/standard_fonts/",
      cMapUrl: "../../pdfjs/web/cmaps/",
      cMapPacked: true,
      wasmUrl: "../../pdfjs/web/wasm/",
    }).promise;
    try {
      const images = [];
      for (let index = 0; index < viewer.numPages; index++) {
        const { canvas } = await renderedPage({ source: { viewer }, index, rotation: 0 }, 72);
        images.push(canvas);
      }
      return images;
    } finally {
      await viewer.destroy();
    }
  },
});
$("options").addEventListener("input", refreshOutputPreview);
$("options").addEventListener("change", refreshOutputPreview);
const draftRecovery = attachDraftRecovery({
  editing: () => !!sources.length,
  busy: () => busy,
  snapshot() {
    const project = buildProject();
    const scroll = $("preview-stage").parentElement;
    const view = {
      page: activePage?.id, pageWindow, zoom: previewZoom,
      left: scroll.scrollLeft, top: scroll.scrollTop,
      selected: activePage?.marks.indexOf(selectedMark),
      text: inlineText && {
        value: inlineText.input.value, left: inlineText.mark.left, top: inlineText.mark.top,
        original: activePage.marks.indexOf(inlineText.original), boxWidth: inlineText.mark.boxWidth,
      },
    };
    return { ...project, view };
  },
  async restore(project) {
    if (!await openProject(null, project)) return false;
    const view = project.view || {};
    pageWindow = Math.max(0, Math.min(Math.floor((pages.length - 1) / 24), Math.trunc(view.pageWindow) || 0));
    await renderPages();
    const entry = pages.find(item => item.id === view.page);
    if (entry) {
      await openPreview(entry);
      if (Number.isFinite(view.zoom)) setPreviewZoom(view.zoom);
      if (entry.marks[view.selected]) selectMark(entry.marks[view.selected]);
      if (view.text && typeof view.text.value === "string" && tool.id === "edit") {
        startInlineText(entry.marks[view.text.original] || null, [view.text.left, view.text.top], view.text.boxWidth);
        if (inlineText) {
          inlineText.input.value = view.text.value;
          layoutInlineText();
        }
      }
      $("preview-stage").parentElement.scrollTo(view.left || 0, view.top || 0);
    }
    return true;
  },
});
for (const event of ["input", "click"]) {
  $("workspace").addEventListener(event, ({ target }) => {
    if (!target.closest("#draft-recovery")) draftRecovery.changed();
  });
}
$("preview-stage").parentElement.addEventListener("scroll", draftRecovery.changed, { passive: true });
renderPresets();
chooseTool(tools[0]);
clearTimeout(window.pdfStudioBootTimer);
$("boot-screen").classList.add("leaving");
setTimeout(() => $("boot-screen").remove(), 400);
