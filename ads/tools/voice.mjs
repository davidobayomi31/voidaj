// Makes the voice-over and sound effects for the ads with ElevenLabs.
//
//   ELEVENLABS_API_KEY in ../../.env (or the environment), then:
//   node voice.mjs                     # every ad that has a voice script
//   node voice.mjs tm-1-voice-notes    # just one
//   node voice.mjs --list              # the voices in your ElevenLabs account
//
// Each ad page carries its script in <script type="application/json" id="voice">:
//   { "music": { "style": "tomorrow", "vol": 0.3 }, "lines": [{ "t": 0.4, "who": "narrator", "text": "[excited] …" }],
//     "sfx": [{ "t": 3.7, "name": "ping", "vol": 0.6 }] }
// Lines can carry Eleven v3/v4 audio tags like [sighs] or [laughs]; keep them sparing.
// Clips are cached by voice + text, so editing one line only re-makes that line.
// It writes ../voice/<ad>/manifest.json, which export.mjs mixes into the MP4
// and ad.js plays while you preview.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import ffmpegPath from 'ffmpeg-static'

const here = path.dirname(fileURLToPath(import.meta.url))
const adsDir = path.resolve(here, '..')
const voiceDir = path.join(adsDir, 'voice')
const cfg = JSON.parse(fs.readFileSync(path.join(voiceDir, 'voices.json'), 'utf8'))

function keyFromEnv() {
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY.trim()
  for (const f of ['.env', '.env.local']) {
    const p = path.resolve(adsDir, '..', f)
    if (!fs.existsSync(p)) continue
    const m = fs.readFileSync(p, 'utf8').match(/^ELEVENLABS_API_KEY\s*=\s*["']?([^"'\r\n]+)/m)
    if (m) return m[1].trim()
  }
  return ''
}
const KEY = keyFromEnv()
if (!KEY) { console.error('No ELEVENLABS_API_KEY. Add ELEVENLABS_API_KEY=... to the project .env and run again.'); process.exit(1) }
const api = (p, init = {}) => fetch('https://api.elevenlabs.io' + p, { ...init, headers: { 'xi-api-key': KEY, ...(init.headers || {}) } })

if (process.argv.includes('--list')) {
  const r = await api('/v1/voices')
  if (!r.ok) { console.error(r.status, await r.text()); process.exit(1) }
  for (const v of (await r.json()).voices) console.log(`${v.voice_id}  ${v.name}  ${Object.values(v.labels || {}).join(', ')}`)
  process.exit(0)
}

// Length of an audio file in seconds (ffmpeg prints it while reading).
function seconds(file) {
  const r = spawnSync(ffmpegPath, ['-i', file, '-f', 'null', '-'], { encoding: 'utf8' })
  const all = [...(r.stderr || '').matchAll(/time=(\d+):(\d+):([\d.]+)/g)].pop()
  return all ? (+all[1]) * 3600 + (+all[2]) * 60 + (+all[3]) : 0
}

const hash = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12)
const cacheDir = path.join(voiceDir, '_cache')
fs.mkdirSync(cacheDir, { recursive: true })

// Put a Voice Library voice in your account (needs the key's Voices: write).
const added = new Set()
async function ensureVoice(v) {
  if (!v.owner || added.has(v.id)) return
  const mine = await api(`/v1/voices/${v.id}`)
  if (!mine.ok) {
    const r = await api(`/v1/voices/add/${v.owner}/${v.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ new_name: v.note.split(':')[0] + ' (VOIDAJ ads)' }) })
    // Paid plans can speak with a library voice without adding it, so this is a nicety.
    if (r.ok) console.log(`  added  ${v.note.split(':')[0]} to your voices`)
    else console.log(`  (couldn't add ${v.note.split(':')[0]} to your voices, using it from the library: ${r.status})`)
  }
  added.add(v.id)
}

async function speak(who, text) {
  const v = cfg.voices[who]
  if (!v) throw new Error(`No voice called "${who}" in voices.json`)
  await ensureVoice(v)
  const file = path.join(cacheDir, `${who}-${hash(v.id + JSON.stringify(v.settings) + cfg.model + text)}.mp3`)
  if (!fs.existsSync(file)) {
    const r = await api(`/v1/text-to-speech/${v.id}?output_format=mp3_44100_128`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, model_id: v.model || cfg.model, voice_settings: { use_speaker_boost: true, ...v.settings } }),
    })
    if (!r.ok) throw new Error(`ElevenLabs refused "${text}" (${who}): ${r.status} ${await r.text()}`)
    fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()))
    console.log(`  voice  ${who}: ${text}`)
  }
  return file
}

