import { chromium } from 'playwright';

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  
  console.log('=== Debug: Check DOM structure ===');
  await page.goto('http://localhost:3001/');
  await page.waitForLoadState('networkidle');
  
  // Check if helpModalOverlay is in the DOM
  const overlayExists = await page.evaluate(() => {
    return !!document.getElementById('helpModalOverlay');
  });
  console.log('helpModalOverlay in DOM:', overlayExists);
  
  // Check if helpBtn is in the DOM
  const helpBtnExists = await page.evaluate(() => {
    return !!document.getElementById('helpBtn');
  });
  console.log('helpBtn in DOM:', helpBtnExists);
  
  // Check if nextBtn is in the DOM
  const nextBtnExists = await page.evaluate(() => {
    return !!document.getElementById('nextBtn');
  });
  console.log('nextBtn in DOM:', nextBtnExists);
  
  // Check if there are any JS errors
  const errors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') {
      errors.push(msg.text());
    }
  });
  
  await page.waitForTimeout(1000);
  if (errors.length > 0) {
    console.log('JS errors:', errors);
  } else {
    console.log('No JS errors detected');
  }
  
  await browser.close();
})();
