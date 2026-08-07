/** probe: HUD s.moves vs controller records around a capture move */
const CAP_FEN = '4k4/9/9/4p4/4P4/9/9/9/9/4K4 w';

export default async function run({ fx }) {
  await fx(`fx.setPosition(${JSON.stringify(CAP_FEN)})`);
  await fx('await fx.stepFrames(3)');
  await fx('fx.move(49, 58)');
  for (const frames of [2, 20, 20, 20, 20, 20, 20, 20]) {
    await fx(`await fx.stepFrames(${frames}, 33.33)`);
    const hud = await fx('return window.__fx.debug.hud.state()');
    const recs = await fx('return window.__fx.debug.game.records().map(r=>r.label)');
    const busy = await fx('return window.__fx.debug.game.busy()');
    console.log(JSON.stringify({ hud, recs, busy }));
  }
}
