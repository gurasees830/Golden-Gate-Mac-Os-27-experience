import { expect, type Page } from '@playwright/test';

/** Boot to the desktop as the guest account (first run shows onboarding). */
export async function bootToDesktop(page: Page) {
  await page.goto('/');
  const skip = page.getByText('Skip — continue as Guest');
  const login = page.getByRole('button', { name: /^Log in as/ });
  await expect(skip.or(login)).toBeVisible({ timeout: 30_000 });
  if (await skip.isVisible()) await skip.click();
  else await login.click();
  await expect(dock(page, 'Finder')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(800);
}

export const dock = (page: Page, name: string) => page.locator(`.dock [aria-label="${name}"][role="button"]`);
export const focused = (page: Page) => page.locator('.window.focused:not([data-off])').last();
