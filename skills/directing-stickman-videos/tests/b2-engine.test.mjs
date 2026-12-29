// B2 Colorful Hand-Drawn engine tests: the authored drawing kit must produce
// real frame-to-frame motion, not a still plate, and must encode a playable MP4
// with its narration track. B1/B3 checks live in b-style-portrait.test.mjs and
// b-style-check.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createCanvas, GlobalFonts} from '@napi-rs/canvas';
import {FFMPEG, ROOT, probe, run} from '../scripts/autopilot-core.mjs';
import {
  drawB2CaptionPill, drawB2Heading, drawB2Plate, drawB2Stickman, drawCheckmark,
  registerBundledFonts, renderCodeAnimation, withB2Action,
} from '../scripts/b-code-motion-kit.mjs';
import {bStyleCaptionLayout} from '../scripts/b-style-portrait.mjs';

registerBundledFonts(ROOT);

const PAPER = '#f4f0e5';
const B2_INK = '#2B2622';

function sceneCanvas(width = 320, height = 180) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = PAPER; ctx.fillRect(0, 0, width, height);
  return {canvas, ctx};
}

// A deterministic stand-in for a generated warm room plate. The real engine
// accepts any person-free plate image; this keeps the test offline and stable.
function plate(width, height) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#EFE6D6'; ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#D9C6AC'; ctx.fillRect(0, height * 0.62, width, height * 0.38);
  ctx.strokeStyle = 'rgba(43,38,34,.35)'; ctx.lineWidth = 1;
  for (let x = 0; x < width; x += 26) { ctx.beginPath(); ctx.moveTo(x, height * 0.62); ctx.lineTo(x - 14, height); ctx.stroke(); }
  return canvas;
}

function pixels(ctx) {
  const {width, height} = ctx.canvas;
  return ctx.getImageData(0, 0, width, height).data;
}

function changed(a, b) {
  let count = 0, left = Infinity, top = Infinity, right = -1, bottom = -1;
  const width = Math.sqrt(a.length / 4);
  for (let i = 0; i < a.length; i += 4) {
    if (Math.abs(a[i] - b[i]) <= 3 && Math.abs(a[i + 1] - b[i + 1]) <= 3 && Math.abs(a[i + 2] - b[i + 2]) <= 3) continue;
    count++;
    const p = i / 4, x = p % width, y = (p / width) | 0;
    left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
  }
  return {count, bounds: count ? {left, top, right, bottom} : null};
}

function stickmanFrame(options) {
  const {ctx} = sceneCanvas();
  drawB2Stickman(ctx, {x: 160, footY: 165, scale: .55, ...options});
  return pixels(ctx);
}

test('the B2 stickman actually moves its legs, arms and head between frames', () => {
  const rest = stickmanFrame({walkPhase: 0, walkAmp: 0});
  const stride = stickmanFrame({walkPhase: Math.PI / 2, walkAmp: 1});
  const legs = changed(rest, stride);
  assert.ok(legs.count > 40, 'leg swings must repaint a real number of pixels');
  assert.ok(legs.bounds.bottom > 140, 'the motion must reach the feet');

  const pointing = stickmanFrame({rightElbow: [40, -140], rightHand: [70, -150]});
  const arms = changed(stickmanFrame({}), pointing);
  assert.ok(arms.count > 20, 'an arm gesture must repaint the arm area');

  const tilt = changed(stickmanFrame({tiltHead: .25, gaze: 1}), stickmanFrame({tiltHead: -.25, gaze: -1}));
  assert.ok(tilt.count > 20 && tilt.bounds.top < 90, 'head tilt and gaze must change the head');

  const smiling = stickmanFrame({smile: true});
  assert.ok(changed(stickmanFrame({frown: true}), smiling).count > 5, 'the mouth must change with the expression');
});

test('B2 drawings keep the approved paper, ink and round-white-head treatment', () => {
  const {canvas, ctx} = sceneCanvas();
  ctx.drawImage(plate(320, 180), 0, 0);
  drawB2Plate(ctx, plate(320, 180), 1, 0, 0, 320, 180);
  const px = pixels(ctx);
  assert.deepEqual([...px.subarray(0, 4)], [0xEF, 0xE6, 0xD6, 255], 'the authored plate keeps its warm paper matte');

  const {ctx: man} = sceneCanvas();
  drawB2Stickman(man, {x: 160, footY: 165, scale: .55});
  const head = man.getImageData(160, 56, 1, 1).data;
  assert.ok(head[0] > 235 && head[1] > 235, 'the head stays round and white');
  let inkPixels = 0;
  for (const value of [...pixels(man)]) inkPixels += value < 80 ? 1 : 0;
  assert.ok(inkPixels > 100, 'the single-line ink contour must be drawn');

  const withHeading = sceneCanvas();
  drawB2Heading(withHeading.ctx, 'Paulo Freire', 20, 16, {size: 22});
  assert.ok(changed(pixels(withHeading.ctx), pixels(sceneCanvas().ctx)).count > 50, 'headings paint real lettering');
});

