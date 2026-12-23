// Run against a local TruckTracker development server with playwright-core.
// Set TEST_ORIGIN, CHROME (optional), and PROFILE=desktop|android|iphone|firefox|pwa.
const { chromium, firefox, webkit, devices } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const profile = process.env.PROFILE || "desktop";
const engine = profile === "iphone" ? webkit : profile === "firefox" ? firefox : chromium;
const device = profile === "iphone" ? devices["iPhone 13"] : profile === "android" ? devices["Pixel 5"] : {};
const origin = process.env.TEST_ORIGIN || "http://localhost:5127";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "truck-session-"));
const key = "trucktracker.session.mock.invalid";
let context, page, mode = "", rotations = 0, passwords = 0;
const id = "10000000-0000-0000-0000-000000000001";
const token = () => ({ access_token: "access"+rotations, refresh_token: "refresh"+rotations, expires_in: 3600, user: { id } });

async function start() {
    context = await engine.launchPersistentContext(dir, {
        ...device, executablePath: engine === chromium ? process.env.CHROME : undefined,
        serviceWorkers: profile === "pwa" ? "allow" : "block",
        timeout: 120000
    });
    page = context.pages()[0] || await context.newPage();
    page.setDefaultTimeout(120000);
    page.on("pageerror", console.error);
    page.on("console", m => { if (m.type() === "error") console.log(m.text().slice(0,300)); });
    await context.route("**/*", async r => {
        const req = r.request(), url = new URL(req.url()), name = path.basename(url.pathname);
        if (name.startsWith("appsettings")) return r.fulfill({ json: {
            Supabase: { Url: "https://mock.invalid", PublishableKey: "test" }
        } });
        if (url.origin === origin) return r.continue();
        assert.equal(url.hostname, "mock.invalid");
        if (name === "token") {
            if (url.searchParams.get("grant_type") === "password") passwords++;
            else {
                assert.equal(req.postDataJSON().refresh_token, token().refresh_token);
                if (mode === "offline") return r.abort();
                if (mode === "revoked") return r.fulfill({ status: 400, json: { error_code: "refresh_token_not_found" } });
                rotations++;
            }
            return r.fulfill({ json: token() });
        }
        if (name === "logout") return r.fulfill({ status: 204 });
        assert.equal(req.headers().authorization, "Bearer "+token().access_token);
        if (mode === "401") {
            mode = "";
            return r.fulfill({ status: 401, json: {} });
        }
        if (name === "user") return r.fulfill({ json: { id, email: "naz@users.trucktracker.invalid" } });
        if (name === "trucktracker_is_member") {
            if (mode === "delayed") await new Promise(resolve => setTimeout(resolve, 1500));
            return r.fulfill({ json: mode !== "denied" });
        }
        return r.fulfill({ json: [] });
    });
}
const storage = () => page.evaluate(k => localStorage.getItem(k), key);
const expire = () => page.evaluate(k => {
    const value = JSON.parse(localStorage.getItem(k));
    value.expires = 1;
    localStorage.setItem(k, JSON.stringify(value));
}, key);
async function login(name = "Naz") {
    await page.getByLabel("Username").fill(name);
    await page.getByLabel("Password").fill("test-only-password");
    await page.locator("form button").click();
    await page.locator("nav").waitFor();
    assert.equal(await page.locator(".account .nav-caption").textContent(), "Account (" + name + ")");
}
(async () => {
    try {
        await start();
        await page.goto(origin);
        await login();
        if (profile === "pwa") {
            const cdp = await context.newCDPSession(page);
            const manifestId = origin + "/";
            await cdp.send("PWA.install", { manifestId });
            try {
                const popup = context.waitForEvent("page", p => p.url() === manifestId);
                const launch = await cdp.send("PWA.launch", { manifestId });
                // Chrome returns the tab target. Playwright attaches to its child page.
                const { targetInfo } = await cdp.send("Target.getTargetInfo", { targetId: launch.targetId });
                assert.equal(targetInfo.url, manifestId);
                page = await popup;
                page.setDefaultTimeout(120000);
                console.log("Standalone media query:", await page.evaluate(() => matchMedia("(display-mode: standalone)").matches));
                await page.reload();
                await page.locator("nav, .login, [role=alert]").first().waitFor();
                assert.ok(await page.locator("nav").count(), await page.locator("body").innerText());
                await page.getByRole("button", { name: "Import", exact: true }).click();
                await page.locator("#truck-file").waitFor();
                await expire();
                await page.reload();
                await page.locator("#truck-file").waitFor();
                assert.equal(rotations,1);
                assert.equal(passwords,1);
                console.log("Installed Chrome PWA passed session restore, refresh and import navigation");
            } finally { await cdp.send("PWA.uninstall", { manifestId }); }
            return;
        }
        assert.doesNotMatch(await storage(), /naz|password|email/i);
        await page.locator("nav button").nth(1).click();
        await page.getByText("Customer register",{exact:true}).waitFor();
        mode = "delayed";
        await page.reload();
        await page.locator("progress").waitFor();
        assert.equal(await page.locator("input[type=password]").count(),0);
        await page.getByText("Customer register",{exact:true}).waitFor();
        mode = "";
        await page.getByRole("button", { name: "Import", exact: true }).click();
        await page.locator("#truck-file").waitFor();
        await expire();
        await context.close();
        await start();
        await page.goto(origin+"/#import");
        await page.locator("#truck-file").waitFor();
        assert.equal(rotations,1);
        assert.equal(await page.locator(".account .nav-caption").textContent(), "Account (Naz)");
        assert.equal(passwords,1);
        mode = "401";
        await page.locator("nav button").nth(1).click();
        await page.waitForFunction(() => !document.querySelector("nav button").disabled);
        assert.equal(rotations,2);
        await expire();
        mode = "offline";
        await page.reload();
        await page.getByText("Retry",{exact:true}).waitFor();
        assert.ok(await storage());
        mode = "";
        await page.getByText("Retry",{exact:true}).click();
        await page.getByText("Customer register",{exact:true}).waitFor();
        assert.equal(rotations,3);
        mode = "revoked";
        await expire();
        await page.reload();
        await page.getByLabel("Password").waitFor();
        assert.equal(await storage(),null);
        mode = "";
        await login("Zaf");
        await page.locator("nav button").last().click();
        await page.getByLabel("Password").waitFor();
        assert.equal(await storage(),null);
        await page.reload();
        await page.getByLabel("Password").waitFor();
        console.log(profile, "passed restart, restoration, refresh, retry, revocation and sign-out");
    } finally {
        await context?.close();
        fs.rmSync(dir,{ recursive:true, force:true });
    }
})();
