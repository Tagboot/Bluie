# Bluie Audio Visualizer

Bluie is a local music player with a live 3D blob visualizer. Your audio stays on your device.

## Getting started

1. Open `index.html` in a modern browser.
2. Add audio files with **Add music** or drag them into the player.
3. Press **Play**. Use the queue to select another track.

Bluie needs no installation or build step. Browser autoplay rules may require you to press Play before audio starts. Playback support depends on the audio formats supported by your browser.

## Features

- A GPU-rendered, animated blob that pulses with bass and reacts to other frequencies.
- A local track queue with play, pause, seek, volume, and repeat controls.
- Optional microphone input to visualize sound in the room.
- Optional system-audio capture when supported by your browser and operating system.
- Manually positioned spatial audio for tracks played in Bluie.
- Optional stereo room reverb, off by default.
- Blob themes: **Rose**, **Ocean**, **Coral**, **Midnight**, **Wine**, and **Mono**. Themes change the blob colors only.
- A separate button to switch the background between white and black.
- Track titles and artist names from MP3 tags when available.

## How the visualizer works

Bluie uses the browser's Web Audio API to analyze the audio locally. It measures frequency bands and beat energy, then sends those values to a WebGL shader. The shader deforms and shades a 3D sphere to create the moving blob. The audio and visualizer run in the browser; Bluie does not upload your tracks.

## System audio

Select **System audio**, then choose a tab or screen in the browser's sharing dialog and enable its audio option. Some browser and operating-system combinations do not provide audio when sharing an entire screen. If Bluie reports that no system-audio track was shared, try sharing a browser tab with audio instead.

When the browser reports that captured tab playback is muted, Bluie routes the captured audio to your speakers. Otherwise, Bluie analyzes the capture without replaying it, to avoid echo. The browser controls which audio sources can be shared.

## Spatial audio and reverb

**Spatial** enables binaural positioning for a track played inside Bluie. Tap or drag on the visualizer to place the sound; Bluie does not automatically pan it. The effect positions the complete track and cannot separate instruments in a mixed song.

**Reverb** adds a generated stereo room effect. It is off by default and affects tracks played inside Bluie.

## Privacy

Music files are read and played locally. Microphone and system-audio access are opt-in and depend on browser permissions. Bluie does not upload audio.

