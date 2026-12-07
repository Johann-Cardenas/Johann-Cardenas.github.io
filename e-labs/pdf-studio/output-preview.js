const supported = new Set([
  "booklet",
  "nup",
  "resize",
  "scan",
  "compress",
  "pdf-images",
  "pdf-word",
  "text",
  "word-pdf",
  "images-pdf",
]);

export function imagePlacement(source, mode) {
  let width, height;
  if (mode === "fit") {
    const ratio = Math.min(1, 14400 / Math.max(source.width, source.height));
    width = source.width * ratio * 0.75;
    height = source.height * ratio * 0.75;
  } else [width, height] = mode === "a4" ? [595.28, 841.89] : [612, 792];
  const margin = mode === "fit" ? 0 : 24;
  const scale = Math.min(
    (width - 2 * margin) / source.width,
    (height - 2 * margin) / source.height,
  );
  const w = source.width * scale,
    h = source.height * scale;
  return {
    width,
    height,
    box: { width: w, height: h, x: (width - w) / 2, y: (height - h) / 2 },
  };
}

function node(tag, text) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  return element;
}

function button(text, action) {
  const control = node("button", text);
  control.type = "button";
  control.className = "secondary";
  control.addEventListener("click", action);
  return control;
}

async function jpeg(canvas, quality) {
  const blob = await new Promise((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", quality),
  );
  if (!blob)
    throw new Error("Could not preview this image at the selected resolution.");
  const bitmap = await createImageBitmap(blob);
  canvas.getContext("2d").drawImage(bitmap, 0, 0);
  bitmap.close();
}

async function sheetSample(entries, settings, renderDocument) {
  const booklet = settings.mode === "booklet";
  const sides = booklet
    ? globalThis.PDFStudioPremium.bookletOrder(entries.length).slice(0, 2)
    : [
        Array.from({ length: settings.count }, (_, i) =>
          i < entries.length ? i : null,
        ),
      ];
  const slots = sides.flat();
  const used = slots.filter((i) => i !== null).map((i) => entries[i]);
  const input = await globalThis.PDFStudioCore.assemble(used);
  await globalThis.PDFStudioCore.applyMarks(input, used);
  slots.forEach((i, slot) => {
    if (i === null) input.insertPage(slot);
  });
  const output = await globalThis.PDFStudioPremium.impose(input, {
    ...settings,
    mode: "nup",
  });
  const images = await renderDocument(output);
  const group = node("div");
  sides.forEach((side, i) => {
    const figure = node("figure");
    const label = side
      .map((index) => (index === null ? "Blank" : "Page " + (index + 1)))
      .join(" · ");
    const name = booklet ? "Sheet 1 " + (i ? "back" : "front") : "Sheet 1";
    figure.append(node("figcaption", name + " — " + label), images[i]);
    group.append(figure);
  });
  return group;
}

function inspectImage(before, after, caption) {
  const container = node("div"),
    controls = node("div"),
    viewport = node("div");
  controls.className = "sample-controls";
  viewport.className = "sample-viewport";
  viewport.tabIndex = 0;
  viewport.setAttribute("aria-label", "Page detail, scroll when zoomed");
  if (before) {
    const select = (showAfter) => {
      before.hidden = showAfter;
      after.hidden = !showAfter;
      original.setAttribute("aria-pressed", String(!showAfter));
      result.setAttribute("aria-pressed", String(showAfter));
    };
    const original = button("Before", () => select(false));
    const result = button("After", () => select(true));
    controls.append(original, result);
    viewport.append(before);
    select(true);
  }
  const zoom = node("select");
  zoom.setAttribute("aria-label", "Output preview zoom");
  for (const [value, label] of [
    ["100%", "Fit width"],
    ["200%", "2×"],
    ["400%", "4×"],
    ["800%", "8×"],
  ]) {
    zoom.add(new Option(label, value));
  }
  zoom.onchange = () =>
    viewport.style.setProperty("--sample-width", zoom.value);
  controls.append(zoom);
  viewport.append(after);
  container.append(node("p", caption), controls, viewport);
  return container;
}

export function createOutputPreview({
  host,
  getState,
  value,
  number,
  sheetSettings,
  withRenderedEntries,
  extractText,
  renderDocument,
}) {
  let version = 0,
    timer,
    running = false,
    pending = false;
  let index = 0,
    previousTool,
    displayedEntry;
  const refresh = () => {
    version++;
    clearTimeout(timer);
    const { tool, entries } = getState();
    if (tool !== previousTool) {
      index = 0;
      displayedEntry = null;
      host.replaceChildren();
    }
    previousTool = tool;
    const kind = tool === "images-pdf" ? "image" : "pdf";
    host.hidden =
      !supported.has(tool) ||
      !entries.length ||
      entries.some(
        (entry) =>
          entry.source.kind !== kind ||
          entry.marks.some((m) => m.kind === "redact"),
      );
    if (host.hidden) {
      host.replaceChildren();
      displayedEntry = null;
      pending = false;
      return;
    }
    if (!host.childElementCount) host.append(node("p", "Preparing preview…"));
    host.setAttribute("aria-busy", "true");
    timer = setTimeout(() => {
      pending = true;
      if (!running) drain();
    }, 120);
  };

  async function drain() {
    running = true;
    while (pending) {
      pending = false;
      const id = version;
      const { tool, entries } = getState();
      index = Math.max(0, Math.min(index, entries.length - 1));
      const entry = entries[index];
      try {
        const content = node("div");
        content.append(node("h4", "Output preview"));
        if (["booklet", "resize", "nup"].includes(tool)) {
          content.append(
            await sheetSample(entries, sheetSettings(), renderDocument),
          );
        } else {
          const nav = node("div");
          nav.className = "sample-controls";
          nav.append(
            node("strong", "Page " + (index + 1) + " of " + entries.length),
          );
          if (entries.length > 1) {
            const previous = button("Previous", () => {
              index--;
              refresh();
            });
            const next = button("Next", () => {
              index++;
              refresh();
            });
            previous.disabled = index === 0;
            next.disabled = index === entries.length - 1;
            nav.append(previous, next);
          }
          content.append(nav, await samplePage(tool, entry));
        }
        if (id === version) {
          const oldView = host.querySelector(".sample-viewport");
          const newView = content.querySelector(".sample-viewport");
          const restore = oldView && newView && displayedEntry === entry.id;
          const left = oldView?.scrollLeft,
            top = oldView?.scrollTop;
          if (restore) {
            const zoom = content.querySelector("select");
            zoom.value = host.querySelector("select").value;
            zoom.onchange();
            if (
              host.querySelector('button[aria-pressed="true"]')?.textContent ===
              "Before"
            )
              content.querySelector("button[aria-pressed]")?.click();
          }
          host.replaceChildren(content);
          if (restore) newView.scrollTo(left, top);
          displayedEntry = entry.id;
        }
      } catch (error) {
        if (id === version)
          host.replaceChildren(
            node("p", "Preview unavailable. " + error.message),
          );
      } finally {
        if (id === version) host.setAttribute("aria-busy", "false");
      }
    }
    running = false;
  }

  async function samplePage(tool, entry) {
    if (tool === "text" || tool === "pdf-word") {
      const content = await extractText(entry);
      return node(
        "pre",
        content ||
          "This page has no selectable text. Use OCR to recognize scanned text.",
      );
    }
    if (tool === "images-pdf") {
      const doc = await globalThis.PDFLib.PDFDocument.create();
      const { width, height, box } = imagePlacement(
        entry.source,
        value("image-page"),
      );
      const page = doc.addPage([width, height]);
      page.drawImage(await doc.embedPng(entry.source.data), box);
      page.setRotation(globalThis.PDFLib.degrees(entry.rotation));
      const [canvas] = await renderDocument(doc);
      return inspectImage(null, canvas, "Converted PDF page");
    }
    const compression = tool === "compress" && value("compression");
    const scan = tool === "scan" && {
      mode: value("scan-mode"),
      contrast: number("scan-contrast", 0, 100),
      threshold: number("scan-threshold", 0, 255),
    };
    const dpi = tool === "pdf-images" ? Number(value("image-dpi")) : 144;
    const jpg = tool === "pdf-images" && value("image-format") === "jpeg";
    return withRenderedEntries([entry], async (render) => {
      const { canvas } = await render(entry, dpi);
      if (scan) {
        const after = node("canvas");
        after.width = canvas.width;
        after.height = canvas.height;
        const pixels = canvas
          .getContext("2d")
          .getImageData(0, 0, canvas.width, canvas.height);
        globalThis.PDFStudioPremium.cleanScan(
          pixels.data,
          scan.mode,
          scan.contrast,
          scan.threshold,
        );
        after.getContext("2d").putImageData(pixels, 0, 0);
        return inspectImage(canvas, after, "Scan cleanup");
      }
      if (compression && compression !== "lossless") {
        const small = compression === "small";
        const { canvas: after } = await render(entry, small ? 72 : 120);
        await jpeg(after, small ? 0.5 : 0.75);
        return inspectImage(
          canvas,
          after,
          small ? "72 dpi · JPEG 50%" : "120 dpi · JPEG 75%",
        );
      }
      if (jpg) await jpeg(canvas, 0.9);
      const caption =
        tool === "pdf-images"
          ? (jpg ? "JPG" : "PNG") +
            " · " +
            canvas.width +
            " × " +
            canvas.height +
            " px"
          : compression
            ? "Structural optimization preserves page appearance."
            : "Converted PDF page";
      return inspectImage(null, canvas, caption);
    });
  }
  return refresh;
}
