import { chromium } from 'playwright';

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await (await browser.newContext()).newPage();
  
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
  
  await page.goto('http://localhost:3001/');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(2000);
  
  console.log('--- Errors ---');
  errors.forEach(e => console.log(e));
  if (!errors.length) console.log('(none)');
  
  // Check if setupHelpModal exists
  const info = await page.evaluate(() => ({
    hasSetupHelpModal: typeof setupHelpModal,
    hasSetupNavigation: typeof setupNavigation,
    hasNavigate: typeof navigate,
    hasHandleSubmit: typeof handleSubmit,
    hasAppState: typeof AppState,
    readyState: document.readyState,
  }));
  console.log('--- Globals ---');
  console.log(JSON.stringify(info, null, 2));
  
  // Check if event listener is attached by checking if clicking does anything
  await page.click('#helpBtn');
  await page.waitForTimeout(500);
  
  const overlayClass = await page.evaluate(() => {
    return document.getElementById('helpModalOverlay').className;
  });
  console.log('Overlay class after click:', overlayClass);
  
  await browser.close();
})();
