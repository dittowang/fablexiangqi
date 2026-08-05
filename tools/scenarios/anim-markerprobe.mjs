/** anim-markerprobe — verify attack marker events fire at authored times. */
export default async ({ fx }) => {
  await fx(`window.__fx.debug.anim.set('humanoid', 'attack')`);
  await fx('await fx.stepFrames(40, 33.33)'); // 1.33 s > clip duration
  const markers = await fx(`return window.__fx.debug['anim:marker'] ?? []`);
  console.log('MARKERS ' + JSON.stringify(markers));
};
