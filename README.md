# dsh-synthesizer

**English** | [简体中文](./README.zh-CN.md)

A multi-track Web Audio synthesizer and pocket groovebox for DeepSeek Harness. Sketch beats and melodies on a piano roll or 8-piece drum sequencer, sculpt sounds with a real-time subtractive synth engine, and keep your loop playing in the background while you chat—complete with sidebar quick transport controls, AI-assisted `/synth` composition, and WAV/MIDI export. Projects and synth patches are persisted in your active profile under `storages/dsh-synthesizer/projects/`.

## Interface & Workflow

The workspace has three regions: a top bar (transport, BPM, bars, `×2` bar doubler, swing, loop, project menu, undo, help, settings), a left track list (with exclusive Solo `S`, Mute `M`, instrument selector, gain, and stereo pan), and the piano-roll / drum-grid editor on the right. Below the grid, a three-tab drawer holds:

- **Sound**: Choose one of 8 melodic instruments (`lead`, `bass`, `pad`, `keys`, `acid`, `pluck`, `chip`, `bell`) and pick from 3–4 curated patches per instrument (plus macro knobs for brightness, bite, thickness, and space, or full ADSR/filter/unison/sub/drive/LFO/delay/reverb parameters). On drum tracks, switch between 4 drum kits (`classic`, `808`, `lofi`, `chip`) and audition all 8 drum pieces.
- **Compose**: Root & scale highlighting across 12 roots and 8 scales (`minor`, `major`, `dorian`, `mixolydian`, `phrygian`, `pentatonic`, `blues`, `chromatic`), chord brush (`single`, `triad`, `seventh`), instant pattern generators (5 drum patterns, 5 melodic patterns), Euclidean `E(5,16)` percussion, drum fills, scale snap, velocity humanization, octave shift, repeat first bar, and clear track.
- **Play**: Two-octave on-screen keyboard, QWERTY keyboard play (`A–L`, `Z/X` octave shift), Web MIDI input support, and record-arm (`R`) to quantize live-played notes onto the grid during playback.

All edits support undo (`⌘Z / Ctrl+Z`).

## Visual views and artwork

Use the view bar above the tracks to switch between Edit, Arrangement, Orbit, Landscape and Artwork without interrupting playback. Arrangement and Landscape keep each lane aligned with its track controls as you scroll. The expand button uses native full screen when available and falls back to the current window.

- **Orbit** follows track order from the outside in. Each turn spans up to four bars. Arc length follows duration and brightness follows velocity.
- **Arrangement** shows the entire song. Melodic lanes scale to each track’s pitch range. Drum lanes follow the drum editor’s row order.
- **Landscape** draws ridges from note pitch, duration and velocity. The contours describe the score, not measured audio levels.
- **Artwork** hides the track list. Record pulses with the kick, Particles layers one band per track, and Terminal displays the current bar’s 16 steps and note strengths. Reduced motion keeps previews static. Style selection leaves the project and its static Record thumbnail intact.

In playback views, click a track to select it or double-click to edit. Keyboard users can select tracks with 1–8 and choose Edit. Seek using the slider or the ruler in Arrangement and Landscape. Reduced motion lowers the refresh rate.

### Cover export and sound design

- Export a 1600 × 1600 PNG of the original static record or the current particle or terminal preview.
- Export a 15 or 30 second 1080 × 1080 music video starting on beat one. The clip repeats or trims the project mix. H.264/AAC MP4 is preferred when supported. Recording runs in real time and uses only the project mix and canvas. Stay on the cover until the download starts. Switching views, hiding the page or pressing Cancel stops recording.
- In Edit → Sound → All Params on melodic tracks, drag the ADSR nodes or adjust filter and LFO frequency horizontally and resonance or depth vertically. Choose a modulation target to show the LFO. These curves illustrate the settings. The sliders remain keyboard accessible. The expanded sidebar shows the master waveform during playback.

Legacy `arp` tracks play as `pluck` with their notes and custom patches intact. Saving updates the instrument ID. Playback, WAV and video skip tracks with other unknown instruments. Choose sounds individually in the track list or use **Replace with Pluck** to repair all affected tracks. Edits stay on the current page until all missing instruments are replaced.

### Arpeggiator

