import { chromium } from 'playwright';

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  
  console.log('=== Test 1: Next navigation ===');
  await page.goto('http://localhost:3001/');
  await page.waitForLoadState('networkidle');
  
  // Check if we can find the email field and enter valid email
  const emailField = await page.$('input[type="email"]');
  if (emailField) {
    await emailField.fill('test@example.com');
    console.log('✓ Email field found and filled');
  } else {
    console.log('✗ Email field not found');
  }
  
  // Find and click Next button
  const nextBtn = await page.$('#nextBtn');
  if (nextBtn) {
    await nextBtn.click();
    console.log('✓ Next button clicked');
    
    // Wait and check if section 2 appears
    await page.waitForTimeout(1000);
    const currentSection = await page.$eval('body', el => {
      const active = el.querySelector('.section.active');
      if (active) return active.id;
      return 'none';
    });
    console.log('Current section after Next:', currentSection);
    
    const section2 = await page.$('#section2.active');
    if (section2) {
      console.log('✓ SUCCESS: Section 2 is now active after clicking Next');
    } else {
      console.log('✗ FAIL: Section 2 is NOT active after clicking Next');
    }
  } else {
    console.log('✗ Next button not found');
  }
  
  // Test 2: Help button
  console.log('\n=== Test 2: Help button ===');
  await page.goto('http://localhost:3001/');
  await page.waitForLoadState('networkidle');
  
  const helpBtn = await page.$('#helpBtn');
  if (helpBtn) {
    await helpBtn.click();
    console.log('✓ Help button clicked');
    
    await page.waitForTimeout(500);
    const overlay = await page.$('#helpModalOverlay.open');
    if (overlay) {
      console.log('✓ SUCCESS: Help modal opened');
    } else {
      console.log('✗ FAIL: Help modal did not open');
    }
    
    // Close the modal
    const closeBtn = await page.$('#helpModalClose');
    if (closeBtn) {
      await closeBtn.click();
      await page.waitForTimeout(500);
      const overlayClosed = await page.$('#helpModalOverlay.open');
      if (!overlayClosed) {
        console.log('✓ SUCCESS: Help modal closed');
      } else {
        console.log('✗ FAIL: Help modal did not close');
      }
    }
  } else {
    console.log('✗ Help button not found');
  }
  
  await browser.close();
})();