test('B2 camera push and word-synced reveals progress instead of holding one still', () => {
  const p = plate(320, 180);
  const renders = [0, .5, 1].map(t => {
    const {ctx} = sceneCanvas();
    withB2Action(ctx, p, t, {duration: 1, zoom: 1.06, width: 320, height: 180}, () => {
      drawCheckmark(ctx, 220, 90, 30, t);
    });
    return pixels(ctx);
  });
  assert.ok(changed(renders[0], renders[1]).count > 100, 'the plate camera moves between frames');
  assert.ok(changed(renders[1], renders[2]).count > 100, 'the action keeps progressing');
  const {ctx} = sceneCanvas();
  assert.throws(() => withB2Action(ctx, p, .5, {duration: 1, zoom: 1, panX: 40, width: 320, height: 180}, () => {}),
    /edge/, 'the camera must refuse to expose the plate edge');
});

test('B2 captions use the compact ivory Poppins pill at the approved sizes', () => {
  assert.equal(bStyleCaptionLayout({style: 'B2', width: 1280, height: 720}).font_size, 27);
  assert.equal(bStyleCaptionLayout({style: 'B2', width: 360, height: 640}).font_size, 72);
  const {ctx} = sceneCanvas(320, 180);
  drawB2CaptionPill(ctx, 'Pendidikan adalah pembebasan.', {cx: 160, cy: 160, fontSize: 9});
  const px = pixels(ctx);
  let ivory = 0, dark = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i] > 235 && px[i + 1] > 232 && px[i + 2] > 220 && px[i + 3] > 200) ivory++;
    if (px[i] < 90 && px[i + 1] < 90 && px[i + 2] < 90) dark++;
  }
  assert.ok(ivory > 400, 'the caption needs its ivory paper label');
  assert.ok(dark > 30, 'the caption needs readable dark lettering');
  assert.equal(GlobalFonts.has('B2Pill'), true, 'the bundled Poppins Bold face must be registered');
});

test('the B2 code renderer exports a playable MP4 with picture and narration audio', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b2-engine-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const voice = path.join(dir, 'voice.wav'), movie = path.join(dir, 'b2.mp4');
  run(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=48000:duration=1', voice]);
  const plates = [plate(320, 180), plate(320, 180)];
  await renderCodeAnimation({
    width: 320, height: 180, fps: 12, duration: 1,
    audioSpec: {voicePath: voice, duration: 1},
    outputMp4Path: movie,
    drawFrame: (ctx, time) => {
      ctx.fillStyle = PAPER; ctx.fillRect(0, 0, 320, 180);
      const scene = time < .5 ? 0 : 1;
      withB2Action(ctx, plates[scene], time, {duration: 1, zoom: 1.05, width: 320, height: 180}, () => {
        drawB2Stickman(ctx, {x: scene ? 200 : 120, footY: 168, scale: .5, walkPhase: time * 12, walkAmp: 1,
          smile: scene === 1, gaze: scene ? -1 : 1});
        drawB2CaptionPill(ctx, scene ? 'Buku dan pembebasan.' : 'Paulo Freire di Recife.', {cx: 160, cy: 158, fontSize: 9});
      });
    },
  });
  assert.ok(fs.existsSync(movie) && fs.statSync(movie).size > 2000, 'the renderer must write a real MP4');
  const info = probe(movie), video = info.streams.find(s => s.codec_type === 'video'), audio = info.streams.find(s => s.codec_type === 'audio');
  assert.equal(video.codec_name, 'h264');
  assert.equal(video.width, 320); assert.equal(video.height, 180);
  assert.ok(Math.abs(Number(video.duration ?? info.format.duration) - 1) < .2, 'video duration follows the narration');
  assert.equal(audio.codec_name, 'aac');
  assert.ok(Number(audio.duration) > .8, 'the narration track must be audible, not silently truncated');

  // Two different decoded frames prove the export carries motion, not one still.
  const frames = path.join(dir, 'f%02d.png');
  run(FFMPEG, ['-v', 'error', '-i', movie, frames]);
  const names = fs.readdirSync(dir).filter(f => /^f\d+\.png$/.test(f)).sort();
  assert.ok(names.length >= 10, 'the whole one-second film must decode');
  const picked = [names[1], names[8]];
  const {loadImage} = await import('@napi-rs/canvas');
  const canvases = await Promise.all(picked.map(async name => {
    const canvas = createCanvas(320, 180); const ctx = canvas.getContext('2d');
    ctx.drawImage(await loadImage(path.join(dir, name)), 0, 0);
    return ctx.getImageData(0, 0, 320, 180).data;
  }));
  assert.ok(changed(canvases[0], canvases[1]).count > 300, 'the encoded film must show different frames');
});
