import { chromium } from 'playwright';

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await (await browser.newContext()).newPage();
  
  const logs = [];
  page.on('console', m => logs.push(m.type() + ': ' + m.text()));
  
  await page.goto('http://localhost:3001/');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(2000);
  
  console.log('--- Console logs ---');
  logs.forEach(l => console.log(l));
  
  // Check if init was called
  const initCalled = await page.evaluate(() => window.initCalled || false);
  console.log('init called:', initCalled);
  
  // Check if setupHelpModal was called
  const setupCalled = await page.evaluate(() => window.setupHelpModalCalled || false);
  console.log('setupHelpModal called:', setupCalled);
  
  // Check if setupNavigation was called
  const navCalled = await page.evaluate(() => window.setupNavigationCalled || false);
  console.log('setupNavigation called:', navCalled);
  
  await browser.close();
})();
