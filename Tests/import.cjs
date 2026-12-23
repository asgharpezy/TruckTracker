// Run with playwright-core, tesseract.js@6.0.1 and @tesseract.js-data/eng installed.
// Start the development server, then run node Tests/import.cjs <register.jpeg or TruckRegister.png>.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.dirname(require.resolve("tesseract.js/package.json"));
const origin = process.env.TEST_ORIGIN || "http://localhost:5127";
const id = "10000000-0000-0000-0000-000000000001";

(async () => {
    const browser = await chromium.launch({ executablePath: process.env.CHROME });
    try {
        const page = await browser.newPage({ viewport: { width: 360, height: 800 }, serviceWorkers: "block" });
        page.setDefaultTimeout(90000);
        page.on("pageerror", console.error);
        const batches = [];
        await page.route("**/*", route => {
            const request = route.request();
            const url = new URL(request.url());
            const name = path.basename(url.pathname);
            if (name.startsWith("appsettings")) return route.fulfill({ json: {
                Supabase: { Url: "https://mock.invalid", PublishableKey: "test" }
            } });
            if (url.origin === new URL(origin).origin) return route.continue();
            if (url.hostname === "mock.invalid") {
                if (name === "token") return route.fulfill({ json: { access_token: "mock", refresh_token: "mock-refresh", expires_in: 3600, user: { id } } });
                if (name === "trucktracker_is_member") return route.fulfill({ json: true });
                assert.equal(name, "trucktracker_trucks");
                if (request.method() === "GET") return route.fulfill({ json: [{
                    truck_number: "xx 01-ab0001", partner_name: "Example Partner", partner_number: "0000000001",
                    driver_number: "0000000002", driver_name: "", vehicle_type: "22F", created_by: "Admin", id
                }] });
                batches.push(request.postDataJSON());
                return route.fulfill({ json: batches.at(-1).map(row => ({ ...row, created_by: "Naz" })) });
            }
            const folder = name.includes("traineddata") ? "../@tesseract.js-data/eng/4.0.0_best_int"
                : name.includes("core") ? "../tesseract.js-core" : "dist";
            return route.fulfill({ path: path.join(root, folder, name), headers: { "Access-Control-Allow-Origin": "*" } });
        });
        await page.goto(origin);
        await page.getByLabel("Username").fill("Naz");
        await page.getByLabel("Password").fill("mock");
        await page.getByText("Sign in", { exact: true }).last().click();
        await page.getByRole("button", { name: "Import", exact: true }).click();
        // A non-register PNG should expose OCR text without an interop stack trace.
        const png = await page.evaluate(() => {
            const canvas = document.createElement("canvas");
            canvas.width = 640;
            canvas.height = 140;
            const context = canvas.getContext("2d");
            context.fillStyle = "white";
            context.fillRect(0, 0, 640, 140);
            context.fillStyle = "black";
            context.font = "48px sans-serif";
            context.fillText("TEST DOCUMENT", 30, 80);
            return canvas.toDataURL().split(",")[1];
        });
        await page.setInputFiles("#truck-file", { name: "test.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
        await page.locator("main .primary").first().click();
        await page.locator("details[open] pre").waitFor();
        assert.match(await page.locator("pre").innerText(), /DOCUMENT/i);
        assert.doesNotMatch(await page.locator("[role=alert]").innerText(), /https?:|\.js:/);
        assert.equal(batches.length, 0);
        if (process.env.SHEETJS) {
            await page.addScriptTag({ path: process.env.SHEETJS });
            const workbook = await page.evaluate(() => {
                const book = XLSX.utils.book_new();
                XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
                    ["Partner Number", "Truck No", "Partner Name", "Vehicle Type", "Driver No"],
                    ["0123456789", "AB1234", "Demo", "22F", "1234567890"]
                ]), "Trucks");
                return XLSX.write(book, { bookType: "xlsx", type: "base64" });
            });
            await page.setInputFiles("#truck-file", { name: "test.xlsx", mimeType: "application/octet-stream",
                buffer: Buffer.from(workbook, "base64") });
            await page.locator("main .primary").first().click();
            await page.waitForSelector("fieldset.fresh");
            assert.deepEqual(await page.locator("fieldset input, fieldset select").evaluateAll(nodes => nodes.map(n => n.value)),
                ["AB1234", "Demo", "0123456789", "", "1234567890", "22 FEET"]);
        }
        await page.setInputFiles("#truck-file", process.argv[2]);
        // Simulate a tilted screen photo with a browser toolbar and large margins.
        // The table covers less than half the frame height.
        const photo = await page.locator("#truck-file").evaluate(async input => {
            const bitmap = await createImageBitmap(input.files[0]);
            const canvas = document.createElement("canvas");
            canvas.width = 2020;
            canvas.height = 1530;
            const ctx = canvas.getContext("2d");
            ctx.fillStyle = "#252736";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.fillStyle = "#efefef";
            ctx.fillRect(50, 40, 1920, 225);
            ctx.font = "36px Arial";
            ctx.fillStyle = "#111";
            ctx.fillText("Browser     |     Messages     |     TruckTracker", 110, 105);
            ctx.translate(canvas.width / 2, canvas.height / 2);
            ctx.rotate(2 * Math.PI / 180);
            ctx.drawImage(bitmap, -800, -373, 1600, 747);
            bitmap.close();
            return canvas.toDataURL("image/jpeg", .90).split(",")[1];
        });
        await page.setInputFiles(".camera-picker input", {
            name: "screen.jpg", mimeType: "image/jpeg", buffer: Buffer.from(photo, "base64")
        });
        await page.waitForSelector("fieldset:nth-of-type(15)", { timeout: 120000 });
        assert.equal(await page.locator(".camera-picker input").inputValue(), "");
        assert.equal(batches.length, 0);
        const cameraRows = await page.locator("fieldset").evaluateAll(rows =>
            rows.map(row => [...row.querySelectorAll("input,select")].map(field => field.value)));
        assert.equal(cameraRows.length, 15);
        assert.ok(cameraRows.every(([truck, partner, phone, driver, driverPhone, vehicle]) =>
            truck && partner && /^\d{10}$/.test(phone) && driver === "" && /^\d{10}$/.test(driverPhone) && vehicle));
        assert.doesNotMatch(await page.locator("pre").innerText(), /Browser|TruckTracker/i);
        // Read the original file using the other input and wait for a fresh preview.
        const cameraRow = await page.locator("fieldset").first().elementHandle();
        await page.getByRole("button", { name: "Read file" }).click();
        await cameraRow.waitForElementState("hidden");
        await page.waitForSelector("fieldset:nth-of-type(15)", { timeout: 120000 });
        assert.equal(await page.locator("fieldset").count(), 15);
        assert.ok(await page.locator("fieldset").evaluateAll(rows =>
            rows.every(row => row.querySelectorAll("input")[3].value === "")));
        const fileRows = await page.locator("fieldset").evaluateAll(rows =>
            rows.map(row => [...row.querySelectorAll("input,select")].map(field => field.value)));
        for (let i = 0; i < fileRows.length; i++) {
            // The two inputs should keep phone columns and vehicle types aligned.
            for (const field of [2, 4, 5])
                assert.ok(cameraRows[i][field] === fileRows[i][field], `Row ${i + 1}, field ${field} differs`);
        }
        assert.equal(batches.length, 0);
        // Use synthetic contact details for the duplicate fixture.
        const second = page.locator("fieldset").nth(1);
        for (const [i, value] of ["XX01AB0001", "Example Partner", "0000000001", "", "0000000002"].entries())
            await second.locator("input").nth(i).fill(value);
        assert.equal(await page.locator("fieldset.fresh").count(), 14);
        assert.equal(await page.locator("fieldset.duplicate").count(), 1);
        // Low-confidence cells vary with rasterization. The first registration
        // has an unusual format and should always have a review warning.
        assert.match(await page.locator("fieldset").first().locator("strong").innerText(), /truck number/i);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
        const first = page.locator("fieldset input").first();
        await first.fill("XX01AB0001");
        assert.equal(await page.locator("fieldset.fresh").count(), 14);
        assert.equal(await page.locator("fieldset.duplicate").count(), 1);
        for (const field of await second.locator("input").all()) {
            const before = await field.inputValue();
            await field.fill(before + "1");
            assert.equal(await page.locator("fieldset.duplicate").count(), 0);
            await field.fill(before);
        }
        await second.locator("select").selectOption("20 FEET");
        assert.equal(await page.locator("fieldset.fresh").count(), 15);
        await second.locator("select").selectOption("22 FEET");
        assert.equal(await page.locator("fieldset.duplicate").count(), 1);
        const firstFields = page.locator("fieldset").first().locator("input");
        for (const i of [1, 2, 4]) {
            await firstFields.nth(i).fill(await second.locator("input").nth(i).inputValue());
        }
        assert.equal(await page.locator("fieldset.duplicate").count(), 1);
        await page.locator("fieldset select").first().selectOption("22 FEET");
        assert.equal(await page.locator("fieldset.duplicate").count(), 2);
        await firstFields.nth(3).fill("New Driver");
        assert.equal(await page.locator("fieldset.fresh").count(), 14);
        await second.locator("input").nth(3).fill("NEW DRIVER");
        assert.equal(await page.locator("fieldset.duplicate").count(), 1);
        assert.match(await second.locator("legend").innerText(), /repeated in file/i);
        await second.locator("input").nth(3).fill("");
        await second.locator("select").selectOption("20 FEET");
        await page.locator("form .primary").click();
        await page.getByText(/Added 15 truck/).waitFor();
        assert.equal(batches.length, 1);
        assert.equal(batches[0].length, 15);
        assert.equal(batches[0][0].truck_number, "XX01AB0001");
        assert.equal(batches[0][1].vehicle_type, "20 FEET");
        assert.equal(batches[0][0].driver_name, "NEW DRIVER");
        assert.ok(batches[0].every(row => !row.created_by && !row.owner_id && /^(20|22) FEET$/.test(row.vehicle_type)));
        console.log("Passed mobile screen photo, file preview, duplicate editing and single batch save");
    } finally {
        await browser.close();
    }
})();
