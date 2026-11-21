import { chromium } from 'playwright';

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  
  console.log('=== Test: Help button ===');
  await page.goto('http://localhost:3001/');
  await page.waitForLoadState('networkidle');
  
  // Wait for initial load
  await page.waitForSelector('#helpBtn');
  
  const helpBtn = await page.$('#helpBtn');
  await helpBtn.click();
  console.log('✓ Clicked help button');
  
  // Wait for modal to appear
  await page.waitForFunction(() => document.getElementById('helpModalOverlay').classList.contains('open'), { timeout: 5000 });
  console.log('✓ Modal opened (class open)');
  
  // Check overlay visibility
  const overlayVisible = await page.evaluate(() => {
    return document.getElementById('helpModalOverlay').classList.contains('open');
  });
  console.log('Overlay open:', overlayVisible);
  
  // Close modal
  const closeBtn = await page.$('#helpModalClose');
  if (closeBtn) {
    await closeBtn.click();
    await page.waitForTimeout(1000);
    const closed = await page.evaluate(() => document.getElementById('helpModalOverlay').classList.contains('open'));
    console.log('After close, overlay open:', closed);
    
    // Should be false now
    if (!closed) {
      console.log('✓ SUCCESS: Help modal closed properly');
    } else {
      console.log('✗ FAIL: Help modal still open after close');
    }
  } else {
    console.log('✗ Close button not found');
  }
  
  await browser.close();
})();
