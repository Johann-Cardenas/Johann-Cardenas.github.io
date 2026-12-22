const assert = require("node:assert/strict");
globalThis.PDFLib = require("../vendor/pdf-lib.min.js");
globalThis.fflate = require("../vendor/fflate.min.js");
require("../core.js");
require("../premium-core.js");
require("../document-tools.js");
const zlib = require("node:zlib");
const C = globalThis.PDFStudioCore,
  P = globalThis.PDFLib,
  T = globalThis.PDFStudioTools,
  X = globalThis.PDFStudioPremium;
(async () => {
  assert.deepEqual(C.parseRanges("1, 3-5, 3", 5), [0, 2, 3, 4]);
  assert.deepEqual(C.parseRanges("", 3), [0, 1, 2]);
  for (const input of ["0", "3-1", "1-6", "1,,2", "x", "2.5"])
    assert.throws(() => C.parseRanges(input, 5));
  assert.equal(C.safeName("../bad:name?"), "..-bad-name-");
  const source = await P.PDFDocument.create();
  source.addPage([300, 400]).drawText("FIRST");
  source.addPage([500, 600]).drawText("SECOND");
  const entries = [
    { source: { doc: source }, index: 1, rotation: 90, marks: [] },
    { source: { doc: source }, index: 0, rotation: 0, marks: [] },
  ];
  const merged = await C.assemble(entries);
  assert.equal(merged.getPageCount(), 2);
  assert.equal(merged.getPage(0).getWidth(), 500);
  assert.equal(merged.getPage(0).getRotation().angle, 90);
  assert.equal(merged.getPage(1).getHeight(), 400);
  await assert.rejects(() => C.assemble([]), /Select/);
  entries[1].marks = [
    {
      kind: "text",
      text: "ADDED",
      x: 20,
      y: 50,
      size: 16,
      angle: 0,
      color: "#123456",
    },
    {
      kind: "highlight",
      x: 20,
      y: 25,
      width: 50,
      height: 15,
      color: "#ffdd00",
    },
  ];
  await C.applyMarks(merged, entries);
  const restored = await P.PDFDocument.load(await merged.save());
  assert.equal(restored.getPageCount(), 2);
  const font = await merged.embedFont(P.StandardFonts.Helvetica),
    long = "https://" + "a".repeat(500),
    lines = C.wrapText(long, font, 11, 100);
  assert.ok(lines.length > 10);
  assert.ok(lines.every((l) => font.widthOfTextAtSize(l, 11) <= 100));
  const textPdf = await C.textPdf("A real text page.\n".repeat(150));
  assert.ok(textPdf.getPageCount() >= 3);
  await assert.rejects(() => C.textPdf(""), /no readable text/);
  const docx = C.textDocx(["First & <second>", "Next page"]),
    unzipped = fflate.unzipSync(docx);
  assert.ok(unzipped["[Content_Types].xml"]);
  assert.ok(unzipped["_rels/.rels"]);
  const xml = new TextDecoder().decode(unzipped["word/document.xml"]);
  assert.match(xml, /First &amp; &lt;second&gt;/);
  assert.match(xml, /w:type="page"/);
  console.log(
    "PASS: ranges, filename handling, page order/rotation, annotations, text wrapping/pagination, DOCX package and escaping.",
  );
  await documentTools();
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

const JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAIABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDltJ+Hf3f3P6V2ek/Dv7v7n9KKK5Mdm2J1948vhXPMZ7vvH//Z",
  "base64",
);
// A PNG written with Node's own zlib and CRC, independent of the code under test.
function fixturePng(width, height, channels, pixel) {
  const colorType = { 3: 2, 4: 6 }[channels];
  const rows = Buffer.alloc((width * channels + 1) * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      pixel(x, y).forEach((v, c) => {
        rows[y * (width * channels + 1) + 1 + x * channels + c] = v;
      });
  const chunk = (type, body) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length);
    head.write(type, 4, "latin1");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), body])));
    return Buffer.concat([head, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = colorType;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
// Minimal PNG reader for the tool's output: header, palette and unfiltered rows.
function readPng(bytes) {
  const buf = Buffer.from(bytes);
  assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  let offset = 8,
    header,
    palette = null;
  const idat = [];
  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset),
      type = buf.toString("latin1", offset + 4, offset + 8),
      body = buf.subarray(offset + 8, offset + 8 + length);
    assert.equal(
      buf.readUInt32BE(offset + 8 + length),
      zlib.crc32(buf.subarray(offset + 4, offset + 8 + length)),
      `${type} CRC`,
    );
    if (type === "IHDR")
      header = {
        width: body.readUInt32BE(0),
        height: body.readUInt32BE(4),
        depth: body[8],
        colorType: body[9],
      };
    if (type === "PLTE") palette = [...body];
    if (type === "IDAT") idat.push(body);
    offset += 12 + length;
  }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[header.colorType];
  const rowBytes = Math.ceil((header.width * channels * header.depth) / 8);
  const raw = zlib.inflateSync(Buffer.concat(idat)),
    rows = [];
  for (let y = 0; y < header.height; y++) {
    assert.equal(raw[y * (rowBytes + 1)], 0, "filter type");
    rows.push([...raw.subarray(y * (rowBytes + 1) + 1, (y + 1) * (rowBytes + 1))]);
  }
  return { ...header, palette, rows };
}
const latin = (bytes) => Buffer.from(bytes).toString("latin1");
const utf16 = (text) => "FEFF" + Buffer.from(text, "utf16le").swap16().toString("hex").toUpperCase();

