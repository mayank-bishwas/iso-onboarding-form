import { chromium } from 'playwright';

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await (await browser.newContext()).newPage();
  
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
  
  await page.goto('http://localhost:3001/');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1500);
  
  console.log('--- Errors ---');
  errors.forEach(e => console.log(e));
  if (!errors.length) console.log('(none)');
  
  // Check what globals exist
  const info = await page.evaluate(() => ({
    hasInit: typeof init,
    hasSetupHelpModal: typeof setupHelpModal,
    hasSetupNavigation: typeof setupNavigation,
    hasNavigate: typeof navigate,
    hasAppState: typeof AppState,
    readyState: document.readyState,
    sectionCount: document.querySelectorAll('.section').length,
    progressStepsChildren: document.getElementById('progressSteps')?.children.length,
  }));
  console.log('--- Globals ---');
  console.log(JSON.stringify(info, null, 2));
  
  await browser.close();
})();
