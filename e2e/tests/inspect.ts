import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { desktop, phone } from './people';

/** A small phone, a phone, a tablet and a laptop. */
const widths = [320, 390, 768, 1280];

/** Everything that is wrong with the page that is open now. */
export async function inspect(page: Page, address: string): Promise<string[]> {
  const problems: string[] = [];
  const before = page.viewportSize()!;
  const note = (text: string) => problems.push(`${address} at ${page.viewportSize()!.width}px: ${text}`);
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });
    const wide = await page.evaluate(() => {
      // Tables may scroll inside their own box, but the page itself may not move sideways.
      if (document.documentElement.scrollWidth <= window.innerWidth) return '';
      const outside = [...document.querySelectorAll('body *')].filter((each) => each.getBoundingClientRect().right > window.innerWidth + 1);
      return outside.slice(0, 3).map((each) => `<${each.tagName.toLowerCase()}> ${each.textContent.slice(0, 40)}`).join(' | ');
    });
    if (wide) note(`too wide: ${wide}`);
    if (width !== phone.width && width !== desktop.width) continue; // the layouts for phones and computers
    // High enough to show everything at once, because the menu at the bottom covers parts of a page that scrolls.
    await page.setViewportSize({ width, height: await page.evaluate(() => document.documentElement.scrollHeight + 100) });
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
    for (const { id, help, nodes } of violations) note(`${id} (${help}): ${nodes.slice(0, 3).map(({ html, failureSummary }) => `${html.slice(0, 120)} ${failureSummary?.replace(/\s+/g, ' ')}`).join(' | ')}`);
  }
  await page.setViewportSize(before);
  return problems;
}
