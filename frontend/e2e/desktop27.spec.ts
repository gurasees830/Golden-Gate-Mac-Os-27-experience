import { test, expect, type Page } from '@playwright/test';
import { bootToDesktop, dock, focused } from './helpers';

/** Average contrast between neighbouring pixels in part of the screen. Blur brings it down. */
async function sharpness(page: Page, clip: { x: number; y: number; width: number; height: number }) {
  const png = (await page.screenshot({ clip })).toString('base64');
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let sum = 0;
    for (let y = 1; y < c.height; y++) for (let x = 1; x < c.width; x++) {
      const i = (y * c.width + x) * 4;
      sum += Math.abs(d[i] - d[i - 4]) + Math.abs(d[i] - d[i - c.width * 4]);
    }
    return sum / (c.width * c.height);
  }, png);
}

test.describe('macOS 27 features', () => {
  test('an open menu blurs what is behind it', async ({ page }) => {
    await bootToDesktop(page);
    // fine stripes on the desktop: sharp when seen directly, gone when seen through glass
    await page.evaluate(() => {
      const d = document.createElement('div');
      d.style.cssText = 'position:absolute;inset:0;background:repeating-linear-gradient(90deg,#000 0 2px,#fff 2px 4px)';
      document.querySelector('.desk-layer')!.append(d);
    });
    await page.locator('[data-menu-id="system"]').click();
    const menu = page.getByRole('menu');
    await expect(menu.getByText('Restart…')).toBeVisible();
    await page.mouse.move(700, 600);
    await page.waitForTimeout(400);
    const box = (await menu.boundingBox())!;
    const clip = { x: box.x + 7, y: box.y + 12, width: 8, height: 150 }; // the empty margin left of the labels
    const blurred = await sharpness(page, clip);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const plain = await sharpness(page, clip);
    expect(blurred).toBeLessThan(plain * 0.15);
  });

  test('menus and pop-up buttons work from the keyboard', async ({ page }) => {
    await bootToDesktop(page);
    await page.locator('[data-menu-id="system"]').click();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(focused(page).locator('.sb-item', { hasText: 'Wallpaper' })).toBeVisible();
    const size = focused(page).locator('select').first();
    await size.click();
    await expect(page.getByRole('menuitem', { name: 'Large' })).toBeVisible();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(size).toHaveValue('large');
  });

  test('widgets can be added, moved and removed', async ({ page }) => {
    await bootToDesktop(page);
    await expect(page.locator('[data-widget]')).toHaveCount(3);
    await page.mouse.click(760, 500, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Edit Widgets…' }).click();
    const gallery = page.getByRole('dialog', { name: 'Widget gallery' });
    await gallery.getByLabel('Search widgets').fill('countdown');
    await gallery.getByRole('button', { name: 'Add Countdown, Small' }).click();
    await expect(page.locator('[data-widget]')).toHaveCount(4);
    const added = page.getByRole('group', { name: 'Countdown widget' });
    await gallery.getByRole('button', { name: 'Done' }).click();
    await expect(gallery).toBeHidden();
    await page.waitForTimeout(500);
    const from = (await added.boundingBox())!;
    await page.mouse.move(from.x + 60, from.y + 60);
    await page.mouse.down();
    await page.mouse.move(from.x + 400, from.y - 100, { steps: 12 });
    await page.mouse.up();
    await expect.poll(async () => (await added.boundingBox())!.x).toBeGreaterThan(from.x + 250);
    await added.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Remove Widget' }).click();
    await expect(page.locator('[data-widget]')).toHaveCount(3);
  });

  test('Visual Intelligence reads the screen and makes a calendar event', async ({ page }) => {
    await bootToDesktop(page);
    await dock(page, 'Notes').click();
    const note = focused(page).locator('[contenteditable="true"]').first();
    await note.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Dentist tomorrow at 4pm');
    await page.waitForTimeout(400);
    await page.keyboard.press('Control+Shift+6');
    const line = (await note.getByText('Dentist tomorrow').boundingBox())!;
    await page.mouse.move(line.x - 6, line.y - 6);
    await page.mouse.down();
    await page.mouse.move(line.x + line.width + 6, line.y + line.height + 6, { steps: 6 });
    await page.mouse.up();
    const panel = page.getByRole('dialog', { name: 'Visual Intelligence' });
    await expect(panel).toContainText('Dentist tomorrow at 4pm');
    await panel.getByRole('button', { name: /Add to Calendar/ }).click();
    await expect(focused(page).getByText('Dentist').first()).toBeVisible();
  });

  test('Writing Tools proofread a paragraph, and undo brings it back', async ({ page }) => {
    await bootToDesktop(page);
    await dock(page, 'Notes').click();
    const note = focused(page).locator('[contenteditable="true"]').first();
    await note.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('i dont think teh report will be ready on monday.');
    await note.getByText('teh report').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Writing Tools' }).hover();
    await page.getByRole('menuitem', { name: 'Proofread' }).click();
    const panel = page.getByRole('dialog', { name: 'Writing Tools' });
    await expect(panel).toContainText('I don’t think the report will be ready on Monday.');
    await expect(panel.getByRole('status')).toHaveText('4 changes');
    await panel.getByRole('button', { name: 'Replace' }).click();
    await expect(panel).toBeHidden();
    await expect(note).toContainText('I don’t think the report will be ready on Monday.');
    await page.keyboard.press('Control+z');
    await expect(note).toContainText('i dont think teh report');
  });

  test('icon styles, Stage Manager and full screen', async ({ page }) => {
    await bootToDesktop(page);
    await dock(page, 'Notes').click();
    await dock(page, 'System Settings').click();
    await focused(page).locator('.sb-item', { hasText: 'Appearance' }).click();
    await focused(page).getByRole('button', { name: 'tinted' }).click();
    await expect(page.locator('.dock [filter="url(#ico-tint)"]').first()).toBeAttached();
    await page.getByRole('button', { name: 'Control Center' }).click();
    await page.getByRole('button', { name: 'Stage Manager' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.stage-strip, [data-stage-strip]').first()).toBeVisible();
    await page.getByRole('button', { name: 'Control Center' }).click();
    await page.getByRole('button', { name: 'Stage Manager' }).click();
    await page.keyboard.press('Escape');
    await focused(page).getByRole('button', { name: /full screen/i }).first().click();
    await expect(page.locator('.menubar')).toHaveCSS('transform', /matrix/);
  });

  test('keys typed right after a shortcut all arrive, even on a slow computer', async ({ page, context }) => {
    await bootToDesktop(page);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    await page.keyboard.press('Control+Space');
    await page.keyboard.type('12*7'); // no pause in between
    await expect(page.getByLabel('Spotlight Search')).toHaveValue('12*7');
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    // an app opened from the keyboard can be typed in straight away
    await page.keyboard.press('Control+Space');
    await page.keyboard.type('TextEdit');
    await page.waitForTimeout(400);
    await page.keyboard.press('Enter');
    const text = focused(page).getByLabel('Document');
    await expect(text).toBeFocused();
    await page.keyboard.type('Hello');
    await expect(text).toHaveValue('Hello');
    // Launchpad: Return opens the first match
    await page.keyboard.press('F4');
    await page.keyboard.type('calc');
    await page.waitForTimeout(400);
    await page.keyboard.press('Enter');
    await expect(focused(page).getByRole('button', { name: /^(AC|C)$/ }).first()).toBeVisible();
  });

  test('locking keeps apps running', async ({ page }) => {
    await bootToDesktop(page);
    await dock(page, 'Terminal').click();
    await focused(page).locator('.xterm').click();
    await page.keyboard.type('echo still running');
    await page.keyboard.press('Enter');
    await page.locator('[data-menu-id="system"]').click();
    await page.getByRole('menuitem', { name: 'Lock Screen' }).click();
    await expect(page.getByRole('button', { name: /^Log in as/ })).toBeVisible();
    await page.mouse.click(700, 420);
    await page.waitForTimeout(300);
    await page.keyboard.press('Enter');
    await expect(focused(page).locator('.xterm-rows')).toContainText('still running');
  });

  test('the fog in the wallpaper drifts, and rests while a window is open', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('gg.fog', 'always')); // test computers have no graphics card
    await bootToDesktop(page);
    test.skip(!(await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))), 'needs WebGL 2');
    await expect(page.locator('.desk-layer canvas[data-live-fog="on"]')).toBeAttached({ timeout: 20_000 });
    await page.waitForTimeout(2500);
    const clip = { x: 1250, y: 590, width: 180, height: 150 }; // fog on the right, clear of windows
    const shot = async () => (await page.screenshot({ clip })).toString('base64');
    const first = await shot();
    await page.waitForTimeout(2500);
    expect(await shot()).not.toBe(first);
    await dock(page, 'Notes').click();
    await page.waitForTimeout(9000); // the wind takes a few seconds to die down
    const still = await shot();
    await page.waitForTimeout(2500);
    expect(await shot()).toBe(still);
  });

  test('everything fits on a small laptop screen', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 633 });
    await bootToDesktop(page);
    const dockTop = (await page.locator('.dock-glass').boundingBox())!.y;
    await page.getByRole('button', { name: 'Control Center' }).click();
    await page.waitForTimeout(600);
    const edit = (await page.getByRole('button', { name: 'Edit Controls' }).boundingBox())!;
    expect(edit.y + edit.height).toBeLessThan(dockTop);
    await page.keyboard.press('Escape');
    await page.keyboard.press('F4');
    await page.waitForTimeout(900);
    const dots = (await page.locator('.lp-dots').boundingBox())!;
    const icons = await page.locator('.lp-app').evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).filter((r) => r.left < innerWidth).map((r) => r.bottom));
    expect(icons.length).toBeGreaterThan(10);
    expect(Math.max(...icons)).toBeLessThanOrEqual(dots.y + 4);
    expect(dots.y + dots.height).toBeLessThan(633);
  });
});
