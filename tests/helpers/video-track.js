'use strict';

/**
 * The picture track of an MP4 or an animated AVIF, which are built from the same boxes: its size, how long each frame
 * stays, in seconds, and the longest run from one key frame to the next. A file without a track has no frames.
 */
function videoTrack(bytes) {
  const boxes = (from, to) => {
    const found = [];
    for (let at = from; at + 8 <= to;) {
      const size = bytes.readUInt32BE(at);
      if (size < 8) break;
      found.push({ type: bytes.toString('latin1', at + 4, at + 8), from: at + 8, to: at + size });
      at += size;
    }
    return found;
  };
  const inside = (box, ...path) => path.reduce((held, type) => held && boxes(held.from, held.to).find(child => child.type === type), box);
  const track = inside({ from: 0, to: bytes.length }, 'moov', 'trak');
  const [head, clock, table] = [inside(track, 'tkhd'), inside(track, 'mdia', 'mdhd'), inside(track, 'mdia', 'minf', 'stbl')];
  if (!head || !clock || !table) return { width: 0, height: 0, times: [], longestRun: Infinity };
  // The size closes its box, as two numbers with 16 bits behind the point.
  const [width, height] = [8, 4].map(back => bytes.readUInt32BE(head.to - back) / 65536);
  const timescale = bytes.readUInt32BE(clock.from + (bytes[clock.from] === 1 ? 20 : 12));
  const [durations, keys] = [inside(table, 'stts'), inside(table, 'stss')];
  const times = [];
  for (let i = 0; i < bytes.readUInt32BE(durations.from + 4); i++) {
    const entry = durations.from + 8 + i * 8;
    times.push(...Array(bytes.readUInt32BE(entry)).fill(bytes.readUInt32BE(entry + 4) / timescale));
  }
  // Without a list of key frames, every frame is one.
  if (!keys) return { width, height, times, longestRun: 1 };
  const starts = Array.from({ length: bytes.readUInt32BE(keys.from + 4) }, (_, i) => bytes.readUInt32BE(keys.from + 8 + i * 4));
  return { width, height, times, longestRun: Math.max(...starts.map((start, i) => (starts[i + 1] ?? times.length + 1) - start)) };
}

module.exports = { videoTrack };
