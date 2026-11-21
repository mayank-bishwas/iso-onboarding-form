import { chromium } from 'playwright';

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await (await browser.newContext()).newPage();
  
  await page.goto('http://localhost:3001/');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1500);
  
  // Check if setupHelpModal was called
  const setupCalled = await page.evaluate(() => {
    return window.setupHelpModalCalled || false;
  });
  console.log('setupHelpModal called:', setupCalled);
  
  // Check if event listener is attached
  const hasListener = await page.evaluate(() => {
    const btn = document.getElementById('helpBtn');
    return btn ? 'exists' : 'not found';
  });
  console.log('helpBtn:', hasListener);
  
  // Try clicking and check class
  await page.click('#helpBtn');
  await page.waitForTimeout(500);
  
  const overlayClass = await page.evaluate(() => {
    return document.getElementById('helpModalOverlay').className;
  });
  console.log('Overlay class after click:', overlayClass);
  
  await browser.close();
})();
