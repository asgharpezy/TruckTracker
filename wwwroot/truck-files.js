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
                    columns.push({ field, x: slice[0].bbox.x0 });
                    i += length - 1;
                    break;
                }
            }
            if (!aliases.every((_, field) => field === driverNameField || columns.some(column => column.field === field))) continue;
            return lines.slice(index + 1).map(line => {
                const row = Array(6).fill("");
                for (const word of line.words) {
                    const column = columns.findLast(column => word.bbox.x0 >= column.x - 8) ?? columns[0];
                    row[column.field] = [row[column.field], word.text].filter(Boolean).join(" ");
                }
                return row;
            }).filter(row => row[0] && row.filter(Boolean).length >= 2);
        }
        return [];
    }
    async function recognize(file) {
        const tesseract = await load("Tesseract", "https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js");
        const worker = await tesseract.createWorker("eng");
        try {
            const { data } = await worker.recognize(file, {}, { blocks: true });
            const labeled = labeledRows(data.text);
            return labeled.some(row => row[0]) ? labeled : tableRows(data.blocks);
        } finally {
            await worker.terminate();
        }
    }
    window.truckFiles = {
        async read(input, labels, resetInput = false) {
            const file = input.files[0];
            if (!file) throw new Error("Choose a file first.");
            if (resetInput) input.value = "";
            if (file.size > 15 * 1024 * 1024) throw new Error("Choose a file smaller than 15 MB.");
            let rows;
            if (/\.xlsx?$/i.test(file.name)) {
                const library = await excel();
                const book = library.read(await file.arrayBuffer(), { sheetRows: 1002, sheets: 0 });
                const sheet = book.Sheets[book.SheetNames[0]];
                if (!sheet) throw new Error("The workbook has no readable worksheets.");
                rows = spreadsheetRows(library.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: "", blankrows: false }), labels);
            } else if (file.type.startsWith("image/")) {
                rows = await recognize(file);
            } else {
                throw new Error("Choose an Excel workbook or image.");
            }
            rows = rows.filter(row => row.some(Boolean));
            if (!rows.length) throw new Error("No truck rows found. Check the headers or try a clearer image.");
            if (rows.length > 1000) throw new Error("Import at most 1,000 trucks at a time.");
            return rows;
        },
        async export(labels, rows) {
            const library = await excel();
            const book = library.utils.book_new();
            library.utils.book_append_sheet(book, library.utils.aoa_to_sheet([labels, ...rows]), "Trucks");
            library.writeFileXLSX(book, "TruckTracker.xlsx");
        }
    };
})();
