// Run with playwright-core against a local development server.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const origin = process.env.TEST_ORIGIN || "http://localhost:5127";
const id = "10000000-0000-0000-0000-000000000001";
const owner_id = "20000000-0000-0000-0000-000000000002";
const rows = Array.from({length: 41}, (_, i) => ({
    id: "30000000-0000-0000-0000-" + String(i).padStart(12, "0"),
    owner_id, created_by: "Naz", truck_number: "TN" + (1000+i),
    partner_name: "Partner", partner_number: "123", driver_number: "456",
    driver_name: "", vehicle_type: "20 FEET"
}));
(async () => {
    const browser = await chromium.launch({executablePath: process.env.CHROME});
    try {
        const page = await browser.newPage({serviceWorkers: "block"});
        page.setDefaultTimeout(90000);
        await page.route("**/*", route => {
            const req = route.request(), url = new URL(req.url());
            if (url.pathname.includes("appsettings")) return route.fulfill({json: {
                Supabase: {Url: "https://mock.invalid", PublishableKey: "test"}
            }});
            if (url.origin === origin) return route.continue();
            assert.equal(url.hostname, "mock.invalid");
            if (url.pathname.endsWith("/token")) return route.fulfill({json: {
                access_token: "mock", refresh_token: "refresh", expires_in: 3600, user: {id}
            }});
            if (url.pathname.endsWith("is_member")) return route.fulfill({json:true});
            if (url.pathname.endsWith("customers")) return route.fulfill({json:[
                {id, owner_id, created_by:"Naz", transport_name:"Travel", customer_name:"Client", customer_number:"321"}
            ]});
            if (req.method() === "PATCH") {
                assert.equal(url.searchParams.get("id"), "eq."+rows[20].id);
                const change = req.postDataJSON();
                assert.ok(!("created_by" in change || "owner_id" in change));
                return route.fulfill({json:[{...rows[20],...change}]});
            }
            return route.fulfill({json:rows});
        });
        await page.goto(origin);
        await page.getByLabel("Username").fill("Admin");
        await page.getByLabel("Password").fill("mock");
        await page.locator("form button").click();
        const next = page.getByRole("button",{name:"Next"});
        await next.waitFor();
        assert.equal(await page.locator("tbody button").count(),20);
        await next.click();
        await page.getByLabel("Edit truck TN1020").click();
        await page.locator("form input").nth(1).fill("Changed");
        await page.locator("form .primary").click();
        await page.getByText("Truck updated.").waitFor();
        assert.match(await page.locator("tbody tr").first().innerText(),/changed/i);
        await next.click();
        assert.equal(await page.locator("tbody tr").count(),1);
        assert.ok(await next.isDisabled());
        await page.getByLabel("Filter Truck number").fill("TN1001");
        await page.getByLabel("Edit truck TN1001").waitFor();
        await page.getByText("Clear filters").click();
        await page.getByText("Page 1 of 3").waitFor();
        await page.locator("nav button").nth(1).click();
        await page.getByLabel("Edit customer Client").click();
        await page.getByText("Edit customer",{exact:true}).waitFor();
        console.log("Passed 20/20/1 paging, filter reset and cross-owner editing");
    } finally { await browser.close(); }
})();
