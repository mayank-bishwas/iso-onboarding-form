import { chromium } from 'playwright';

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  // Capture all console messages
  let logs = [];
  page.on('console', msg => logs.push(`${msg.type()}: ${msg.text()}`));
  
  await page.goto('http://localhost:3001/');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(4000); // Wait for full initialization
  
  console.log('--- Console ---');
  logs.forEach(l => console.log(l));
  
  // Check window globals
  const info = await page.evaluate(() => ({
    hasSetupNavigation: typeof setupNavigation,
    hasSetupHelpModal: typeof setupHelpModal,
    hasNavigate: typeof navigate,
    hasHandleSubmit: typeof handleSubmit,
    hasAppState: typeof AppState,
    readyState: document.readyState,
    sectionCount: document.querySelectorAll('.section').length,
    progressStepsChildren: document.getElementById('progressSteps')?.children.length,
    helpBtnExists: !!document.getElementById('helpBtn'),
    nextBtnExists: !!document.getElementById('nextBtn'),
    overlayExists: !!document.getElementById('helpModalOverlay'),
  }));
  console.log('--- Globals ---');
  console.log(JSON.stringify(info, null, 2));
  
  // Test Next navigation
  console.log('\n=== Test Next ===');
  await page.click('#nextBtn');
  await page.waitForTimeout(1000);
  const currentSection = await page.$eval('body', el => {
    const active = el.querySelector('.section.active');
    return active ? active.id : 'none';
  });
  console.log('Current section after Next:', currentSection);
  
  // Test Help button
  console.log('\n=== Test Help ===');
  await page.click('#helpBtn');
  await page.waitForTimeout(1500);
  const overlayOpen = await page.evaluate(() => document.getElementById('helpModalOverlay').classList.contains('open'));
  console.log('Help modal open after click:', overlayOpen);
  
  await browser.close();
})();
