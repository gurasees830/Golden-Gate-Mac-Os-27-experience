import { test, expect } from '@playwright/test';
import { bootToDesktop, dock, focused } from './helpers';

/**
 * What must be true of the published site. These run against the live address after every
 * deployment, and against the local build before it.
 */
test.describe('Published desktop', () => {
  test('glass surfaces really blur what is behind them', async ({ page }) => {
    await bootToDesktop(page);
    const blur = (sel: string) => page.locator(sel).first().evaluate((el) => getComputedStyle(el).backdropFilter);
    expect(await blur('.dock-glass')).toContain('blur(');
    await page.keyboard.press('Control+k');
    await expect(page.locator('.spot-panel')).toBeVisible();
    expect(await blur('.spot-panel')).toContain('blur(');
  });

  test('Mission Control shows windows and adds a desktop you can switch to', async ({ page }) => {
    await bootToDesktop(page);
    await dock(page, 'Notes').click();
    await expect(focused(page)).toBeVisible();
    await dock(page, 'System Settings').click();
    await expect(focused(page).getByText('Appearance').first()).toBeVisible();
    await page.keyboard.press('F3');
    const mission = page.getByRole('dialog', { name: 'Mission Control' });
    await expect(mission).toBeVisible();
    await expect(mission.locator('.mission-slot')).toHaveCount(2);
    await page.getByRole('button', { name: 'Add a desktop' }).click();
    await expect(page.getByText('Desktop 2')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(mission).toBeHidden();
    await page.mouse.click(8, 300); // leave the text field
    await page.keyboard.press('Control+ArrowRight');
    await expect(page.locator('.window:not([data-off])')).toHaveCount(0);
    await page.keyboard.press('Control+ArrowLeft');
    await expect(page.locator('.window:not([data-off])')).toHaveCount(2);
  });

  test('a window minimises into the Dock and comes back', async ({ page }) => {
    await bootToDesktop(page);
    await dock(page, 'Notes').click();
    await expect(focused(page)).toBeVisible();
    await page.waitForTimeout(500);
    await focused(page).getByRole('button', { name: 'Minimize' }).click();
    const tile = page.locator('.dock .dock-min');
    await expect(tile).toHaveCSS('opacity', '1', { timeout: 5000 });
    await expect(page.locator('.window')).toBeHidden();
    await tile.click();
    await expect(page.locator('.window')).toBeVisible({ timeout: 5000 });
  });

  test('Siri sets a timer that runs in the menu bar', async ({ page }) => {
    await bootToDesktop(page);
    await page.keyboard.press('Control+k');
    await page.getByLabel('Spotlight Search').fill('set a timer for 5 minutes called tea');
    await page.keyboard.press('Enter');
    await expect(page.getByText('5 minutes, counting down for tea.')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Timer, 4:5\d left$/ })).toBeVisible();
  });

  test('it can be installed and keeps working offline', async ({ page, context }) => {
    await bootToDesktop(page);
    const manifest = await page.evaluate(async () => (await fetch('./manifest.webmanifest')).json());
    expect(manifest.name).toBe('Golden Gate');
    await page.evaluate(async () => void (await navigator.serviceWorker.ready));
    await context.setOffline(true);
    await page.reload();
    await bootToDesktop(page);
    await context.setOffline(false);
  });
});
