// Run against the development server with playwright-core installed.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const origin = process.env.TEST_ORIGIN || "http://localhost:5127";

(async () => {
    const browser = await chromium.launch({executablePath: process.env.CHROME});
    try {
        const page = await browser.newPage({serviceWorkers: "block"});
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        page.setDefaultTimeout(90000);
        // Keep startup pending so the test can step through Blazor's progress.
        await page.route("**/blazor.webassembly*.js", route => route.fulfill({
            contentType: "application/javascript",
            body: "window.Blazor={start:()=>new Promise((resolve,reject)=>{window.failBoot=reject})};"
        }));
        for (const [width, height, light, reduced] of [
            [1100, 700, false, false], [390, 844, true, false],
            [320, 568, false, true], [740, 260, true, false]
        ]) {
            await page.setViewportSize({width, height});
            await page.emulateMedia({reducedMotion: reduced ? "reduce" : "no-preference"});
            await page.goto(origin);
            await page.evaluate(light => localStorage.setItem("trucktracker.sidebar",light?"wide:light":"wide:dark"),light);
            await page.reload();
            await page.locator(".loader-scene").waitFor();
            assert.equal(await page.locator("html").getAttribute("data-theme"),light?"light":"dark");
            const centered = await page.evaluate(() => {
                const top = document.querySelector(".loader-brand").getBoundingClientRect().top;
                const bottom = document.querySelector(".startup-track").getBoundingClientRect().bottom;
                const scene = document.querySelector(".loader-scene").getBoundingClientRect();
                return Math.abs((top + bottom) / 2 - innerHeight / 2) < 1 &&
                    Math.abs((scene.left + scene.right) / 2 - innerWidth / 2) < 1 &&
                    document.documentElement.scrollWidth <= innerWidth &&
                    document.documentElement.scrollHeight <= innerHeight;
            });
            assert.ok(centered, "Loader should fit and be centered at " + width + "x" + height);
            console.log("Centered at", width, height);
            const loaded = page.locator('.cargo use[visibility="visible"]');
            const step = async (percent,count) => {
                await page.evaluate(percent => {
                    const root = document.documentElement;
                    root.style.setProperty("--blazor-load-percentage",percent+"%");
                    root.style.setProperty("--blazor-load-percentage-text",'"'+percent+'%"');
                },percent);
                await page.waitForFunction(expected =>
                    document.querySelectorAll('.cargo use[visibility="visible"]').length === expected,count,{timeout:5000});
                assert.equal(await page.locator(".startup-track").evaluate(el =>
                    Math.round(100*el.firstElementChild.offsetWidth/el.offsetWidth)),percent);
            };
            assert.equal(await loaded.count(),0);
            await step(25,1);
            await step(50,2);
            await step(75,3);
            await step(100,4);
            await page.waitForSelector('.straps[visibility="visible"]',{timeout:5000});
            await page.evaluate(() => window.failBoot(new Error("Test startup failure")));
            await page.getByRole("link",{name:"Retry"}).waitFor();
            assert.equal(await page.locator("truck-loader").count(),0);
        }
        await page.unroute("**/blazor.webassembly*.js");
        await page.route("**/appsettings*.json",route=>route.fulfill({json:{
            Supabase:{Url:"https://mock.invalid",PublishableKey:"test"}
        }}));
        await page.goto(origin);
        await page.getByLabel("Username").waitFor();
        assert.equal(await page.locator("truck-loader").count(),0);
        assert.deepEqual(errors,[]);
        console.log("Passed forklift progress, both themes, reduced motion, retry and real Blazor startup");
    } finally { await browser.close(); }
})();
