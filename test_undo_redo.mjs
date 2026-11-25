import { chromium } from 'playwright';

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  const errors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  let passed = 0;
  let failed = 0;
  const results = [];

  function check(name, condition, detail = '') {
    if (condition) { passed++; results.push(`PASS: ${name}`); }
    else { failed++; results.push(`FAIL: ${name} ${detail}`); }
  }

  try {
    await page.goto('http://localhost:3001/');
    await page.waitForLoadState('networkidle');

    // Test 1: Every applicable text input and textarea has an Undo/Redo control
    const undoRedoBtns = await page.locator('.undo-redo-btn').count();
    const inputs = await page.locator('input:not([type="file"]):not([type="hidden"]), textarea').count();
    check('Undo/Redo buttons exist', undoRedoBtns > 0, `found ${undoRedoBtns} buttons`);
    check('Undo/Redo count matches input count', undoRedoBtns === inputs, `buttons=${undoRedoBtns}, inputs=${inputs}`);

    // Test 2: Empty fields show an inactive control
    const emailBtn = page.locator('.undo-redo-btn[data-target="email"]');
    const emailDisabled = await emailBtn.isDisabled();
    check('Empty email field shows inactive Undo control', emailDisabled === true, `disabled=${emailDisabled}`);

    // Test 3: Typing activates Undo
    await page.locator('#email').fill('test@example.com');
    const emailBtnAfterType = page.locator('.undo-redo-btn[data-target="email"]');
    const emailActiveAfterType = await emailBtnAfterType.isDisabled();
    check('Typing activates Undo control', emailActiveAfterType === false, `disabled=${emailActiveAfterType}`);

    // Test 4: Undo restores previous value and switches to Redo
    await page.locator('#email').fill('new@example.com');
    await page.waitForTimeout(100);
    await emailBtnAfterType.click();
    await page.waitForTimeout(100);
    const emailValueAfterUndo = await page.locator('#email').inputValue();
    const emailBtnAfterUndo = page.locator('.undo-redo-btn[data-target="email"]');
    const emailRedoMode = await emailBtnAfterUndo.evaluate(b => b.classList.contains('redo-mode'));
    check('Undo restores previous value', emailValueAfterUndo === 'test@example.com', `got=${emailValueAfterUndo}`);
    check('Undo switches to Redo mode', emailRedoMode === true, `redo-mode=${emailRedoMode}`);

    // Test 5: Redo restores value and switches back to Undo
    await emailBtnAfterUndo.click();
    await page.waitForTimeout(100);
    const emailValueAfterRedo = await page.locator('#email').inputValue();
    const emailBtnAfterRedo = page.locator('.undo-redo-btn[data-target="email"]');
    const emailUndoMode = await emailBtnAfterRedo.evaluate(b => b.classList.contains('redo-mode'));
    check('Redo restores value', emailValueAfterRedo === 'new@example.com', `got=${emailValueAfterRedo}`);
    check('Redo switches back to Undo mode', emailUndoMode === false, `redo-mode=${emailUndoMode}`);

    // Test 6: Multiple undo/redo operations
    await page.locator('#email').fill('third@example.com');
    await page.waitForTimeout(100);
    await emailBtnAfterRedo.click();
    await page.waitForTimeout(100);
    await emailBtnAfterRedo.click();
    await page.waitForTimeout(100);
    const emailValueMultiUndo = await page.locator('#email').inputValue();
    check('Multiple undo works', emailValueMultiUndo === 'test@example.com', `got=${emailValueMultiUndo}`);

    // Test 7: Editing after Undo discards redo branch
    await page.locator('#email').fill('edited@example.com');
    await page.waitForTimeout(100);
    await emailBtnAfterRedo.click();
    await page.waitForTimeout(100);
    const emailValueAfterEditUndo = await page.locator('#email').inputValue();
    check('Editing after undo discards redo branch', emailValueAfterEditUndo === 'edited@example.com', `got=${emailValueAfterEditUndo}`);

    // Test 8: Second field independence
    await page.locator('#fullName').fill('John Doe');
    await page.waitForTimeout(100);
    const fullNameBtn = page.locator('.undo-redo-btn[data-target="fullName"]');
    await fullNameBtn.click();
    await page.waitForTimeout(100);
    const fullNameValue = await page.locator('#fullName').inputValue();
    const emailValueIndependence = await page.locator('#email').inputValue();
    check('Undo on second field is independent', fullNameValue === '', `got=${fullNameValue}`);
    check('First field unaffected by second field undo', emailValueIndependence === 'edited@example.com', `got=${emailValueIndependence}`);

    // Test 9: Email single-line field has controls inside boundary
    const emailWrapper = page.locator('#email').locator('..');
    const emailUndoInside = await page.locator('.undo-redo-btn[data-target="email"]').count();
    check('Email field has undo-redo button', emailUndoInside === 1);

    // Test 10: Controls remain inside input boundaries
    const emailBtnBox = await emailBtnAfterRedo.boundingBox();
    const emailInputBox = await page.locator('#email').boundingBox();
    check('Undo button inside email input boundary',
      emailBtnBox && emailInputBox && emailBtnBox.x >= emailInputBox.x && emailBtnBox.x + emailBtnBox.width <= emailInputBox.x + emailInputBox.width,
      `btnX=${emailBtnBox?.x}, inputX=${emailInputBox?.x}, btnRight=${emailBtnBox?.x + emailBtnBox?.width}, inputRight=${emailInputBox?.x + emailInputBox?.width}`);

    // Test 11: Add Product/Service card and test its controls
    const addProductBtn = page.locator('#addProductService');
    if ((await addProductBtn.count()) > 0) {
      await addProductBtn.click();
      await page.waitForTimeout(500);
      const psNameInput = page.locator('#ps_name_0');
      const psNameUndoBtn = page.locator('.undo-redo-btn[data-target="ps_name_0"]');
      check('Dynamic Product/Service Name field has undo-redo button', (await psNameUndoBtn.count()) === 1);
      await psNameInput.fill('Test Product');
      await page.waitForTimeout(100);
      const psNameActive = await psNameUndoBtn.isDisabled();
      check('Dynamic field typing activates Undo', psNameActive === false, `disabled=${psNameActive}`);
      await psNameUndoBtn.click();
      await page.waitForTimeout(100);
      const psNameValue = await psNameInput.inputValue();
      check('Dynamic field undo restores value', psNameValue === '', `got=${psNameValue}`);
    } else {
      check('Add Product/Service button found', false, 'button not found');
    }

    // Test 12: Long text never overlaps controls
    await page.locator('#email').fill('a'.repeat(200));
    await page.waitForTimeout(100);
    const emailBtnBox2 = await page.locator('.undo-redo-btn[data-target="email"]').boundingBox();
    const emailInputBox2 = await page.locator('#email').boundingBox();
    check('Undo button still inside boundary with long text',
      emailBtnBox2 && emailInputBox2 && emailBtnBox2.x + emailBtnBox2.width <= emailInputBox2.x + emailInputBox2.width,
      `btnRight=${emailBtnBox2?.x + emailBtnBox2?.width}, inputRight=${emailInputBox2?.x + emailInputBox2?.width}`);

  } catch (e) {
    results.push(`ERROR: ${e.message}`);
    failed++;
  }

  console.log('\n=== TEST RESULTS ===');
  results.forEach(r => console.log(r));
  console.log(`\nPassed: ${passed}, Failed: ${failed}`);
  if (errors.length > 0) {
    console.log('\nJS ERRORS:');
    errors.forEach(e => console.log(' -', e));
  }

  await browser.close();
  process.exit(failed > 0 ? 1 : 0);
})();
