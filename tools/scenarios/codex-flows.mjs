// Entry/exit flows through the REAL pointer path (page.mouse on live
// button rects): menu → codex → menu, menu → rules → menu, then a started
// game → codex from the play rail → back to play.
// Run: node tools/capture.mjs run --script tools/scenarios/codex-flows.mjs --out shots/codex/flows
export default async ({ page, fx, shot }) => {
  const find = async (id) => {
    const btns = await fx('return fx.debug.hud.buttons()');
    const b = btns.find((x) => x.id === id);
    if (!b) throw new Error(`button not on screen: ${id}`);
    return { x: b.r.x + b.r.w / 2, y: b.r.y + b.r.h / 2 };
  };
  const screen = async () => (await fx('return fx.debug.hud.state()')).screen;
  const expectScreen = async (want, when) => {
    const s = await screen();
    if (s !== want) throw new Error(`${when}: expected ${want}, got ${s}`);
  };

  // menu with the two new seals
  await fx('fx.debug.hud.menu(); await fx.stepFrames(8)');
  await shot('menu-with-seals');

  // menu → codex → menu (pixel path)
  let p = await find('codex-open');
  await page.mouse.click(p.x, p.y);
  await fx('await fx.stepFrames(55)');
  await expectScreen('codex', 'after clicking 图鉴');
  await shot('codex-from-menu');
  p = await find('codex-tab-3');
  await page.mouse.click(p.x, p.y);
  await fx('await fx.stepFrames(50)');
  await shot('codex-horse-via-click');
  p = await find('codex-exit');
  await page.mouse.click(p.x, p.y);
  await fx('await fx.stepFrames(12)');
  await expectScreen('menu', 'after codex exit');
  await shot('back-to-menu');

  // menu → rules → menu
  p = await find('rules-open');
  await page.mouse.click(p.x, p.y);
  await fx('await fx.stepFrames(8)');
  await expectScreen('rules', 'after clicking 棋规');
  await shot('rules-from-menu');
  p = await find('rules-next');
  await page.mouse.click(p.x, p.y);
  await fx('await fx.stepFrames(6)');
  await shot('rules-page2-via-click');
  p = await find('rules-exit');
  await page.mouse.click(p.x, p.y);
  await fx('await fx.stepFrames(6)');
  await expectScreen('menu', 'after rules exit');

  // start a game, then codex from the play rail
  p = await find('menu-medium');
  await page.mouse.click(p.x, p.y);
  await fx('await fx.stepFrames(20)');
  await expectScreen('play', 'after picking 中');
  p = await find('codex-open-play');
  await page.mouse.click(p.x, p.y);
  await fx('await fx.stepFrames(55)');
  await expectScreen('codex', 'after play-rail 图鉴');
  await shot('codex-from-play');
  // board input must be paused: clicking a board square selects nothing
  await page.mouse.click(750, 700);
  await fx('await fx.stepFrames(6)');
  await expectScreen('codex', 'board click while codex open');
  p = await find('codex-exit');
  await page.mouse.click(p.x, p.y);
  await fx('await fx.stepFrames(12)');
  await expectScreen('play', 'after codex exit from play');
  await shot('back-to-play');

  // board input must be LIVE again: clicking the central soldier selects it
  // and lights its forward square (real pointer path, not a debug call)
  const sqPt = await fx('return fx.debug.camera.screenOf(4, 3)');
  await page.mouse.click(sqPt.x, sqPt.y);
  await fx('await fx.stepFrames(8)');
  await shot('board-select-after-exit');
};
