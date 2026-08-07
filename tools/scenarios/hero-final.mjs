/** Final hero set: default board, midgame, silhouette, capture contact. */
export default async function run({ fx, shot }) {
  await fx('await fx.stepFrames(40)');
  await shot('hero-startpos');

  await fx(
    'fx.setPosition("r1ba1a2r/4k4/2n1c1nc1/p1p1p3p/6p2/2P6/P3P1P1P/1CN3NC1/9/R1BAKAB1R w")',
  );
  await fx('await fx.stepFrames(30)');
  await shot('hero-midgame');

  await fx('fx.setSilhouette(true)');
  await fx('await fx.stepFrames(4)');
  await shot('hero-silhouette');
  await fx('fx.setSilhouette(false)');

  // capture contact: red chariot takes the black soldier, live burst around
  // the contact beat (the OTS cut + flash are live-presentation state)
  await fx('fx.setPosition("rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P3P1P/1C2R2C1/9/1NBAKABN1 w")');
  await fx('await fx.stepFrames(6)');
  await fx('fx.move(sq(4,2), sq(4,6))');
  await fx('await fx.stepFrames(52)');
  for (let i = 0; i < 14; i++) {
    await fx('await fx.stepFrames(3)');
    await shot(`contact-${String(i).padStart(2, '0')}`);
  }
}
