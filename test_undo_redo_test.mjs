import { chromium } from 'playwright';

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  
  console.log('=== Debug: Check page state ===');
  await page.goto('http://localhost:3001/');
  await page.waitForLoadState('networkidle');
  
  // Check if helpBtn exists and is visible
  const helpBtn = await page.$('#helpBtn');
  if (helpBtn) {
    const isVisible = await helpBtn.isVisible();
    console.log('Help button exists:', isVisible);
  } else {
    console.log('Help button NOT found');
  }
  
  // Check if helpModalOverlay exists
  const overlay = await page.$('#helpModalOverlay');
  if (overlay) {
    const isVisible = await overlay.isVisible();
    console.log('Help modal overlay exists:', isVisible);
  } else {
    console.log('Help modal overlay NOT found');
  }
  
  // Check if nextBtn exists and is visible
  const nextBtn = await page.$('#nextBtn');
  if (nextBtn) {
    const isVisible = await nextBtn.isVisible();
    console.log('Next button exists:', isVisible);
  } else {
    console.log('Next button NOT found');
  }
  
  // Check current section
  const currentSection = await page.$eval('body', el => {
    const active = el.querySelector('.section.active');
    if (active) return active.id;
    return 'none';
  });
  console.log('Current section:', currentSection);
  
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
