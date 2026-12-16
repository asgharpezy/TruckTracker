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
        const xs = rules(vertical, height), ys = rules(horizontal, width);
        if (xs.length < 6 || xs.length > 25 || ys.length < 3 || ys.length > 1002) return null;
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        await worker.setParameters({ tessedit_pageseg_mode: "7" });
        async function cell(i, j, field, targetHeight = 56) {
            const x = xs[i].end + 1, y = ys[j].end + 1;
            const w = xs[i+1].start - x, h = ys[j+1].start - y;
            if (w < 3 || h < 3) return { text: "", uncertain: true };
            // A blank optional cell can produce noise in single-line OCR.
            // Inspect the interior only, excluding antialiasing at the grid edges.
            if (j > 0) {
                let ink = 0;
                for (let py = y + 1; py < y + h - 1 && ink < 4; py++) {
                    for (let px = x + 1; px < x + w - 1 && ink < 4; px++) {
                        const p = 4 * (py * width + px);
                        if (pixels[p] + pixels[p+1] + pixels[p+2] < 480) ink++;
                    }
                }
                if (ink < 4) return { text: "", uncertain: true };
            }
            const scale = Math.min(4, targetHeight / h);
            canvas.width = Math.round(w * scale) + 32;
            canvas.height = Math.round(h * scale) + 32;
            ctx.fillStyle = "white";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.filter = "grayscale(1) contrast(180%)";
            ctx.drawImage(source, x, y, w, h, 16, 16, canvas.width - 32, canvas.height - 32);
            const digits = field === 2 || field === 4;
            await worker.setParameters({ tessedit_char_whitelist: digits ? "0123456789" : "" });
            const { data } = await worker.recognize(canvas, {}, { blocks: true, text: true });
            const text = data.text.trim();
            const clipped = data.blocks?.some(({ bbox }) => bbox.x0 <= 20 || bbox.x1 >= canvas.width - 20);
            // Re-read ambiguous registrations at a second resolution. Never
            // silently correct characters or discard a nonstandard registration.
            const unusual = field === 0 && !/^[A-Z]{2}\d{2}[A-Z]{1,3}\d{4}$/.test(text);
            if (unusual && targetHeight === 56) {
                const retry = await cell(i, j, field, 76);
                if (retry.text && (!text || /\d{4}$/.test(retry.text))) return { text: retry.text, uncertain: true };
            }
            return { text, uncertain: clipped || unusual || (field === 1 && /[^A-Z0-9 .&-]/i.test(text)) || data.confidence < 80 || !text ||
                (digits && text.length !== 10) };
        }
        const headers = [], fields = [];
        for (let i = 0; i < xs.length - 1; i++) {
            const { text } = await cell(i, 0);
            headers.push(text);
            fields.push(aliases.findIndex(names => names.includes(key(text))));
        }
        if (!aliases.every((_, f) => f === driverNameField || fields.includes(f))) return null;
        const raw = [headers.join(" | ")], rows = [], warnings = [];
        for (let j = 1; j < ys.length - 1; j++) {
            const row = Array(6).fill(""), check = [], line = [];
            for (const [i, field] of fields.entries()) {
                if (field < 0) continue;
                const { text, uncertain } = await cell(i, j, field);
                line.push(text);
                row[field] = text;
                if (uncertain && field !== driverNameField) check.push(labels[field]);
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
        source.width = bitmap.width;
        source.height = bitmap.height;
        const ctx = source.getContext("2d");
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, source.width, source.height);
        ctx.drawImage(bitmap, 0, 0);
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
