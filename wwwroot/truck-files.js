(() => {
    const load = (name, url) => {
        if (globalThis[name]) return Promise.resolve(globalThis[name]);
        return new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = url;
            script.onload = () => resolve(globalThis[name]);
            script.onerror = () => { script.remove(); reject(new Error("Could not load " + name + ". Check your connection and retry.")); };
            document.head.append(script);
        });
    };
    const excel = () => load("XLSX", "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js");
    const key = value => String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const aliases = [
        ["trucknumber", "truckno", "vehiclenumber", "vehicleno", "registrationnumber"],
        ["partnername", "partner", "transporter"],
        ["partnernumber", "partnerno", "partnerphone", "partnermobileno"],
        ["drivername", "driver"],
        ["drivernumber", "driverno", "driverphone", "drivermobileno"],
        ["vehicletype", "trucktype", "type"]
    ];
    const driverNameField = 3;
    function spreadsheetRows(rows, labels) {
        if (!rows.length) throw new Error("The first worksheet is empty.");
        const lookup = rows[0].map(key);
        const columns = aliases.map(names => lookup.findIndex(name => names.includes(name)));
        const missing = labels.filter((_, index) => index !== driverNameField && columns[index] === -1);
        if (missing.length) throw new Error("Missing Excel headers: " + missing.join(", ") + ".");
        return rows.slice(1).map(row => columns.map(column => String(row[column] ?? "").trim()));
    }
    function labeledRows(text) {
        const rows = [];
        let row = Array(6).fill("");
        for (const line of text.split(/\r?\n/)) {
            const match = line.match(/^\s*([^:]+):\s*(.+)$/);
            if (!match) continue;
            const index = aliases.findIndex(names => names.includes(key(match[1])));
            if (index < 0) continue;
            if (index === 0 && row[0]) {
                rows.push(row);
                row = Array(6).fill("");
            }
            row[index] = match[2].trim();
        }
        if (row.some(Boolean)) rows.push(row);
        return rows;
    }
    function tableRows(blocks) {
        const words = (blocks ?? []).flatMap(block => block.paragraphs)
            .flatMap(paragraph => paragraph.lines).flatMap(line => line.words)
            .filter(word => word.text.trim());
        const lines = [];
        for (const word of words.sort((a, b) => a.bbox.y0 - b.bbox.y0)) {
            const { y0, y1 } = word.bbox;
            const center = (y0 + y1) / 2;
            const line = lines.find(line => Math.abs(line.center - center) < Math.max(4, (y1 - y0) / 2));
            if (line) line.words.push(word);
            else lines.push({ center, words: [word] });
        }
        for (const line of lines) line.words.sort((a, b) => a.bbox.x0 - b.bbox.x0);
        for (const [index, line] of lines.entries()) {
            const columns = [];
            for (let i = 0; i < line.words.length; i++) {
                for (const length of [3, 2, 1]) {
                    const slice = line.words.slice(i, i + length);
                    if (slice.length !== length) continue;
                    const label = key(slice.map(word => word.text).join(" "));
                    const field = aliases.findIndex(names => names.includes(label));
                    if (field < 0 || columns.some(column => column.field === field)) continue;
                    columns.push({ field, x: (slice[0].bbox.x0 + slice.at(-1).bbox.x1) / 2 });
                    i += length - 1;
                    break;
                }
            }
            if (!aliases.every((_, field) => field === driverNameField || columns.some(column => column.field === field))) continue;
            return lines.slice(index + 1).map(line => {
                const row = Array(6).fill("");
                for (const word of line.words) {
                    const center = (word.bbox.x0 + word.bbox.x1) / 2;
                    const column = columns.reduce((a, b) => Math.abs(center - a.x) <= Math.abs(center - b.x) ? a : b);
                    row[column.field] = [row[column.field], word.text].filter(Boolean).join(" ");
                }
                return row;
            }).filter(row => row[0] && row.filter(Boolean).length >= 2);
        }
        return [];
    }
    // Find continuous rules before OCR so a blank cell cannot shift its neighbours.
    function rules(counts, span) {
        const bands = [];
        for (let i = 0; i < counts.length; i++) {
            if (counts[i] < span * .65) continue;
            if (bands.at(-1)?.end === i - 1) bands.at(-1).end = i;
            else bands.push({ start: i, end: i });
        }
        return bands;
    }

    // In a photo the table may occupy a small part of the screen, and its
    // opposite sides need not be parallel. Find long lines by voting for their
    // slope and intercept in sampled strips, then refine each line separately.
    function photoLines(length, breadth, gray, minSpan) {
        const step = Math.max(1, Math.floor(length / 160));
        const radius = Math.max(3, Math.round(breadth / 600));
        const samples = [];
        for (let x = 0; x < length; x += step) {
            const peaks = [];
            let best = 0, pos = 0;
            for (let y = 0; y < breadth; y++) {
                const light = Math.max(gray(x, Math.max(0, y - radius)), gray(x, Math.min(breadth - 1, y + radius)));
                const contrast = light - gray(x, y);
                if (light > 130 && contrast > 45) {
                    if (contrast > best) { best = contrast; pos = y; }
                } else if (best) {
                    peaks.push(pos);
                    best = 0;
                }
            }
            if (best) peaks.push(pos);
            samples.push({ x, peaks });
        }
        // Keep one slope per position so textured backgrounds cannot produce
        // an unbounded list of competing lines at the same location.
        const candidates = new Array(breadth);
        const votes = new Uint16Array(breadth);
        const minimum = Math.ceil(samples.length * minSpan);
        for (let rise = -Math.floor(length / 5); rise <= length / 5; rise += 2) {
            const slope = rise / length;
            votes.fill(0);
            for (const { x, peaks } of samples) {
                const shift = Math.round(slope * (x - length / 2));
                for (const peak of peaks) {
                    const y = peak - shift;
                    if (y >= 0 && y < breadth) votes[y]++;
                }
            }
            for (let y = 1; y < breadth - 1; y++) {
                const score = votes[y-1] + votes[y] + votes[y+1];
                if (score >= minimum && votes[y] >= votes[y-1] && votes[y] > votes[y+1]
                    && score > (candidates[y]?.score ?? 0))
                    candidates[y] = { mid: y, slope, score };
            }
        }
        const lines = [];
        for (const candidate of candidates.filter(Boolean).sort((a, b) => b.score - a.score)) {
            if (lines.some(line => Math.abs(line.mid - candidate.mid) <= radius * 2)) continue;
            let { mid, slope } = candidate;
            // Ignore isolated text strokes. Fit only the longest continuous run.
            let run = [], longest = [];
            for (const { x, peaks } of samples) {
                const expected = mid + slope * (x - length / 2);
                const y = peaks.find(p => Math.abs(p - expected) < 2.5);
                if (y === undefined) continue;
                if (run.length && x - run.at(-1).x > step * 3) run = [];
                run.push({ x, y });
                if (run.length > longest.length) longest = run;
            }
            if (longest.length < Math.max(3, minimum)) continue;
            const start = longest[0].x, end = longest.at(-1).x;
            if (longest.length * step < (end - start) * .75) continue;
            let sx = 0, sy = 0, sxx = 0, sxy = 0;
            for (const { x, y } of longest) {
                sx += x; sy += y; sxx += x*x; sxy += x*y;
            }
            const n = longest.length;
            slope = (n*sxy - sx*sy) / (n*sxx - sx*sx);
            const offset = (sy - slope * sx) / n;
            mid = offset + slope * length / 2;
            if (!lines.some(line => Math.abs(line.mid - mid) <= radius * 2))
                lines.push({ offset, mid, slope, start: start - step*3, end: end + step*3 });
        }
        return lines.sort((a, b) => a.mid - b.mid);
    }

    function photoGrid(pixels, width, height) {
        // Green carries the most luminance detail, including on tinted headers.
        const gray = (x, y) => pixels[(y * width + x) * 4 + 1];
        let ys = photoLines(width, height, gray, .33);
        if (ys.length < 3) return null;
        let xs = photoLines(height, width, (y, x) => gray(x, y), .14);
        // Keep only mutually intersecting rules. Browser tabs and the outer
        // screen edges can be longer than the lines in the register.
        function crosses(a, b) {
            const x = (b.offset + b.slope * a.offset) / (1 - a.slope * b.slope);
            const y = a.offset + a.slope * x;
            return x >= a.start && x <= a.end && y >= b.start && y <= b.end;
        }
        ys = ys.filter(y => xs.filter(x => crosses(y, x)).length >= 6);
        xs = xs.filter(x => ys.filter(y => crosses(y, x)).length >= Math.max(3, ys.length * .75));
        ys = ys.filter(y => xs.every(x => crosses(y, x)));
        return xs.length >= 6 && xs.length <= 25 && ys.length >= 3 && ys.length <= 1002 ? { xs, ys } : null;
    }

    // Map a tilted cell into a level rectangle. Using the slope at the cell
    // centre keeps the error small even with converging lines in a phone shot.
    function photoCell(xs, ys, i, j) {
        const left = xs[i], right = xs[i+1], top = ys[j], bottom = ys[j+1];
        const dx = (left.slope + right.slope) / 2;
        const dy = (top.slope + bottom.slope) / 2;
        const cx = ((left.offset + right.offset) + dx * (top.offset + bottom.offset)) / (2 * (1 - dx*dy));
        const cy = (top.offset + bottom.offset) / 2 + dy * cx;
        const w = right.offset - left.offset + (right.slope - left.slope) * cy;
        const h = bottom.offset - top.offset + (bottom.slope - top.slope) * cx;
        return { cx, cy, w, h, dx, dy };
    }

    // Estimate the background from the brighter third of the cell, excluding
    // white padding. This also works on phones without canvas filter support.
    function normalizePhoto({ data, width, height }, margin) {
        const histogram = new Uint32Array(256);
        let total = 0;
        for (let y = margin; y < height - margin; y++) {
            for (let x = margin; x < width - margin; x++) {
                histogram[data[4 * (y * width + x) + 1]]++;
                total++;
            }
        }
        let count = 0, background = 255;
        while (background > 0 && count < total * .35) count += histogram[background--];
        for (let p = 0; p < data.length; p += 4) {
            const gray = 255 + (data[p+1] - background + 10) * 2;
            data[p] = data[p+1] = data[p+2] = gray;
        }
    }

    async function gridRows(source, worker, labels) {
        const { width, height } = source;
        const pixels = source.getContext("2d").getImageData(0, 0, width, height).data;
        const vertical = new Uint32Array(width), horizontal = new Uint32Array(height);
        for (let y = 0, p = 0; y < height; y++) {
            for (let x = 0; x < width; x++, p += 4) {
                if (pixels[p] + pixels[p+1] + pixels[p+2] < 390) {
                    vertical[x]++;
                    horizontal[y]++;
                }
            }
        }
        let xs = rules(vertical, height), ys = rules(horizontal, width);
        let photo = false;
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        await worker.setParameters({ tessedit_pageseg_mode: "7" });
        async function cell(i, j, field, targetHeight = 56) {
            const { cx, cy, w, h, dx, dy } = photo ? photoCell(xs, ys, i, j) : {
                cx: (xs[i].end + 1 + xs[i+1].start) / 2, cy: (ys[j].end + 1 + ys[j+1].start) / 2,
                w: xs[i+1].start - xs[i].end - 1, h: ys[j+1].start - ys[j].end - 1, dx: 0, dy: 0
            };
            const inset = photo ? Math.max(3, Math.round(h * .09)) : 1;
            if (w <= inset * 2 || h <= inset * 2) return { text: "", uncertain: true };
            const scale = Math.min(4, targetHeight / h, 2000 / w);
            canvas.width = Math.round(w * scale) + 32;
            canvas.height = Math.round(h * scale) + 32;
            ctx.fillStyle = "white";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.save();
            ctx.translate(canvas.width / 2, canvas.height / 2);
            ctx.scale(scale, scale);
            ctx.beginPath();
            ctx.rect(-w/2 + inset, -h/2 + inset, w - 2*inset, h - 2*inset);
            ctx.clip();
            ctx.transform(1, -dy, -dx, 1, 0, 0);
            if (!photo) ctx.filter = "grayscale(1) contrast(180%)";
            if (photo) ctx.drawImage(source, -cx, -cy);
            else ctx.drawImage(source, cx - w/2, cy - h/2, w, h, -w/2, -h/2, w, h);
            ctx.restore();
            const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
            if (photo) {
                normalizePhoto(image, 16 + Math.ceil(inset * scale));
                ctx.putImageData(image, 0, 0);
            }
            const rgba = image.data;
            // Single-line OCR can hallucinate text in an empty driver cell.
            let ink = 0;
            for (let p = 1; p < rgba.length && ink < 20; p += 4) {
                if (rgba[p] < 145) ink++;
            }
            if (ink < 20) return { text: "", uncertain: true };
            const digits = field === 2 || field === 4;
            await worker.setParameters({ tessedit_char_whitelist: digits ? "0123456789" : "" });
            const { data } = await worker.recognize(canvas, {}, { blocks: true, text: true });
            const text = data.text.trim();
            const clipped = data.blocks?.some(({ bbox }) => bbox.x0 <= 20 || bbox.x1 >= canvas.width - 20);
            // A second scale can reveal a confused letter/digit. Only use
            // characters actually read by OCR, and flag disagreements for review.
            const registration = /^[A-Z]{2}\d{2}[A-Z]{1,3}\d{4}$/;
            const unusual = field === 0 && !registration.test(text);
            if (field === 0 && targetHeight === 56 && (photo || unusual)) {
                const retry = await cell(i, j, field, photo ? 48 : 76);
                if (retry.text !== text || unusual || (photo && data.confidence < 80)) {
                    const third = await cell(i, j, field, 64);
                    const readings = [text, retry.text, third.text].filter(Boolean);
                    const valid = readings.filter(value => registration.test(value));
                    const choice = valid.find(value => valid.indexOf(value) !== valid.lastIndexOf(value))
                        ?? valid[0] ?? readings[0] ?? "";
                    return { text: choice, uncertain: true };
                }
            }
            return { text, uncertain: clipped || unusual || (field === 1 && /[^A-Z0-9 .&-]/i.test(text)) || data.confidence < 80 || !text ||
                (digits && text.length !== 10) };
        }
        const headers = [], fields = [];
        async function readHeaders() {
            headers.length = fields.length = 0;
            for (let i = 0; i < xs.length - 1; i++) {
                let text, field;
                for (const height of [56, 76, 48]) {
                    ({ text } = await cell(i, 0, undefined, height));
                    field = aliases.findIndex(names => names.includes(key(text)));
                    if (field >= 0) break;
                }
                headers.push(text);
                fields.push(field);
            }
            return aliases.every((_, f) => {
                const count = fields.filter(field => field === f).length;
                return count === 1 || (f === driverNameField && count === 0);
            });
        }
        if (xs.length < 6 || xs.length > 25 || ys.length < 3 || ys.length > 1002 || !await readHeaders()) {
            const grid = photoGrid(pixels, width, height);
            if (!grid) return null;
            ({ xs, ys } = grid);
            photo = true;
            if (!await readHeaders()) return null;
        }
        const raw = [headers.join(" | ")], rows = [], warnings = [];
        for (let j = 1; j < ys.length - 1; j++) {
            const row = Array(6).fill(""), check = [], line = [];
            for (const [i, field] of fields.entries()) {
                if (field < 0) continue;
                const { text, uncertain } = await cell(i, j, field);
                line.push(text);
                row[field] = text;
                if (uncertain && (field !== driverNameField || text)) check.push(labels[field]);
            }
            raw.push(line.join(" | "));
            if (row.some(Boolean)) {
                rows.push(row);
                warnings.push(check.join(", "));
            }
        }
        return { rows, warnings, raw: raw.join("\n") };
    }

    async function recognize(file, labels) {
        const bitmap = await createImageBitmap(file);
        const source = document.createElement("canvas");
        // Bound canvas memory for high-resolution phone photos.
        const scale = Math.min(1, 4096 / Math.max(bitmap.width, bitmap.height),
            Math.sqrt(5000000 / (bitmap.width * bitmap.height)));
        source.width = Math.max(1, Math.round(bitmap.width * scale));
        source.height = Math.max(1, Math.round(bitmap.height * scale));
        const ctx = source.getContext("2d");
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, source.width, source.height);
        ctx.drawImage(bitmap, 0, 0, source.width, source.height);
        bitmap.close();
        const tesseract = await load("Tesseract", "https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js");
        const worker = await tesseract.createWorker("eng");
        try {
            const grid = await gridRows(source, worker, labels);
            if (grid?.rows.length) return grid;
            await worker.setParameters({ tessedit_pageseg_mode: "3", tessedit_char_whitelist: "" });
            const { data } = await worker.recognize(source, {}, { blocks: true, text: true });
            const labeled = labeledRows(data.text);
            const rows = labeled.some(row => row[0]) ? labeled : tableRows(data.blocks);
            return { rows, raw: data.text || grid?.raw || "", warnings: rows.map(() => "Check column alignment") };
        } finally {
            await worker.terminate();
        }
    }
    window.truckFiles = {
        async read(input, labels, resetInput = false) {
            try {
                return await window.truckFiles.readFile(input, labels, resetInput);
            } catch (error) {
                const message = error?.message || "";
                return { error: /^(Choose |Missing Excel headers:|The first worksheet|The workbook|Import at most|Could not load )/.test(message)
                    ? message.split("\n")[0] : "Could not process this file. Check the file and internet connection, then retry." };
            }
        },
        async readFile(input, labels, resetInput) {
            const file = input.files[0];
            if (!file) throw new Error("Choose a file first.");
            if (resetInput) input.value = "";
            if (file.size > 15 * 1024 * 1024) throw new Error("Choose a file smaller than 15 MB.");
            let rows, raw = null, warnings = [];
            if (/\.xlsx?$/i.test(file.name)) {
                const library = await excel();
                const book = library.read(await file.arrayBuffer(), { sheetRows: 1002, sheets: 0 });
                const sheet = book.Sheets[book.SheetNames[0]];
                if (!sheet) throw new Error("The workbook has no readable worksheets.");
                rows = spreadsheetRows(library.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: "", blankrows: false }), labels);
            } else if (file.type.startsWith("image/")) {
                ({ rows, raw, warnings } = await recognize(file, labels));
            } else {
                throw new Error("Choose an Excel workbook or image.");
            }
            rows = rows.filter(row => row.some(Boolean));

            if (rows.length > 1000) throw new Error("Import at most 1,000 trucks at a time.");
            return { rows, raw, warnings };
        },
        async export(labels, rows) {
            const library = await excel();
            const book = library.utils.book_new();
            library.utils.book_append_sheet(book, library.utils.aoa_to_sheet([labels, ...rows]), "Trucks");
            library.writeFileXLSX(book, "TruckTracker.xlsx");
        }
    };
})();
