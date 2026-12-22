/* PDF Studio document inspection: split plans, hidden data, attachments and
   embedded images. Pure functions over PDF-LIB documents, so Node can test them. */
(function (root) {
  "use strict";
  const L = () => root.PDFLib;
  const N = (name) => L().PDFName.of(name);
  const is = (value, type) => value instanceof L()[type];

  /* ---------- split ranges and bookmarks ---------- */

  // "1-3, 5, 8-" -> [{ first, last, label }] (0-based, inclusive). "8-" runs to
  // the last page and "-3" starts at the first.
  function parseSplitRanges(value, count) {
    const input = String(value ?? "").trim();
    if (!input) throw new Error("Enter ranges such as 1-3, 5, 8-.");
    const parts = input.split(",");
    if (parts.length > 1000) throw new Error("Use at most 1,000 ranges.");
    return parts.map((part) => {
      const text = part.trim();
      const match = text.match(/^(\d+)?\s*(-)?\s*(\d+)?$/);
      if (
        !text ||
        !match ||
        (!match[1] && !match[3]) ||
        (match[1] && match[3] && !match[2])
      )
        throw new Error("Use ranges such as 1-3, 5, 8-.");
      const first = match[1] ? Number(match[1]) : 1;
      const last = match[2] ? (match[3] ? Number(match[3]) : count) : first;
      if (first < 1 || last > count || first > count)
        throw new Error(`Pages run from 1 to ${count}.`);
      if (first > last) throw new Error(`${text} runs backwards.`);
      return {
        first: first - 1,
        last: last - 1,
        label: first === last ? String(first) : `${first}-${last}`,
      };
    });
  }

  function text(value) {
    if (is(value, "PDFString") || is(value, "PDFHexString"))
      return value.decodeText();
    if (is(value, "PDFName")) return value.decodeText();
    return "";
  }
  function number(dict, key, fallback) {
    const value = dict?.lookup?.(N(key));
    return is(value, "PDFNumber") ? value.asNumber() : fallback;
  }
  function dictOf(value) {
    if (is(value, "PDFDict")) return value;
    if (is(value, "PDFStream")) return value.dict;
    return null;
  }

  // Every [key, value] pair of a name tree, values left as references.
  function nameTree(context, node, out = [], seen = new Set(), depth = 0) {
    const dict = context.lookup(node);
    if (!is(dict, "PDFDict") || seen.has(dict) || depth > 32) return out;
    seen.add(dict);
    const names = dict.lookup(N("Names"));
    if (is(names, "PDFArray"))
      for (let i = 0; i + 1 < names.size(); i += 2)
        out.push([text(names.lookup(i)), names.get(i + 1)]);
    const kids = dict.lookup(N("Kids"));
    if (is(kids, "PDFArray"))
      for (let i = 0; i < kids.size(); i++)
        nameTree(context, kids.get(i), out, seen, depth + 1);
    return out;
  }

  function namedDestinations(doc) {
    const context = doc.context,
      map = new Map();
    const legacy = doc.catalog.lookup(N("Dests"));
    if (is(legacy, "PDFDict"))
      for (const [key, value] of legacy.entries())
        map.set(key.decodeText(), value);
    const names = doc.catalog.lookup(N("Names"));
    const tree = is(names, "PDFDict") ? names.get(N("Dests")) : null;
    if (tree)
      for (const [key, value] of nameTree(context, tree)) map.set(key, value);
    return map;
  }

  function destinationPage(doc, dest, pageRefs, named, depth = 0) {
    const context = doc.context;
    let value = context.lookup(dest);
    if (depth > 4 || value === undefined || value === null) return null;
    if (is(value, "PDFDict")) value = context.lookup(value.get(N("D")));
    if (is(value, "PDFName") || is(value, "PDFString") || is(value, "PDFHexString")) {
      const target = named.get(text(value));
      return target ? destinationPage(doc, target, pageRefs, named, depth + 1) : null;
    }
    if (!is(value, "PDFArray") || !value.size()) return null;
    const first = value.get(0);
    if (is(first, "PDFRef")) return pageRefs.get(first.toString()) ?? null;
    if (is(first, "PDFNumber")) {
      const index = first.asNumber();
      return Number.isInteger(index) && index >= 0 && index < doc.getPageCount()
        ? index
        : null;
    }
    return null;
  }

  // Top-level outline items: [{ title, index }]; index is null when the item
  // does not point at a page of this document.
  function outlineStarts(doc) {
    const outlines = doc.catalog.lookup(N("Outlines"));
    if (!is(outlines, "PDFDict")) return [];
    const pageRefs = new Map(
      doc.getPages().map((page, index) => [page.ref.toString(), index]),
    );
    const named = namedDestinations(doc),
      result = [],
      seen = new Set();
    let item = outlines.lookup(N("First"));
    while (is(item, "PDFDict") && !seen.has(item) && result.length < 5000) {
      seen.add(item);
      let dest = item.get(N("Dest"));
      if (!dest) {
        const action = item.lookup(N("A"));
        if (is(action, "PDFDict") && action.lookup(N("S")) === N("GoTo"))
          dest = action.get(N("D"));
      }
      result.push({
        title: text(item.lookup(N("Title"))).trim() || "Untitled",
        index: dest ? destinationPage(doc, dest, pageRefs, named) : null,
      });
      item = item.lookup(N("Next"));
    }
    return result;
  }

  // keys: page keys in export order. starts: [{ key, title }]. A bookmarked
  // page begins a section; pages before the first bookmark form their own.
  function bookmarkGroups(keys, starts) {
    const at = new Map();
    for (const start of starts) if (!at.has(start.key)) at.set(start.key, start.title);
    const groups = [];
    let current = null;
    keys.forEach((key, index) => {
      if (at.has(key)) {
        current = { title: at.get(key), indices: [] };
        groups.push(current);
      } else if (!current) {
        current = { title: null, indices: [] };
        groups.push(current);
      }
      current.indices.push(index);
    });
    if (!groups.some((group) => group.title !== null))
      throw new Error("No top-level bookmark points to the selected pages.");
    return groups;
  }

  /* ---------- hidden data ---------- */

  const LABELS = {
    info: "Document information entries",
    xmp: "XMP metadata streams",
    id: "File identifier",
    scripts: "Scripts and launch actions",
    triggers: "Automatic actions",
    files: "Embedded files",
    portfolio: "Portfolio settings",
    xfa: "XFA form package",
    thumbs: "Page thumbnails",
    piece: "Private application data",
    annotations: "Annotations and links",
    forms: "Form fields flattened",
    orphans: "Unreferenced objects",
  };
  const ACTIVE = new Set([
    "JavaScript",
    "Launch",
    "SubmitForm",
    "ImportData",
    "Rendition",
    "RichMediaExecute",
  ]);
  function activeAction(context, action, seen = new Set()) {
    const value = context.lookup(action);
    if (is(value, "PDFArray"))
      return value.asArray().some((item) => activeAction(context, item, seen));
    if (!is(value, "PDFDict") || seen.has(value)) return false;
    seen.add(value);
    const kind = value.lookup(N("S"));
    if ((is(kind, "PDFName") && ACTIVE.has(kind.decodeText())) || value.has(N("JS")))
      return true;
    const next = value.get(N("Next"));
    return next ? activeAction(context, next, seen) : false;
  }
  function reachable(context, roots) {
    const seen = new Set(),
      stack = roots.filter(Boolean);
    while (stack.length) {
      const item = stack.pop();
      if (is(item, "PDFRef")) {
        const key = item.toString();
        if (seen.has(key)) continue;
        seen.add(key);
        const target = context.lookup(item);
        if (target) stack.push(target);
      } else if (is(item, "PDFDict")) {
        for (const [, value] of item.entries()) stack.push(value);
      } else if (is(item, "PDFArray")) {
        for (const value of item.asArray()) stack.push(value);
      } else if (is(item, "PDFStream")) stack.push(item.dict);
    }
    return seen;
  }
  function collectGarbage(context, roots) {
    const keep = reachable(context, roots);
    let removed = 0;
    for (const [ref] of context.enumerateIndirectObjects())
      if (!keep.has(ref.toString())) {
        context.delete(ref);
        removed++;
      }
    return removed;
  }

  // Removes hidden data in place and returns [{ key, label, count }] for what
  // was found. Load the document with { updateMetadata: false } first, or
  // PDF-LIB writes its own producer and dates into the information dictionary.
  function removeHiddenData(doc, { annotations = false, forms = false } = {}) {
    const P = L(),
      context = doc.context,
      catalog = doc.catalog,
      trailer = context.trailerInfo,
      found = new Map(),
      fileSpecs = new Set();
    const add = (key, count = 1) => {
      if (count > 0) found.set(key, (found.get(key) || 0) + count);
    };
    // One file can be listed in the name tree, an annotation and /AF at once.
    const noteFile = (spec) =>
      fileSpecs.add(is(spec, "PDFRef") ? spec.toString() : spec || fileSpecs.size);
    // Objects nothing points at, counted before anything is detached below.
    const before = reachable(context, [trailer.Root, trailer.Info, trailer.Encrypt]);
    add(
      "orphans",
      context.enumerateIndirectObjects().filter(([ref]) => !before.has(ref.toString()))
        .length,
    );
    const acroForm = catalog.lookup(N("AcroForm"));
    if (is(acroForm, "PDFDict")) {
      if (acroForm.has(N("XFA"))) {
        acroForm.delete(N("XFA"));
        add("xfa");
      }
      if (forms) {
        let count = 0,
          flattened = true;
        try {
          const form = doc.getForm();
          count = form.getFields().length;
          form.flatten();
        } catch {
          flattened = false;
        }
        if (!flattened)
          for (const page of doc.getPages()) {
            const annots = page.node.lookup(N("Annots"));
            if (!is(annots, "PDFArray")) continue;
            const kept = annots
              .asArray()
              .filter((ref) => context.lookup(ref)?.lookup?.(N("Subtype")) !== N("Widget"));
            if (kept.length) page.node.set(N("Annots"), context.obj(kept));
            else page.node.delete(N("Annots"));
          }
        catalog.delete(N("AcroForm"));
        add("forms", count);
      }
    }
    if (trailer.Info) {
      const info = context.lookup(trailer.Info);
      add("info", is(info, "PDFDict") ? info.keys().length : 1);
      trailer.Info = undefined;
    }
    if (trailer.ID) {
      add("id");
      trailer.ID = undefined;
    }
    const names = catalog.lookup(N("Names"));
    if (is(names, "PDFDict")) {
      const scripts = names.get(N("JavaScript"));
      if (scripts) {
        add("scripts", nameTree(context, scripts).length || 1);
        names.delete(N("JavaScript"));
      }
      const files = names.get(N("EmbeddedFiles"));
      if (files) {
        for (const [, spec] of nameTree(context, files)) noteFile(spec);
        names.delete(N("EmbeddedFiles"));
      }
      if (!names.keys().length) catalog.delete(N("Names"));
    }
    if (catalog.has(N("Collection"))) {
      catalog.delete(N("Collection"));
      add("portfolio");
    }
    const open = catalog.get(N("OpenAction"));
    if (open && activeAction(context, open)) {
      catalog.delete(N("OpenAction"));
      add("scripts");
    }
    for (const page of doc.getPages()) {
      const annots = page.node.lookup(N("Annots"));
      if (!is(annots, "PDFArray")) continue;
      const kept = [];
      for (const ref of annots.asArray()) {
        const annot = context.lookup(ref);
        // PDF-LIB's flatten deletes widgets but leaves their references behind.
        if (!is(annot, "PDFDict")) continue;
        const subtype = annot.lookup(N("Subtype"));
        if (subtype === N("FileAttachment")) noteFile(annot.get(N("FS")));
        else if (annotations && subtype !== N("Widget")) add("annotations");
        else kept.push(ref);
      }
      if (kept.length === annots.size()) continue;
      if (kept.length) page.node.set(N("Annots"), context.obj(kept));
      else page.node.delete(N("Annots"));
    }
    const strip = (value, depth = 0) => {
      if (depth > 64) return;
      const dict = dictOf(value);
      if (dict) {
        for (const [key, label] of [
          ["AA", "triggers"],
          ["Metadata", "xmp"],
          ["PieceInfo", "piece"],
          ["Thumb", "thumbs"],
        ])
          if (dict.has(N(key))) {
            dict.delete(N(key));
            add(label);
          }
        const associated = dict.lookup(N("AF"));
        if (associated) {
          if (is(associated, "PDFArray")) associated.asArray().forEach(noteFile);
          dict.delete(N("AF"));
        }
        const action = dict.get(N("A"));
        if (action && activeAction(context, action)) {
          dict.delete(N("A"));
          add("scripts");
        }
        for (const [, child] of dict.entries())
          if (is(child, "PDFDict") || is(child, "PDFArray")) strip(child, depth + 1);
      } else if (is(value, "PDFArray")) {
        for (const child of value.asArray())
          if (is(child, "PDFDict") || is(child, "PDFArray")) strip(child, depth + 1);
      }
    };
    for (const [, object] of context.enumerateIndirectObjects()) strip(object);
    add("files", fileSpecs.size);
    collectGarbage(context, [trailer.Root, trailer.Encrypt]);
    return [...found].map(([key, count]) => ({ key, label: LABELS[key], count }));
  }

  /* ---------- attachments ---------- */

  function baseName(name) {
    const leaf = String(name || "").split(/[\\/]/).pop().trim();
    return (
      leaf
        .replace(/[<>:"|?*\x00-\x1f]/g, "-")
        .replace(/^\.+/, "")
        .slice(0, 120) || "attachment"
    );
  }
  function uniqueNames(names) {
    const used = new Set();
    return names.map((name) => {
      let candidate = name,
        n = 2;
      const dot = name.lastIndexOf("."),
        stem = dot > 0 ? name.slice(0, dot) : name,
        ext = dot > 0 ? name.slice(dot) : "";
      while (used.has(candidate.toLowerCase())) candidate = `${stem} (${n++})${ext}`;
      used.add(candidate.toLowerCase());
      return candidate;
    });
  }
  function fileSpec(context, spec, fallback, where) {
    const dict = context.lookup(spec);
    if (!is(dict, "PDFDict")) return null;
    const ef = dict.lookup(N("EF"));
    if (!is(ef, "PDFDict")) return null;
    const stream = context.lookup(ef.get(N("UF")) || ef.get(N("F")));
    if (!is(stream, "PDFRawStream")) return null;
    const params = stream.dict.lookup(N("Params")),
      subtype = stream.dict.lookup(N("Subtype"));
    return {
      name: baseName(
        text(dict.lookup(N("UF"))) || text(dict.lookup(N("F"))) || fallback,
      ),
      description: text(dict.lookup(N("Desc"))),
      mime: is(subtype, "PDFName") ? subtype.decodeText() : "",
      size: number(params, "Size", null),
      where,
      stream,
    };
  }
  function listAttachments(doc) {
    const context = doc.context,
      out = [];
    const names = doc.catalog.lookup(N("Names"));
    const tree = is(names, "PDFDict") ? names.get(N("EmbeddedFiles")) : null;
    if (tree)
      for (const [key, spec] of nameTree(context, tree)) {
        const item = fileSpec(context, spec, key, "Document");
        if (item) out.push(item);
      }
    doc.getPages().forEach((page, index) => {
      const annots = page.node.lookup(N("Annots"));
      if (!is(annots, "PDFArray")) return;
      for (const ref of annots.asArray()) {
        const annot = context.lookup(ref);
        if (!is(annot, "PDFDict") || annot.lookup(N("Subtype")) !== N("FileAttachment"))
          continue;
        const item = fileSpec(context, annot.get(N("FS")), "attachment", `Page ${index + 1}`);
        if (item) out.push(item);
      }
    });
    return out;
  }
  function attachmentBytes(item) {
    const stream = item.stream;
    if (!stream.dict.has(N("Filter"))) return stream.contents.slice();
    return L().decodePDFRawStream(stream).decode();
  }
  async function attachFiles(doc, files) {
    for (const file of files) {
      const date = new Date(file.lastModified || Date.now());
      await doc.attach(file.bytes, baseName(file.name), {
        mimeType: file.type || "application/octet-stream",
        creationDate: date,
        modificationDate: date,
      });
    }
    return doc;
  }

  /* ---------- embedded images ---------- */

  class Skip extends Error {}
  const SHORT = {
    AHx: "ASCIIHexDecode",
    A85: "ASCII85Decode",
    LZW: "LZWDecode",
    Fl: "FlateDecode",
    RL: "RunLengthDecode",
    DCT: "DCTDecode",
    CCF: "CCITTFaxDecode",
  };
  const GENERAL = new Set([
    "FlateDecode",
    "LZWDecode",
    "ASCII85Decode",
    "ASCIIHexDecode",
    "RunLengthDecode",
  ]);
  const CODECS = {
    DCTDecode: "JPEG",
    JPXDecode: "JPEG 2000",
    JBIG2Decode: "JBIG2",
    CCITTFaxDecode: "CCITT fax",
  };
  function filterChain(dict) {
    const filter = dict.lookup(N("Filter")),
      parms = dict.lookup(N("DecodeParms")) || dict.lookup(N("DP"));
    const name = (value) => {
      const raw = value.decodeText();
      return SHORT[raw] || raw;
    };
    if (is(filter, "PDFName"))
      return [{ name: name(filter), parms: is(parms, "PDFDict") ? parms : null }];
    if (!is(filter, "PDFArray")) return [];
    return filter.asArray().map((_, i) => {
      const item = filter.lookup(i),
        parm = is(parms, "PDFArray") ? parms.lookup(i) : null;
      if (!is(item, "PDFName")) throw new Skip("its filter list is damaged");
      return { name: name(item), parms: is(parm, "PDFDict") ? parm : null };
    });
  }
  function unpredict(bytes, parms) {
    const predictor = number(parms, "Predictor", 1);
    if (predictor === 1) return bytes;
    const colors = number(parms, "Colors", 1),
      bpc = number(parms, "BitsPerComponent", 8),
      columns = number(parms, "Columns", 1),
      rowBytes = Math.ceil((colors * bpc * columns) / 8),
      bpp = Math.max(1, Math.ceil((colors * bpc) / 8));
    if (predictor === 2) {
      if (bpc !== 8) throw new Skip(`TIFF prediction of ${bpc}-bit samples is not supported`);
      const out = bytes.slice();
      for (let row = 0; row + rowBytes <= out.length; row += rowBytes)
        for (let i = colors; i < rowBytes; i++)
          out[row + i] = (out[row + i] + out[row + i - colors]) & 255;
      return out;
    }
    if (predictor < 10) throw new Skip(`predictor ${predictor} is not supported`);
    const rows = Math.floor(bytes.length / (rowBytes + 1)),
      out = new Uint8Array(rows * rowBytes);
    for (let r = 0; r < rows; r++) {
      const type = bytes[r * (rowBytes + 1)],
        src = r * (rowBytes + 1) + 1,
        dst = r * rowBytes,
        prev = dst - rowBytes;
      for (let i = 0; i < rowBytes; i++) {
        const x = bytes[src + i],
          a = i >= bpp ? out[dst + i - bpp] : 0,
          b = r ? out[prev + i] : 0,
          c = r && i >= bpp ? out[prev + i - bpp] : 0;
        let v;
        if (type === 0) v = x;
        else if (type === 1) v = x + a;
        else if (type === 2) v = x + b;
        else if (type === 3) v = x + ((a + b) >> 1);
        else if (type === 4) {
          const p = a + b - c,
            pa = Math.abs(p - a),
            pb = Math.abs(p - b),
            pc = Math.abs(p - c);
          v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
        } else throw new Skip("its PNG prediction data is damaged");
        out[dst + i] = v & 255;
      }
    }
    return out;
  }
  // Decodes general filters; stops at an image codec and returns its bytes.
  function decodeFilters(context, stream) {
    let bytes = stream.contents;
    const chain = filterChain(stream.dict);
    for (let i = 0; i < chain.length; i++) {
      const { name, parms } = chain[i];
      if (CODECS[name]) {
        if (i !== chain.length - 1)
          throw new Skip(`${CODECS[name]} data is wrapped in further filters`);
        return { bytes, codec: name };
      }
      if (!GENERAL.has(name)) throw new Skip(`${name} compression is not supported`);
      const single = L().PDFRawStream.of(
        context.obj(parms ? { Filter: name, DecodeParms: parms } : { Filter: name }),
        bytes,
      );
      try {
        bytes = L().decodePDFRawStream(single).decode();
      } catch {
        throw new Skip("its compressed data is damaged");
      }
      if (name === "FlateDecode" || name === "LZWDecode") bytes = unpredict(bytes, parms);
    }
    return { bytes, codec: null };
  }
  function colorSpace(context, value, resources, depth = 0) {
    const cs = context.lookup(value);
    if (depth > 6) return { kind: "other", label: "nested colour space" };
    if (is(cs, "PDFName")) {
      const name = cs.decodeText();
      if (name === "DeviceRGB" || name === "RGB") return { kind: "rgb", comps: 3 };
      if (name === "DeviceGray" || name === "G") return { kind: "gray", comps: 1 };
      if (name === "DeviceCMYK" || name === "CMYK") return { kind: "cmyk", comps: 4 };
      const spaces = resources?.lookup?.(N("ColorSpace"));
      const named = is(spaces, "PDFDict") ? spaces.get(cs) : null;
      if (named) return colorSpace(context, named, resources, depth + 1);
      return { kind: "other", label: name };
    }
    if (!is(cs, "PDFArray") || !cs.size()) return { kind: "other", label: "no colour space" };
    const family = cs.lookup(0),
      name = is(family, "PDFName") ? family.decodeText() : "";
    if (name === "ICCBased") {
      const profile = cs.lookup(1),
        comps = number(dictOf(profile), "N", 0);
      if (comps === 3) return { kind: "rgb", comps: 3 };
      if (comps === 1) return { kind: "gray", comps: 1 };
      if (comps === 4) return { kind: "cmyk", comps: 4 };
      return { kind: "other", label: `ICC profile with ${comps} channels` };
    }
    if (name === "CalRGB") return { kind: "rgb", comps: 3 };
    if (name === "CalGray") return { kind: "gray", comps: 1 };
    if (name === "Indexed" || name === "I") {
      const base = colorSpace(context, cs.get(1), resources, depth + 1),
        hival = cs.lookup(2),
        lookup = cs.lookup(3);
      let table = null;
      if (is(lookup, "PDFString") || is(lookup, "PDFHexString")) table = lookup.asBytes();
      else if (is(lookup, "PDFRawStream")) table = decodeFilters(context, lookup).bytes;
      if (!is(hival, "PDFNumber") || !table) return { kind: "other", label: "damaged palette" };
      return { kind: "indexed", comps: 1, base, hival: hival.asNumber(), table };
    }
    return { kind: "other", label: name || "unknown colour space" };
  }
  let crcTable = null;
  function crc32(bytes) {
    if (!crcTable) {
      crcTable = new Uint32Array(256);
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        crcTable[n] = c >>> 0;
      }
    }
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }
  function encodePng({ width, height, colorType, bitDepth, data, rowBytes, palette }) {
    const filtered = new Uint8Array((rowBytes + 1) * height);
    for (let r = 0; r < height; r++)
      filtered.set(data.subarray(r * rowBytes, (r + 1) * rowBytes), r * (rowBytes + 1) + 1);
    const chunks = [];
    const chunk = (type, body) => {
      const out = new Uint8Array(12 + body.length),
        view = new DataView(out.buffer);
      view.setUint32(0, body.length);
      for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
      out.set(body, 8);
      view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
      chunks.push(out);
    };
    const header = new Uint8Array(13),
      view = new DataView(header.buffer);
    view.setUint32(0, width);
    view.setUint32(4, height);
    header[8] = bitDepth;
    header[9] = colorType;
    chunk("IHDR", header);
    if (palette) chunk("PLTE", palette);
    chunk("IDAT", root.fflate.zlibSync(filtered, { level: 6 }));
    chunk("IEND", new Uint8Array(0));
    const total = chunks.reduce((n, c) => n + c.length, 8),
      png = new Uint8Array(total);
    png.set([137, 80, 78, 71, 13, 10, 26, 10]);
    let offset = 8;
    for (const c of chunks) {
      png.set(c, offset);
      offset += c.length;
    }
    return png;
  }
  function decodeArray(dict, comps, bpc, indexed) {
    const decode = dict.lookup(N("Decode"));
    if (!is(decode, "PDFArray")) return "default";
    const values = decode.asArray().map((v) => (is(v, "PDFNumber") ? v.asNumber() : NaN));
    const max = indexed ? 2 ** bpc - 1 : 1;
    if (values.every((v, i) => v === (i % 2 ? max : 0))) return "default";
    if (!indexed && values.length === comps * 2 && values.every((v, i) => v === (i % 2 ? 0 : 1)))
      return "inverted";
    throw new Skip("it uses a custom Decode array");
  }
  // Raw samples (rows of rowBytes) for an 8-bit grey alpha mask, or null.
  function softMask(context, dict, width, height) {
    const mask = context.lookup(dict.get(N("SMask")));
    if (!is(mask, "PDFRawStream")) return null;
    const m = mask.dict;
    if (number(m, "Width", 0) !== width || number(m, "Height", 0) !== height) return null;
    if (number(m, "BitsPerComponent", 8) !== 8) return null;
    try {
      const { bytes, codec } = decodeFilters(context, mask);
      return codec || bytes.length < width * height ? null : bytes;
    } catch {
      return null;
    }
  }
  function exportImage(context, stream, resources) {
    const dict = stream.dict,
      width = number(dict, "Width", 0),
      height = number(dict, "Height", 0),
      info = { width, height };
    if (!(width > 0 && height > 0)) throw Object.assign(new Skip("it has no dimensions"), info);
    if (width * height > 40e6)
      throw Object.assign(new Skip("it is larger than 40 megapixels"), info);
    const imageMask = dict.lookup(N("ImageMask"));
    if (is(imageMask, "PDFBool") && imageMask.asBoolean())
      throw Object.assign(new Skip("it is a stencil mask with no colours of its own"), info);
    const notes = [];
    if (dict.has(N("SMask"))) notes.push("soft mask");
    if (dict.has(N("Mask"))) notes.push("mask");
    let decoded;
    try {
      decoded = decodeFilters(context, stream);
    } catch (error) {
      throw Object.assign(error instanceof Skip ? error : new Skip("it could not be decoded"), info);
    }
    const { bytes, codec } = decoded;
    if (codec === "DCTDecode")
      return { ...info, ext: "jpg", format: "JPEG", bytes, notes };
    if (codec === "JPXDecode") {
      const boxed = bytes[4] === 0x6a && bytes[5] === 0x50; // "jP" signature box
      return { ...info, ext: boxed ? "jp2" : "j2k", format: "JPEG 2000", bytes, notes };
    }
    if (codec) throw Object.assign(new Skip(`${CODECS[codec]} images are not supported`), info);
    try {
      const bpc = number(dict, "BitsPerComponent", 8),
        color = colorSpace(context, dict.get(N("ColorSpace")), resources);
      if (color.kind === "cmyk") throw new Skip("CMYK images are not converted");
      if (color.kind === "other") throw new Skip(`${color.label} images are not converted`);
      const allowed =
        color.kind === "rgb" ? [8, 16] : color.kind === "gray" ? [1, 2, 4, 8, 16] : [1, 2, 4, 8];
      if (!allowed.includes(bpc)) throw new Skip(`${bpc}-bit samples are not supported`);
      const rowBytes = Math.ceil((width * color.comps * bpc) / 8);
      if (bytes.length < rowBytes * height) throw new Skip("its image data is truncated");
      let data = bytes.subarray(0, rowBytes * height);
      if (decodeArray(dict, color.comps, bpc, color.kind === "indexed") === "inverted")
        data = data.map((v) => v ^ 255);
      let colorType = color.kind === "rgb" ? 2 : color.kind === "gray" ? 0 : 3,
        palette = null,
        bitDepth = bpc,
        out = data,
        outRow = rowBytes;
      if (color.kind === "indexed") {
        // PNG rejects palettes longer than the bit depth can address.
        const base = color.base,
          entries = Math.min(2 ** bpc, color.hival + 1);
        if (base.kind !== "rgb" && base.kind !== "gray")
          throw new Skip(`indexed ${base.kind === "cmyk" ? "CMYK" : base.label} images are not converted`);
        palette = new Uint8Array(entries * 3);
        for (let i = 0; i < entries; i++)
          for (let c = 0; c < 3; c++)
            palette[i * 3 + c] = color.table[i * base.comps + (base.kind === "gray" ? 0 : c)] || 0;
      }
      const alpha = bpc === 8 && color.kind !== "indexed" ? softMask(context, dict, width, height) : null;
      if (alpha) {
        const comps = color.comps;
        out = new Uint8Array(width * height * (comps + 1));
        for (let p = 0; p < width * height; p++) {
          for (let c = 0; c < comps; c++) out[p * (comps + 1) + c] = data[p * comps + c];
          out[p * (comps + 1) + comps] = alpha[p];
        }
        colorType = comps === 3 ? 6 : 4;
        outRow = width * (comps + 1);
        notes.splice(notes.indexOf("soft mask"), 1);
      }
      return {
        ...info,
        ext: "png",
        format: alpha ? "PNG with transparency" : "PNG",
        bytes: encodePng({ width, height, colorType, bitDepth, data: out, rowBytes: outRow, palette }),
        notes,
      };
    } catch (error) {
      throw Object.assign(error instanceof Skip ? error : new Skip("it could not be converted"), info);
    }
  }
  function collectImages(context, resources, out, forms, depth = 0) {
    if (!is(resources, "PDFDict") || depth > 12) return;
    const xobjects = resources.lookup(N("XObject"));
    if (!is(xobjects, "PDFDict")) return;
    for (const [, ref] of xobjects.entries()) {
      if (!is(ref, "PDFRef")) continue;
      const stream = context.lookup(ref);
      if (!is(stream, "PDFRawStream")) continue;
      const subtype = stream.dict.lookup(N("Subtype"));
      if (subtype === N("Image")) out.push({ ref, stream, resources });
      else if (subtype === N("Form") && !forms.has(ref.toString())) {
        forms.add(ref.toString());
        collectImages(context, stream.dict.lookup(N("Resources")), out, forms, depth + 1);
      }
    }
  }
  function hasInlineImages(doc, page) {
    const contents = page.node.Contents();
    const streams = is(contents, "PDFArray")
      ? contents.asArray().map((ref) => doc.context.lookup(ref))
      : [contents];
    for (const stream of streams) {
      if (!is(stream, "PDFRawStream") || stream.contents.length > 20e6) continue;
      try {
        const bytes = stream.dict.has(N("Filter"))
          ? L().decodePDFRawStream(stream).decode()
          : stream.contents;
        let source = "";
        for (let i = 0; i < bytes.length; i += 65536)
          source += String.fromCharCode.apply(null, bytes.subarray(i, i + 65536));
        if (/(?:^|\s)BI\s*\/(?:W|Width|H|Height|BPC|BitsPerComponent|CS|ColorSpace|IM)\b/.test(source))
          return true;
      } catch {
        /* Unreadable content cannot be inspected; nothing to report. */
      }
    }
    return false;
  }
  // items: [{ doc, pageIndex, pageNumber, sourceKey }]. Each image object is
  // exported once, from the first selected page that shows it.
  // Pass the same `seen` set to successive calls to process pages in batches.
  function extractImages(items, { progress, seen = new Set() } = {}) {
    const files = {},
      exported = [],
      skipped = [];
    items.forEach((item, i) => {
      progress?.(i + 1, items.length);
      const page = item.doc.getPage(item.pageIndex),
        context = item.doc.context,
        found = [];
      collectImages(context, page.node.Resources(), found, new Set());
      let n = 0;
      for (const { ref, stream, resources } of found) {
        const key = `${item.sourceKey}:${ref.toString()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        try {
          const image = exportImage(context, stream, resources);
          const name = `page-${String(item.pageNumber).padStart(3, "0")}-${String(++n).padStart(2, "0")}.${image.ext}`;
          files[name] = image.bytes;
          exported.push({ name, page: item.pageNumber, ...image, bytes: undefined });
        } catch (error) {
          if (!(error instanceof Skip)) throw error;
          skipped.push({
            page: item.pageNumber,
            width: error.width,
            height: error.height,
            reason: error.message,
          });
        }
      }
      if (hasInlineImages(item.doc, page))
        skipped.push({ page: item.pageNumber, reason: "inline images are not extracted" });
    });
    return { files, exported, skipped };
  }

  // Counts distinct image objects without decoding them.
  function imageInventory(items) {
    const seen = new Set();
    let pages = 0;
    for (const item of items) {
      const found = [];
      collectImages(item.doc.context, item.doc.getPage(item.pageIndex).node.Resources(), found, new Set());
      if (found.length) pages++;
      for (const { ref } of found) seen.add(`${item.sourceKey}:${ref.toString()}`);
    }
    return { images: seen.size, pages };
  }

  root.PDFStudioTools = {
    parseSplitRanges,
    outlineStarts,
    bookmarkGroups,
    removeHiddenData,
    hiddenDataLabels: LABELS,
    listAttachments,
    attachmentBytes,
    attachFiles,
    uniqueNames,
    baseName,
    extractImages,
    imageInventory,
    encodePng,
    crc32,
  };
})(globalThis);
