// PDF.js reports each text run's baseline, advance and font metrics in page units.
// Split its advance between words using the same font, including intervening spaces.
export function wordBoxes(content, viewport, transform) {
  const ctx = document.createElement("canvas").getContext("2d");
  const words = [];
  for (const run of content.items) {
    if (!run.str?.trim()) continue;
    const style = content.styles[run.fontName] || {};
    const matrix = transform(viewport.transform, run.transform);
    const height = Math.hypot(matrix[2], matrix[3]);
    const angle = Math.atan2(matrix[1], matrix[0]) + (style.vertical ? Math.PI / 2 : 0);
    const advance = (style.vertical ? run.height : run.width) * viewport.scale;
    if (!height || !advance) continue;
    const ascent = style.ascent ?? (style.descent ? 1 + style.descent : 0.8);
    const c = Math.cos(angle), s = Math.sin(angle);
    ctx.font = `100px ${style.fontFamily || "sans-serif"}`;
    const pieces = run.str.match(/\s+|\S+/gu);
    const widths = pieces.map(piece => ctx.measureText(piece).width);
    const total = widths.reduce((sum, n) => sum + n, 0);
    if (!total) continue;
    let cursor = run.dir === "rtl" ? advance : 0;
    pieces.forEach((piece, i) => {
      const width = advance * widths[i] / total;
      const start = run.dir === "rtl" ? cursor - width : cursor;
      cursor += run.dir === "rtl" ? -width : width;
      if (!piece.trim()) return;
      const corner = (x, y) => [
        (matrix[4] + x * c - y * s) / viewport.width,
        (matrix[5] + x * s + y * c) / viewport.height,
      ];
      const top = -height * ascent;
      const points = [corner(start, top), corner(start + width, top),
        corner(start, top + height), corner(start + width, top + height)];
      const left = Math.max(0, Math.min(...points.map(p => p[0])));
      const right = Math.min(1, Math.max(...points.map(p => p[0])));
      const upper = Math.max(0, Math.min(...points.map(p => p[1])));
      const lower = Math.min(1, Math.max(...points.map(p => p[1])));
      if (right > left && lower > upper) words.push({
        text: piece, left, top: upper, w: right - left, h: lower - upper,
        baseline: [corner(start, height * 0.07), corner(start + width, height * 0.07)],
      });
    });
  }
  return words;
}

export function createWordSelection(host, commit) {
  let words = [], start = 0, end = 0, pointer = null, generation = 0, current;
  function paint() {
    for (let i = 0; i < host.children.length; i++)
      host.children[i].classList.toggle("word-active", i >= Math.min(start, end) && i <= Math.max(start, end));
  }
  function apply() {
    if (words.length) commit(words.slice(Math.min(start, end), Math.max(start, end) + 1));
    host.querySelectorAll(".word-active").forEach(node => node.classList.remove("word-active"));
  }
  host.onpointerdown = event => {
    if (event.button !== 0 || event.target.dataset.word === undefined) return;
    start = end = Number(event.target.dataset.word);
    pointer = event.pointerId;
    host.setPointerCapture(pointer);
    host.focus({preventScroll:true});
    paint();
  };
  host.onpointermove = event => {
    if (pointer !== event.pointerId) return;
    const target = document.elementFromPoint(event.clientX, event.clientY);
    if (target?.parentElement === host && Number(target.dataset.word) !== end) {
      end = Number(target.dataset.word);
      paint();
    }
  };
  host.onpointerup = event => {
    if (pointer !== event.pointerId) return;
    pointer = null;
    apply();
  };
  host.onpointercancel = () => { pointer = null; host.querySelectorAll(".word-active").forEach(n => n.classList.remove("word-active")); };
  host.onkeydown = event => {
    if (!words.length) return;
    if (["ArrowRight", "ArrowLeft"].includes(event.key)) {
      end = Math.max(0, Math.min(words.length - 1, end + (event.key === "ArrowLeft" ? -1 : 1)));
      if (!event.shiftKey) start = end;
      paint();
    } else if (event.key === "Enter") apply();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  return async function show(viewport, load, notify) {
    host.hidden = !viewport;
    if (current === viewport) return;
    const ticket = ++generation;
    current = viewport;
    words = [];
    start = end = 0;
    pointer = null;
    host.replaceChildren();
    if (!viewport) return;
    try {
      const boxes = await load();
      if (generation !== ticket) return;
      words = boxes;
      const fragment = document.createDocumentFragment();
      for (const [i, word] of words.entries()) {
        const span = document.createElement("span");
        span.dataset.word = i;
        span.textContent = word.text;
        Object.assign(span.style, {left: word.left * 100 + "%", top: word.top * 100 + "%",
          width: word.w * 100 + "%", height: word.h * 100 + "%"});
        fragment.append(span);
      }
      host.append(fragment);
      if (!words.length) notify("This page has no selectable words. Use the area highlighter for handwriting or scans.");
    } catch (error) {
      if (generation === ticket) notify(error.message);
    }
  };
}