Select a melodic track in Edit and enable **Sound → Arpeggiator**. Draw a sustained chord or hold A, D and G on the computer keyboard. MIDI input works too.

- Choose Up, Down, Up/down or Random. Set the rate to 1/4, 1/8, 1/16 or 1/32, span 1–4 octaves and adjust gate from 5% to 100% of each step.
- Defaults are Up, 1/16, one octave and 65% gate. Chord changes restart the sequence. Random order stays consistent across seeks, loops and export.
- The piano roll and project file retain the input notes. The sound panel, playback views, animated artwork, MIDI, WAV and music videos use the performed sequence. Disable the switch to hear the original chord.
- For AI composition use held chords and a melodic instrument with a track-level `arp` setting such as `{"enabled":true,"direction":"upDown","rate":16,"octaves":2,"gate":65}`. Keep it disabled for written-out patterns.

## AI Composition & `/synth` Command

`dsh-synthesizer` registers 4 host agent tools (`synthesizer_list_projects`, `synthesizer_get_project`, `synthesizer_save_project`, `synthesizer_update_track`), a `dsh-synthesizer:composition` system prompt section, and the `/synth` slash command:

- `/synth <style/tempo/instrument prompt> [--seed <seed>]` — Ask the model to compose a multi-track arrangement directly into the synthesizer. Each run automatically generates a random seed (or uses your `--seed`) to vary song form, rhythm feel, key/scale, chord progression, bassline, and melodic contour.
- `/synth groove [bpm] [--seed <seed>]` — Procedurally generate a seeded multi-track groove immediately without invoking the model.
- `/synth list` — List saved synthesizer projects.
- `/synth help` — Show command usage.

When an agent tool saves or updates a project, the browser editor syncs automatically (or shows a one-click banner if you have unsaved local edits).

## Projects, Settings & Export

- **Project Panel**: Open, search (when > 8 projects), rename, duplicate, export/import (`.dsh-synth.json`), or delete (with 10-second undo toast). Includes **8 curated song presets** (*Synthwave '84*, *Lo-Fi Chillhop*, *Acid 303 Warehouse*, *Chiptune Adventure*, *Ambient Drift*, *Midnight Disco*, *Tape Sunset*, *Future 808*) plus a random groove generator. Up to 32 projects (256 KB each), auto-saved 500 ms after edits.
- **Settings**: Switch UI language (`Auto` / `简体中文` / `English`), toggle the sidebar quick transport bar, toggle background playback when leaving the panel, adjust master volume and sidechain ducking (`Off` / `Normal` / `Strong`), toggle audition-on-draw, QWERTY piano, ghost notes, and oscilloscope, inspect connected MIDI devices, or reset settings.
- **Export**: Export multi-track MIDI (drums on channel 10, swing baked into note timing) or offline-rendered WAV matching the live mix graph (excluding muted tracks).

## Synthesis Engine

Each melodic track runs a real-time Web Audio subtractive synthesizer: oscillator waveform (`sawtooth`, `square`, `triangle`, `sine`), unison detune, octave-down sub oscillator, saturation drive, resonant lowpass filter with key-tracking and envelope modulation, ADSR amplitude envelope, legato pitch glide (`acid`, `bass`, `lead`), per-voice LFO (`pitch`, `filter`, `amp`), and tempo-synced ping-pong delay + algorithmic reverb sends feeding a sidechain ducking bus and master compressor. Drum tracks feature 8 synthesized pieces (`kick`, `rim`, `snare`, `clap`, `hat`, `tom`, `openHat`, `cymbal`) with open-hat choke.

Theme colors follow the host `--dsw-alias-*` CSS variables for light and dark modes.

## Installation

```bash
npm install
npm run build
dsh plugin --profile <profile> add /path/to/dsh-synthesizer
```

Host fetch routes use exact `GET` and `POST` paths: `GET /api/dsh-synthesizer/projects` (or `?id=<id>`), `POST /api/dsh-synthesizer/projects`, and `POST /api/dsh-synthesizer/projects/delete`.

## Development

```bash
npm run typecheck
npm test
npm run build
npm run check:package
```

Before publishing, the package check installs the npm archive in a temporary directory and loads the Host without React. Synth patches, arpeggiation and translation dictionaries live in `src/shared`. Browser language listeners and React hooks stay in the Client.

## License

MIT