async function sfx(name) {
  const prompt = cfg.sfx[name]
  if (!prompt) throw new Error(`No sound called "${name}" in voices.json`)
  const file = path.join(cacheDir, `sfx-${name}-${hash(prompt)}.mp3`)
  if (!fs.existsSync(file)) {
    const r = await api('/v1/sound-generation', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: prompt, duration_seconds: 1.2, prompt_influence: 0.6 }),
    })
    if (!r.ok) throw new Error(`ElevenLabs refused sound "${name}": ${r.status} ${await r.text()}`)
    fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()))
    console.log(`  sound  ${name}`)
  }
  return file
}

// One instrumental bed per ad, a little longer than the ad so it can fade out.
async function music(style, seconds) {
  const prompt = cfg.music[style]
  if (!prompt) throw new Error(`No music style called "${style}" in voices.json`)
  const ms = Math.min(600000, Math.max(3000, Math.round(seconds * 1000) + 1500))
  const file = path.join(cacheDir, `music-${style}-${hash(prompt + ms)}.mp3`)
  if (!fs.existsSync(file)) {
    const r = await api('/v1/music?output_format=mp3_44100_128', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, music_length_ms: ms, force_instrumental: true }),
    })
    if (!r.ok) throw new Error(`ElevenLabs refused music "${style}": ${r.status} ${await r.text()}`)
    fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()))
    console.log(`  music  ${style} (${(ms / 1000).toFixed(1)}s)`)
  }
  return file
}

const pages = fs.readdirSync(adsDir).filter((f) => f.endsWith('.html') && f !== 'index.html')
const wanted = process.argv.slice(2).filter((a) => !a.startsWith('--'))
for (const page of pages) {
  const name = page.replace(/\.html$/, '')
  if (wanted.length && !wanted.includes(name)) continue
  const html = fs.readFileSync(path.join(adsDir, page), 'utf8')
  const m = html.match(/<script type="application\/json" id="voice">([\s\S]*?)<\/script>/)
  if (!m) continue
  const script = JSON.parse(m[1])
  const dur = +(html.match(/data-dur="([\d.]+)"/) || [])[1]
  console.log(name)
  const outDir = path.join(voiceDir, name)
  fs.mkdirSync(outDir, { recursive: true })
  const clips = []
  for (const l of script.lines || []) {
    const src = await speak(l.who, l.text)
    const file = `${clips.length}-${l.who}.mp3`
    fs.copyFileSync(src, path.join(outDir, file))
    clips.push({ t: l.t, file, kind: 'voice', who: l.who, text: l.text, len: +seconds(src).toFixed(2), vol: l.vol ?? 1 })
  }
  for (const s of script.sfx || []) {
    const src = await sfx(s.name)
    const file = `sfx-${s.name}.mp3`
    fs.copyFileSync(src, path.join(outDir, file))
    clips.push({ t: s.t, file, kind: 'sfx', name: s.name, len: +seconds(src).toFixed(2), vol: s.vol ?? 0.5 })
  }
  // Fit the timeline to the real voices. Each stretch from one line's start to
  // the next is made long enough for the line (+ a breath); visuals in that
  // stretch play a little slower. `warp` maps output time to the page's own
  // time; export.mjs and ad.js both follow it, and effects keep their place.
  const GAP = 0.18
  const voices = clips.filter((c) => c.kind === 'voice').sort((a, b) => a.t - b.t)
  const warp = [[0, 0]]
  let shift = 0
  voices.forEach((c, i) => {
    const a = c.t, b = voices[i + 1]?.t ?? dur
    const need = c.len + (voices[i + 1] ? GAP : 0.4)
    if (warp[warp.length - 1][1] !== a) warp.push([a + shift, a])
    const slot = b - a
    if (need > slot) shift += need - slot
    warp.push([b + shift, b])
  })
  const outDur = +(dur + shift).toFixed(2)
  const toOut = (x) => {
    for (let i = 1; i < warp.length; i++) {
      const [n0, o0] = warp[i - 1], [n1, o1] = warp[i]
      if (x <= o1) return o1 === o0 ? n0 : n0 + (x - o0) * (n1 - n0) / (o1 - o0)
    }
    return x + shift
  }
  for (const c of clips) if (c.kind !== 'music') c.t = +toOut(c.t).toFixed(3)
  if (shift > 0.01) console.log(`  timeline stretched ${shift.toFixed(2)}s to fit the voices (${dur}s → ${outDur}s)`)
  let src = null
  if (script.music) {
    try { src = await music(script.music.style, outDur) } catch (e) { console.warn(`  ! no music for now: ${e.message.slice(0, 160)}`) }
  }
  if (src) {
    const file = `music-${script.music.style}.mp3`
    fs.copyFileSync(src, path.join(outDir, file))
    clips.push({ t: 0, file, kind: 'music', style: script.music.style, len: +seconds(src).toFixed(2), vol: script.music.vol ?? 0.3 })
  }
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify({ ad: name, dur: outDur, pageDur: dur, warp: shift > 0.01 ? warp : null, clips }, null, 2))
  console.log(`  → voice/${name}/manifest.json (${clips.length} clips)`)
}
