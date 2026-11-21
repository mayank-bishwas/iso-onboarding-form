import { chromium } from 'playwright';

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await (await browser.newContext()).newPage();
  
  const logs = [];
  page.on('console', m => logs.push(m.type() + ': ' + m.text()));
  
  await page.goto('http://localhost:3001/');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(3000);
  
  console.log('--- Console logs ---');
  logs.forEach(l => console.log(l));
  
  // Check if script executed
  const scriptExecuted = await page.evaluate(() => {
    return typeof AppState !== 'undefined';
  });
  console.log('AppState defined:', scriptExecuted);
  
  // Check if DOMContentLoaded fired
  const readyState = await page.evaluate(() => document.readyState);
  console.log('document.readyState:', readyState);
  
  // Check if init function exists
  const hasInit = await page.evaluate(() => typeof init);
  console.log('init function:', hasInit);
  
  await browser.close();
})();
