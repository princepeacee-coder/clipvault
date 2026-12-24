// Offline tests: run with `npm test`. Needs ffmpeg and ffprobe.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const dir = mkdtempSync(join(tmpdir(), 'clipvault-test-'));
process.env.CLIPVAULT_DATA_DIR = join(dir, 'data');
const { createApp } = await import('../server/app.js');
const { buildQualities, probe, render, run, tierOf } = await import('../server/media.js');
const { isMediaUrl, parseVideoUrl, resolveShortLink } = await import('../server/url.js');

const file = (name) => join(dir, name);
const ffmpeg = (...args) => run('ffmpeg', ['-loglevel', 'error', '-y', ...args]);
let server, base;

before(async () => {
  await ffmpeg('-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file('video.mp4'));
  await ffmpeg('-f', 'lavfi', '-i', 'sine=duration=2', '-c:a', 'libopus', file('audio.webm'));
  await ffmpeg('-i', file('video.mp4'), '-i', file('audio.webm'), '-c:v', 'mpeg4', '-c:a', 'aac', file('phone.3gp'));
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });

test('accepts only Facebook and X video links', () => {
  assert.equal(parseVideoUrl('twitter.com/a/status/1').url, 'https://x.com/a/status/1');
  assert.equal(parseVideoUrl('https://fb.watch/abc/').platform, 'facebook');
  for (const bad of ['', 'file:///etc/passwd', 'http://127.0.0.1/', 'http://169.254.169.254/latest', 'https://x.com.evil.test/a/status/1',
    'https://user@x.com/a/status/1', 'https://x.com:8443/a/status/1', 'https://x.com/home', 'https://youtube.com/watch?v=1']) {
    assert.throws(() => parseVideoUrl(bad), bad);
  }
  assert.ok(isMediaUrl('https://video.twimg.com/a.mp4'));
  assert.ok(!isMediaUrl('https://twimg.com.evil.test/a'));
  assert.ok(!isMediaUrl('http://video.twimg.com/a'));
});

test('a share link cannot redirect off Facebook', async () => {
  const redirect = (to) => async () => ({ headers: new Headers({ location: to }) });
  const share = parseVideoUrl('https://www.facebook.com/share/v/abc/');
  assert.equal((await resolveShortLink(share, redirect('/reel/1'))).url, 'https://www.facebook.com/reel/1');
  await assert.rejects(resolveShortLink(share, redirect('http://169.254.169.254/')));
});

test('each quality gets sound, merging when the video stream has none', () => {
  const { qualities } = buildQualities([
    { id: 'aud', audio: true, video: false },
    { id: 'v1080', video: true, audio: false, tier: 1080, h264: true },
    { id: 'p360', video: true, audio: true, tier: 360, h264: true, progressive: true },
  ]);
  assert.deepEqual(qualities.map((q) => [q.id, q.videoId, q.audioId]), [['1080', 'v1080', 'aud'], ['360', 'p360', null]]);
  assert.equal(tierOf(848, 480), 480);
  assert.equal(tierOf(480, 848), 480);
});

test('merges separate video and audio into an H.264/AAC MP4', async () => {
  const out = await render({ videoPath: file('video.mp4'), audioPath: file('audio.webm'), dir, format: 'mp4', onPercent() {} });
  const result = await probe(out.path);
  assert.deepEqual([result.video.codec_name, result.audio.codec_name, out.height], ['h264', 'aac', 360]);
});

async function upload(path, format, type = 'application/octet-stream') {
  const res = await fetch(`${base}/api/uploads?format=${format}&name=VID-WA0001.3gp`, {
    method: 'POST', headers: { 'Content-Type': type }, body: readFileSync(path),
  });
  let job = await res.json();
  while (res.ok && !['done', 'error'].includes(job.status)) {
    await new Promise((r) => setTimeout(r, 100));
    job = await (await fetch(`${base}/api/jobs/${job.id}`)).json();
  }
  return { status: res.status, job };
}

for (const [format, codec] of [['mp4', 'h264'], ['mp3', 'mp3']]) {
  test(`saves a WhatsApp upload as ${format} with sound`, async () => {
    const { job } = await upload(file('phone.3gp'), format);
    assert.equal(job.status, 'done', job.error);
    const res = await fetch(`${base}/api/jobs/${job.id}/file`);
    assert.match(res.headers.get('content-disposition'), new RegExp(`VID-WA0001\\.${format}`));
    writeFileSync(file(`got.${format}`), Buffer.from(await res.arrayBuffer()));
    const got = await probe(file(`got.${format}`));
    assert.ok(got.audio);
    assert.equal((got.video || got.audio).codec_name, codec);
    assert.equal((await fetch(`${base}/api/jobs/${job.id}`, { method: 'DELETE' })).status, 200);
    assert.equal((await fetch(`${base}/api/jobs/${job.id}/file`)).status, 404);
  });
}

test('rejects uploads that are not videos, including playlists that point at other files', async () => {
  writeFileSync(file('evil.m3u8'), '#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXTINF:2,\nfile:///etc/passwd\n#EXT-X-ENDLIST\n');
  writeFileSync(file('junk.mp4'), 'not a video');
  for (const name of ['evil.m3u8', 'junk.mp4']) {
    const { job } = await upload(file(name), 'mp4');
    assert.equal(job.status, 'error');
    assert.match(job.error, /not a readable video/);
  }
  assert.equal((await upload(file('junk.mp4'), 'mp4', 'text/plain')).status, 415);
});

test('API errors are clear', async () => {
  const res = await fetch(`${base}/api/inspect`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: 'http://localhost/x' }) });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /Only Facebook and X/);
});
