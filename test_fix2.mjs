import { chromium } from 'playwright';

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  
  console.log('=== Test: Help button with debug ===');
  await page.goto('http://localhost:3001/');
  await page.waitForLoadState('networkidle');
  
  // Check if setupHelpModal was called
  const setupCalled = await page.evaluate(() => {
    return window.setupHelpModalCalled || false;
  });
  console.log('setupHelpModal called:', setupCalled);
  
  // Check if event listener is attached
  const hasListener = await page.evaluate(() => {
    const btn = document.getElementById('helpBtn');
    // We can't directly check listeners, but we can check if clicking does anything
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