async function documentTools() {
  const N = (name) => P.PDFName.of(name);

  // Split ranges.
  assert.deepEqual(T.parseSplitRanges("1-3, 5, 8-", 10), [
    { first: 0, last: 2, label: "1-3" },
    { first: 4, last: 4, label: "5" },
    { first: 7, last: 9, label: "8-10" },
  ]);
  assert.deepEqual(T.parseSplitRanges(" -2 ", 5), [{ first: 0, last: 1, label: "1-2" }]);
  assert.deepEqual(T.parseSplitRanges("4-4,4", 4).length, 2);
  for (const bad of ["", "0", "3-1", "1-11", "1,,2", "x", "5 6", "-", "11-", "2.5"])
    assert.throws(() => T.parseSplitRanges(bad, 10), undefined, bad);

  // Top-level bookmarks: direct destinations, GoTo actions and named destinations.
  const book = await P.PDFDocument.create();
  for (let i = 0; i < 6; i++) book.addPage([200, 200]).drawText(`P${i + 1}`);
  X.addBookmarks(book, "2 | Intro\n4 | Méthodes");
  const outline = book.catalog.lookup(N("Outlines"), P.PDFDict);
  const lastItem = outline.lookup(N("Last"), P.PDFDict);
  const ctx = book.context;
  const named = ctx.register(
    ctx.obj({
      Title: P.PDFHexString.fromText("Annex"),
      Parent: outline.get(N("First")) && book.catalog.get(N("Outlines")),
      A: { S: "GoTo", D: P.PDFString.of("annex") },
    }),
  );
  lastItem.set(N("Next"), named);
  outline.set(N("Last"), named);
  book.catalog.set(
    N("Names"),
    ctx.obj({ Dests: { Names: [P.PDFString.of("annex"), [book.getPage(5).ref, "Fit"]] } }),
  );
  const reread = await P.PDFDocument.load(await book.save());
  assert.deepEqual(T.outlineStarts(reread), [
    { title: "Intro", index: 1 },
    { title: "Méthodes", index: 3 },
    { title: "Annex", index: 5 },
  ]);
  assert.deepEqual(
    T.bookmarkGroups(
      ["a", "b", "c", "d", "e"],
      [
        { key: "b", title: "B" },
        { key: "d", title: "D" },
        { key: "d", title: "Ignored second title" },
      ],
    ),
    [
      { title: null, indices: [0] },
      { title: "B", indices: [1, 2] },
      { title: "D", indices: [3, 4] },
    ],
  );
  assert.throws(() => T.bookmarkGroups(["a"], [{ key: "z", title: "Z" }]), /No top-level/);
  assert.deepEqual(T.outlineStarts(await P.PDFDocument.create()), []);

  // Hidden data: a document carrying every kind the tool claims to remove.
  const dirty = await P.PDFDocument.create();
  dirty.setTitle("Quarterly secrets");
  dirty.setAuthor("Hidden Author");
  const page = dirty.addPage([300, 300]);
  page.drawText("VISIBLE CONTENT", { x: 20, y: 250 });
  const dc = dirty.context;
  const js = (code) => dc.obj({ S: "JavaScript", JS: P.PDFString.of(code) });
  dirty.catalog.set(N("Metadata"), dc.register(dc.stream("<x:xmpmeta>Hidden XMP</x:xmpmeta>", { Type: "Metadata", Subtype: "XML" })));
  page.node.set(N("Metadata"), dc.register(dc.stream("<x:xmpmeta>Page XMP</x:xmpmeta>", { Type: "Metadata", Subtype: "XML" })));
  dirty.catalog.set(N("OpenAction"), dc.register(js("app.alert('open')")));
  dirty.catalog.set(N("AA"), dc.obj({ WC: js("app.alert('close')") }));
  page.node.set(N("Thumb"), dc.register(dc.stream("thumbnail", { Width: 1, Height: 1 })));
  page.node.set(N("PieceInfo"), dc.obj({ Illustrator: { Private: P.PDFString.of("Private app data") } }));
  dc.register(dc.obj({ Leftover: P.PDFString.of("Orphaned revision text") }));
  await dirty.attach(Buffer.from("attached secret"), "secret.txt", { mimeType: "text/plain" });
  const attachedStream = dc.register(dc.stream("annotation file", { Type: "EmbeddedFile" }));
  const annots = [
    dc.obj({ Type: "Annot", Subtype: "Link", Rect: [0, 0, 50, 20], A: { S: "URI", URI: P.PDFString.of("https://example.org") } }),
    dc.obj({ Type: "Annot", Subtype: "Link", Rect: [0, 30, 50, 50], A: js("app.launchURL('x')") }),
    dc.obj({ Type: "Annot", Subtype: "Text", Rect: [60, 0, 80, 20], Contents: P.PDFString.of("Reviewer note") }),
    dc.obj({ Type: "Annot", Subtype: "FileAttachment", Rect: [90, 0, 110, 20], FS: { Type: "Filespec", F: P.PDFString.of("notes.txt"), UF: P.PDFHexString.fromText("notes.txt"), EF: { F: attachedStream } } }),
  ].map((annot) => dc.register(annot));
  page.node.set(N("Annots"), dc.obj(annots));
  const field = dirty.getForm().createTextField("Name");
  field.setText("Filled value");
  field.addToPage(page, { x: 20, y: 100, width: 150, height: 30 });
  const dirtyBytes = await dirty.save({ useObjectStreams: false });
  // Document JavaScript and a file ID are written after PDF-LIB's own save.
  const withScripts = await P.PDFDocument.load(dirtyBytes, { updateMetadata: false });
  const sc = withScripts.context;
  const names = withScripts.catalog.lookup(N("Names"), P.PDFDict);
  names.set(N("JavaScript"), sc.obj({ Names: [P.PDFString.of("init"), sc.register(sc.obj({ S: "JavaScript", JS: P.PDFString.of("this.print()") }))] }));
  sc.trailerInfo.ID = sc.obj([P.PDFHexString.of("0123456789ABCDEF"), P.PDFHexString.of("0123456789ABCDEF")]);
  const source = await withScripts.save({ useObjectStreams: false });
  assert.ok(latin(source).includes(utf16("Hidden Author")));
  assert.match(latin(source), /\/ID/);
  assert.equal(T.listAttachments(await P.PDFDocument.load(source)).map((a) => `${a.name}@${a.where}`).join(), "secret.txt@Document,notes.txt@Page 1");

  const contentOf = (doc) => {
    const contents = doc.getPage(0).node.Contents();
    const first = contents instanceof P.PDFArray ? doc.context.lookup(contents.get(0)) : contents;
    return latin(P.decodePDFRawStream(first).decode());
  };
  const original = await P.PDFDocument.load(source, { updateMetadata: false });
  const originalContent = contentOf(original);
  const report = Object.fromEntries(T.removeHiddenData(original).map((row) => [row.key, row.count]));
  assert.equal(report.info, 6); // Title, Author, Producer, Creator, CreationDate, ModDate
  assert.equal(report.xmp, 2);
  assert.equal(report.id, 1);
  assert.equal(report.scripts, 3); // document JavaScript, OpenAction, link action
  assert.equal(report.triggers, 1);
  assert.equal(report.files, 2);
  assert.equal(report.thumbs, 1);
  assert.equal(report.piece, 1);
  assert.ok(report.orphans >= 1);
  assert.equal(report.annotations, undefined);
  assert.equal(report.forms, undefined);
  const cleanBytes = await original.save({ useObjectStreams: false, updateFieldAppearances: false });
  const cleanText = latin(cleanBytes);
  for (const needle of ["JavaScript", "/JS", utf16("Hidden Author"), utf16("Quarterly secrets"), "/Producer", "Hidden XMP", "Page XMP", "/Metadata", "/PieceInfo", "Private app data", "/Thumb", "/AA", "Orphaned revision", "EmbeddedFile", "FileAttachment", "/ID", "/Info", "attached secret"])
    assert.ok(!cleanText.includes(needle), `removed: ${needle}`);
  const clean = await P.PDFDocument.load(cleanBytes, { updateMetadata: false });
  assert.equal(clean.getPageCount(), 1);
  assert.equal(contentOf(clean), originalContent, "page content unchanged");
  const kept = clean.getPage(0).node.lookup(N("Annots"), P.PDFArray).asArray().map((ref) => clean.context.lookup(ref).lookup(N("Subtype")).decodeText());
  assert.deepEqual(kept.sort(), ["Link", "Link", "Text", "Widget"]);
  assert.ok(clean.catalog.has(N("AcroForm")));
  assert.equal(clean.getForm().getTextField("Name").getText(), "Filled value");
  assert.match(cleanText, /example\.org/);

  const strict = await P.PDFDocument.load(source, { updateMetadata: false });
  const strictReport = Object.fromEntries(T.removeHiddenData(strict, { annotations: true, forms: true }).map((row) => [row.key, row.count]));
  assert.equal(strictReport.forms, 1);
  assert.equal(strictReport.annotations, 3);
  const strictBytes = await strict.save({ useObjectStreams: false, updateFieldAppearances: false });
  const strictDoc = await P.PDFDocument.load(strictBytes, { updateMetadata: false });
  assert.ok(!strictDoc.catalog.has(N("AcroForm")));
  assert.ok(!strictDoc.getPage(0).node.has(N("Annots")));
  // Flattening wraps the page in q/Q and appends the field appearance; the
  // original stream must still be there unchanged.
  const streams = strictDoc.getPage(0).node.Contents().asArray().map((ref) => latin(P.decodePDFRawStream(strictDoc.context.lookup(ref)).decode()));
  assert.ok(streams.includes(originalContent), "original content stream kept after flattening");
  assert.ok(streams.some((text) => /Do/.test(text)), "flattened field drawn into the page");
  assert.ok(!latin(strictBytes).includes("example.org"));
  assert.deepEqual(T.removeHiddenData(await P.PDFDocument.load(cleanBytes, { updateMetadata: false })), []);

  // Attachments round trip, including a path-like name and a duplicate.
  const host = await P.PDFDocument.create();
  host.addPage([100, 100]);
  await host.attach(Buffer.from("alpha"), "a.txt", { mimeType: "text/plain", description: "First" });
  const hosted = await P.PDFDocument.load(await host.save());
  let listed = T.listAttachments(hosted);
  assert.equal(listed.length, 1);
  assert.equal(listed[0].mime, "text/plain");
  assert.equal(listed[0].description, "First");
  assert.equal(latin(T.attachmentBytes(listed[0])), "alpha");
  await T.attachFiles(hosted, [
    { name: "b.bin", bytes: new Uint8Array([0, 1, 2, 255]), type: "" },
    { name: "C:\\Users\\x\\..\\a.txt", bytes: Buffer.from("second a"), type: "text/plain", lastModified: Date.UTC(2026, 0, 2) },
  ]);
  listed = T.listAttachments(await P.PDFDocument.load(await hosted.save()));
  assert.deepEqual(listed.map((a) => a.name), ["a.txt", "b.bin", "a.txt"]);
  assert.deepEqual([...T.attachmentBytes(listed[1])], [0, 1, 2, 255]);
  assert.equal(latin(T.attachmentBytes(listed[2])), "second a");
  assert.equal(listed[1].mime, "application/octet-stream");
  assert.deepEqual(T.uniqueNames(listed.map((a) => a.name)), ["a.txt", "b.bin", "a (2).txt"]);
  assert.equal(T.baseName("../../etc/passwd"), "passwd");
  assert.equal(T.baseName(".hidden"), "hidden");

  // Embedded images.
  const pics = await P.PDFDocument.create();
  const ic = pics.context;
  const rgb = (x, y) => [x * 40, y * 60, 200 - x * 20];
  const opaque = fixturePng(5, 4, 3, rgb);
  const translucent = fixturePng(3, 2, 4, (x, y) => [255, x * 100, y * 100, 50 + x * 60 + y * 10]);
  const jpg = await pics.embedJpg(new Uint8Array(JPEG)),
    png = await pics.embedPng(new Uint8Array(opaque)),
    alpha = await pics.embedPng(new Uint8Array(translucent));
  const one = pics.addPage([300, 300]);
  one.drawImage(jpg, { x: 0, y: 0, width: 16, height: 8 });
  one.drawImage(png, { x: 20, y: 0, width: 5, height: 4 });
  const two = pics.addPage([300, 300]);
  two.drawImage(jpg, { x: 0, y: 0, width: 16, height: 8 });
  two.drawImage(alpha, { x: 20, y: 0, width: 3, height: 2 });
  const raw = (contents, dict) => ic.register(ic.stream(contents, { Type: "XObject", Subtype: "Image", ...dict }));
  // 1-bit grey with an inverted Decode array: stored bits 1010 0000 read as 0101 1111.
  two.node.setXObject(N("Bits"), raw(new Uint8Array([0b10100000]), { Width: 4, Height: 1, ColorSpace: "DeviceGray", BitsPerComponent: 1, Decode: [1, 0] }));
  // 2-bit indexed RGB.
  two.node.setXObject(N("Pal"), raw(new Uint8Array([0b00011011]), { Width: 4, Height: 1, BitsPerComponent: 2, ColorSpace: ["Indexed", "DeviceRGB", 3, P.PDFHexString.of("FF000000FF000000FFFFFFFF")] }));
  // RGB through Flate with the PNG "Up" predictor on every row.
  const predicted = Buffer.alloc(2 * (1 + 6));
  const sample = [[10, 20, 30, 40, 50, 60], [15, 25, 35, 45, 55, 65]];
  sample.forEach((row, y) => {
    predicted[y * 7] = 2;
    row.forEach((v, i) => (predicted[y * 7 + 1 + i] = (v - (y ? sample[y - 1][i] : 0)) & 255));
  });
  two.node.setXObject(N("Pred"), raw(zlib.deflateSync(predicted), { Width: 2, Height: 2, ColorSpace: "DeviceRGB", BitsPerComponent: 8, Filter: "FlateDecode", DecodeParms: { Predictor: 15, Colors: 3, BitsPerComponent: 8, Columns: 2 } }));
  two.node.setXObject(N("Jb"), raw(new Uint8Array([0, 1, 2]), { Width: 8, Height: 8, ColorSpace: "DeviceGray", BitsPerComponent: 1, Filter: "JBIG2Decode" }));
  two.node.setXObject(N("Cmyk"), raw(new Uint8Array(4), { Width: 1, Height: 1, ColorSpace: "DeviceCMYK", BitsPerComponent: 8 }));
  two.node.setXObject(N("Mask"), raw(new Uint8Array(1), { Width: 8, Height: 1, ImageMask: true, BitsPerComponent: 1 }));
  const nested = raw(new Uint8Array([7, 8, 9]), { Width: 1, Height: 1, ColorSpace: ["ICCBased", ic.register(ic.stream("icc", { N: 3 }))], BitsPerComponent: 8 });
  two.node.setXObject(N("Fm"), ic.register(ic.stream("q Q", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 1, 1], Resources: { XObject: { Inner: nested } } })));
  two.node.addContentStream(ic.register(ic.stream("q 1 0 0 1 0 0 cm BI /W 2 /H 1 /CS /G /BPC 8 ID \x00\xff EI Q")));
  const imageDoc = await P.PDFDocument.load(await pics.save());
  const result = T.extractImages(
    [0, 1].map((pageIndex) => ({ doc: imageDoc, pageIndex, pageNumber: pageIndex + 1, sourceKey: "s1" })),
  );
  const fileNames = Object.keys(result.files).sort();
  assert.deepEqual(fileNames, [
    "page-001-01.jpg",
    "page-001-02.png",
    "page-002-01.png",
    "page-002-02.png",
    "page-002-03.png",
    "page-002-04.png",
    "page-002-05.png",
  ]);
  assert.deepEqual(Buffer.from(result.files["page-001-01.jpg"]), JPEG, "JPEG copied byte for byte");
  const byName = Object.fromEntries(result.exported.map((item) => [item.name, item]));
  const opaqueOut = readPng(result.files["page-001-02.png"]);
  assert.equal(opaqueOut.colorType, 2);
  for (let y = 0; y < 4; y++) assert.deepEqual(opaqueOut.rows[y], Array.from({ length: 5 }, (_, x) => rgb(x, y)).flat());
  const decodeAll = Object.fromEntries(
    fileNames.filter((name) => name.endsWith(".png")).map((name) => [name, readPng(result.files[name])]),
  );
  const alphaOut = Object.values(decodeAll).find((image) => image.colorType === 6);
  assert.ok(alphaOut, "soft mask merged into RGBA");
  assert.deepEqual(alphaOut.rows[1], [255, 0, 100, 60, 255, 100, 100, 120, 255, 200, 100, 180]);
  const bits = Object.values(decodeAll).find((image) => image.colorType === 0 && image.depth === 1);
  assert.deepEqual(bits.rows[0], [0b01011111]);
  const indexed = Object.values(decodeAll).find((image) => image.colorType === 3);
  assert.equal(indexed.depth, 2);
  assert.deepEqual(indexed.palette, [255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255]);
  assert.deepEqual(indexed.rows[0], [0b00011011]);
  const pred = Object.values(decodeAll).find((image) => image.width === 2 && image.height === 2);
  assert.deepEqual(pred.rows, sample);
  const iccOut = Object.values(decodeAll).find((image) => image.width === 1 && image.height === 1);
  assert.deepEqual(iccOut.rows[0], [7, 8, 9]);
  assert.equal(result.exported.filter((item) => item.format === "JPEG").length, 1, "shared JPEG exported once");
  assert.equal(byName["page-001-01.jpg"].width, 16);
  const reasons = result.skipped.map((item) => `${item.page}:${item.reason}`).join("|");
  assert.match(reasons, /2:JBIG2 images are not supported/);
  assert.match(reasons, /2:CMYK images are not converted/);
  assert.match(reasons, /2:it is a stencil mask/);
  assert.match(reasons, /2:inline images are not extracted/);
  assert.equal(result.skipped.length, 4);
  console.log(
    "PASS: split ranges, bookmark sections (direct, GoTo, named), hidden-data removal with intact content, attachment round trip, image extraction (byte-exact JPEG, PNG, alpha, 1-bit, indexed, predictor, ICC, nested forms, dedupe, skips).",
  );
}
