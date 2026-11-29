// Decodifica un archivo de audio (MP3) y lo deja mono a la frecuencia de muestreo pedida.

export async function decodeAudioFile(file, targetSampleRate) {
  const arrayBuffer = await file.arrayBuffer();

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const ctx = new AudioCtx();
  let decoded;
  try {
    decoded = await ctx.decodeAudioData(arrayBuffer);
  } finally {
    ctx.close();
  }

  const duration = decoded.duration;
  const length = Math.max(1, Math.ceil(duration * targetSampleRate));

  // OfflineAudioContext con 1 canal: mezcla a mono y remuestrea en un solo paso.
  const offline = new OfflineAudioContext(1, length, targetSampleRate);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  const rendered = await offline.startRendering();

  return {
    samples: rendered.getChannelData(0),
    sampleRate: targetSampleRate,
    duration,
  };
}
