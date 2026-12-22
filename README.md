# Saudade SR-78 (Drumbox Saudade)

> A vintage analog-style drum machine and harmonic drone synthesizer inspired by classic rhythm boxes (Roland CR-78, TR-808) with a bossa nova, folk, and lo-fi character. Built entirely with the Web Audio API without relying on external audio files.

[![Live Demo](https://img.shields.io/badge/demo-live-brightgreen.svg)](https://screenshot-sprite-studio-3281.lovable.app)
[![Audio](https://img.shields.io/badge/Audio-Pure%20Web%20Audio%20API-orange.svg)](#audio-architecture)
[![Framework](https://img.shields.io/badge/Framework-TanStack%20Start%20v1-blue.svg)](#tech-stack)

---

## Highlights

- **100% Synthesized Drums**: 24 built-in procedural voices synthesized in real-time via Web Audio API oscillators, bandpass/lowpass filters, and shaped noise bursts.
- **8 Parallel Tracks**: Each track features dedicated volume, stereo pan, pitch tune ($\pm 12$ semitones), decay, mute, solo, and sound auditioning.
- **Sound Library & Preset Kits**: Switch instantly between curated kits (*Bossa CR-78*, *Classic 808*, *Acoustic Folk*, *Lo-Fi Tape*) or assemble your own custom combination.
- **Custom Sample Pool**: Drag-and-drop your own `.wav`, `.mp3`, or `.ogg` files. Stored client-side in IndexedDB, playable with the exact same pitch, decay, and master bus processing.
- **Harmonic Analog Drone**:
  - **Warm Mode**: Dual detuned sawtooth oscillators with subtle LFO drift.
  - **Cello Mode**: Triple detuned saws with acoustic body resonant filters, bow noise, and saturation.
  - Controls: Root note (C to B), Octave (2 or 3), Harmony intervals (Unison, 3rd, 5th, 7th, Octave), Tone filter, and Level.
- **Groove & Metronome Engine**:
  - Multiple time signatures: 4/4 (16 steps), 3/4 (12 steps), 6/8 (12 steps), and 5/4 (20 steps).
  - Variable analog swing (0% to 75%).
  - Multi-level velocity: Off, Normal, and Accent.
  - Audio clock lookahead scheduling for sample-accurate timing.
- **Master Effects Bus**: Tape warmth (tanh waveshaping), warm low-shelf EQ, master lowpass filter, and seeded algorithmic impulse response reverb.
- **Studio Exports**:
  - **16-bit 44.1 kHz Stereo WAV**: Rendered offline via `OfflineAudioContext` with seamless reverb tail folding and equal-power drone crossfading.
  - **Standard MIDI (Format 0)**: General MIDI drum mapping on channel 10 for DAW import (Logic, Ableton, GarageBand).
- **Responsive & Mobile Ready**: Automatic landscape layout mode with orientation guide on mobile devices.

---

## Sound Library

| Category | Available Voices |
| :--- | :--- |
| **Kicks** | CR-78 Kick, 808 Sub Kick, Acoustic Thump, Lo-Fi Tape Kick |
| **Snares** | CR-78 Snare, 808 Snare, Brush Snare, Tight Snare, Handclap |
| **Percussion** | Rimshot, Claves, Woodblock, High Conga, Low Conga, Cowbell, Guiro |
| **Hats & Cymbals** | Closed Hat, Open Hat (with choke), Shaker, Tambourine, Cabasa, Brush Ride |

---

## Audio Architecture

The entire audio pipeline is procedural and unified:

```text
[Track Voices & Samples] ---> [Panners / Gains] ---> [Mix Bus] ---> [Tape Warmth (tanh)] ---> [Filter / EQ] ---> [Master Gain] ---> [Audio Destination]
                                                        |
[Analog Drone (Warm/Cello)] ----------------------------+---> [Send Reverb (Convolver)] ------^
