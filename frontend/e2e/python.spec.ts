import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { test, expect } from '@playwright/test';
import { bootToDesktop, dock, focused } from './helpers';

const LOCAL = join(process.cwd(), 'node_modules/pyodide');
const TYPES: Record<string, string> = { '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.zip': 'application/zip' };

test.describe('Python', () => {
  test.beforeEach(async ({ context }) => {
    // Python's own files come from the npm package, so this test doesn't depend on the network
    await context.route('https://cdn.jsdelivr.net/pyodide/**', (route) => {
      const file = join(LOCAL, decodeURIComponent(route.request().url().split('/full/')[1] ?? '').split('?')[0]);
      if (!existsSync(file)) return route.continue();
      return route.fulfill({ body: readFileSync(file), headers: { 'access-control-allow-origin': '*', 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' } });
    });
  });

  test('runs a script from Terminal, asks for input and writes a file', async ({ page }) => {
    test.setTimeout(120_000);
    await bootToDesktop(page);
    await dock(page, 'Terminal').click();
    const rows = focused(page).locator('.xterm-rows');
    await focused(page).locator('.xterm').click();
    const line = async (t: string) => {
      await page.keyboard.type(t);
      await page.keyboard.press('Enter');
    };
    await line(`echo "n = int(input('How many? '))" > sum.py`);
    await line(`echo "open('total.txt', 'w').write(str(sum(range(n + 1))))" >> sum.py`);
    await line('clear');
    await line('python sum.py');
    await expect(rows).toContainText('How many? ', { timeout: 90_000 });
    await line('100');
    await expect(rows).toContainText('% ', { timeout: 20_000 });
    await page.waitForTimeout(600);
    await line('cat total.txt');
    await expect(rows).toContainText('5050');
  });

  test('Ctrl+C stops a program that never ends', async ({ page }) => {
    test.setTimeout(120_000);
    await bootToDesktop(page);
    await dock(page, 'Terminal').click();
    const rows = focused(page).locator('.xterm-rows');
    await focused(page).locator('.xterm').click();
    await page.keyboard.type('python -c "print(6*7, flush=True)');
    await page.keyboard.type(' or [0 for _ in iter(int, 1)]"');
    await page.keyboard.press('Enter');
    await expect(rows).toContainText('42', { timeout: 90_000 });
    await page.keyboard.press('Control+c');
    await expect(rows).toContainText('KeyboardInterrupt');
  });
});
