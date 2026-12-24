# Fret Trainer

A play-along guitar trainer for iPhone and iPad that runs in Safari. Notes scroll toward a hit line on six string lanes (low E at the bottom, like tab). You play them on your real guitar, and the app listens through the mic or a USB-C audio interface and scores each note for pitch and timing.

## Put it on your iPhone or iPad

1. Open **https://kalebwf.github.io/fret-trainer/** in Safari.
2. Tap Share → **Add to Home Screen**, then open it from the new icon.
3. Allow the microphone when asked.

After the first load it works offline. Songs, scores and settings stay on the device, and the sound from the mic never leaves it.

## First steps

1. Put the phone about 30 cm (1 ft) from the amp and use a **clean tone**. Heavy distortion, reverb and delay make notes harder to recognise.
2. **Settings → Mic check:** stay quiet, then play a few notes. This sets the noise gate for your room and amp.
3. **Tuner:** tune each string until it turns green.
4. **Settings → Calibrate:** play along to 8 clicks so the app learns your setup's audio delay.
5. **Play → Open Strings:** the easiest exercise.

You don't need headphones: the metronome tick is pitched above the guitar and filtered out of what the app hears. The guide tone does need them, because it plays the same notes you do. A USB-C audio interface also works.

## Features

- **19 built-in exercises in four levels:** quarter notes only, first 8th notes, half and half, then all 8ths. They cover open strings, the chromatic warm-up, scales, Ode to Joy, and original riffs and licks.
- **Easy mode:** thins any song, including imported ones, down to the notes on the beat.
- **Import** MIDI (`.mid`) or Guitar Pro (`.gp`, `.gpx`, `.gp5`, `.gp4`, `.gp3`) files, then pick which track to learn. Guitar Pro files keep their exact strings and frets, repeats, alternate endings, tempo changes, sections and tuning. For MIDI files the app works out a comfortable fingering.
- **Practice tools:** speed from 40–100%, **Wait for me** (the song pauses until you play the right note), loop any range of bars or a named section, count-in, metronome, and a guide tone.
- **Scoring:** Perfect or Good hits within ±120 ms (Easy, Normal and Hard windows in Settings), streaks and a ×4 multiplier, accuracy per section, your average timing (early or late), and best scores saved on the device.
- **Demo mode** (in Settings, or add `?demo=1` to the address): the app plays the part itself through the same detector, so you can try it without a guitar.

## Limits for now

- It detects **single notes** only. Chords in imported files are reduced to their top note.
- Bass tracks (below about 65 Hz) are under the detector's range.

## Development

```bash
npm install
npm run dev       # local server over https, for trying changes on a phone on the same Wi-Fi
npm test          # pitch detection, scoring, importers, and a simulated amp heard by a phone
./deploy.sh       # test, build and publish to GitHub Pages
```

Code map: `src/audio` (input, pitch tracking, attack detection, the synth used by demo mode and tests), `src/game` (clock, scoring engine, metronome, practice options, play session), `src/song` (song model, exercises, MIDI and Guitar Pro importers, fingering solver), and `src/ui` (canvas highway and screens).

## Credits

Built with [pitchy](https://github.com/ianprime0509/pitchy) (MIT), [@tonejs/midi](https://github.com/Tonejs/Midi) (MIT) and [alphaTab](https://github.com/CoderLine/alphaTab) (MPL-2.0, used unmodified to read Guitar Pro files).
