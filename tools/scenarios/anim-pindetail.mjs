/** anim-pindetail — per-frame pin error trace for one foot (diagnosis aid). */
export default async ({ fx }) => {
  await fx(`window.__fx.debug.anim.set('humanoid', 'walk')`);
  await fx('await fx.stepFrames(2, 33.33)');
  for (let i = 0; i < 45; i++) {
    await fx('await fx.stepFrames(1, 33.33)');
    const s = await fx(`
      const a = window.__fx.debug.anim;
      const pins = a.probePin();
      const l = pins.find(p => p.foot === 'footL');
      return { i: ${i}, w: +l.weight.toFixed(2), err: +l.errMm.toFixed(1), planted: l.planted,
               foot: a.probe('footL').map(v=>+v.toFixed(3)), x: +a.state().x.toFixed(3) };
    `);
    console.log('D ' + JSON.stringify(s));
  }
};
