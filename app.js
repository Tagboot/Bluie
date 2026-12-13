"use strict";

(() => {
  const audio = document.querySelector("#audio-player");
  audio.preload = "auto";
  const canvas = document.querySelector("#visualizer");
  const gl = canvas.getContext("webgl", { alpha: true, antialias: true, premultipliedAlpha: true });
  const fileInput = document.querySelector("#file-input");
  const playButton = document.querySelector("#play-toggle");
  const seekBar = document.querySelector("#seek-bar");
  const volumeBar = document.querySelector("#volume-bar");
  const trackList = document.querySelector("#track-list");
  const loopButton = document.querySelector("#loop-toggle");
  const queueButton = document.querySelector("#queue-toggle");
  const closeQueueButton = document.querySelector("#close-queue-panel");
  const dropZone = document.querySelector("#drop-zone");
  const appShell = document.querySelector(".app-shell");
  const toast = document.querySelector("#toast");
  const roomInputButton = document.querySelector("#room-input");
  const systemInputButton = document.querySelector("#system-input");
  const spatialButton = document.querySelector("#spatial-toggle");
  const reverbButton = document.querySelector("#reverb-toggle");
  const fullscreenButton = document.querySelector("#fullscreen-toggle");
  const themeButton = document.querySelector("#theme-toggle");
  const backgroundButton = document.querySelector("#background-toggle");
  const themeMenu = document.querySelector("#theme-menu");
  const themeChoices = [...document.querySelectorAll("[data-theme-choice]")];

  const tracks = [];
  let loopMode = "off";
  let queueVisible = !document.body.classList.contains("visualizer-mode")
    && !window.matchMedia("(max-width: 760px)").matches;
  const state = {
    currentIndex: -1,
    trackLoadId: 0,
    metadataQueue: [],
    metadataWorkers: 0,
    metadataRenderTimer: null,
    audioContext: null,
    analyser: null,
    beatFilter: null,
    beatAnalyser: null,
    beatTimeData: null,
    spatialPanner: null,
    spatialGain: null,
    directGain: null,
    spatialEnabled: false,
    convolver: null,
    dryOutputGain: null,
    wetOutputGain: null,
    reverbEnabled: false,
    reverbMix: 0.15,
    liveInputAnalyser: null,
    liveInputStream: null,
    liveInputSource: null,
    liveInputMode: null,
    liveInputPending: false,
    spectrumData: null,
    beatMotion: {
      energyHistory: [],
      previousEnergy: 0,
      lastBeatTime: 0,
      beatIntervals: [],
      bpm: 120,
      phase: 0,
      coreScale: 1,
      velocity: 0,
      lastUpdateTime: 0,
    },
    audioBands: { bass: 0, bassMotion: 0, mids: 0, highs: 0, rhythm: 0 },
    lastBeatSampleAt: 0,
    touchX: 0,
    touchY: 0,
    touchStartedAt: 0,
    tiltX: 0,
    tiltY: 0,
    tiltBaseline: null,
    tiltListening: false,
    objectUrls: new Set(),
    toastTimer: null,
    animationFrame: 0,
    orbRenderer: null,
  };

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const beatHistorySize = 40;
  const beatSpikeMultiplier = 1.2;
  const minimumBeatEnergy = 0.012;
  const minimumBeatGapMs = 100;
  const audioExtensions = new Set([
    "mp3", "wav", "wave", "flac", "m4a", "mp4", "aac", "ogg", "oga", "opus", "weba",
    "aif", "aiff", "aifc", "caf", "wma", "ape", "alac", "amr", "3gp", "ac3", "dts",
    "mid", "midi", "mka", "mpc", "wv", "tta", "tak", "au", "snd", "voc", "ra", "rm",
  ]);

  function getFileExtension(file) {
    const match = file.name.match(/\.([^.]+)$/);
    return match ? match[1].toLowerCase() : "";
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
    const minutes = Math.floor(seconds / 60);
    const remainder = Math.floor(seconds % 60);
    return `${minutes}:${String(remainder).padStart(2, "0")}`;
  }

  function showToast(message, isError = false) {
    window.clearTimeout(state.toastTimer);
    toast.textContent = message;
    toast.classList.toggle("error", isError);
    toast.classList.add("visible");
    state.toastTimer = window.setTimeout(() => toast.classList.remove("visible"), 3200);
  }

  function updateFullscreenButton() {
    const isFullscreen = document.fullscreenElement === appShell;
    const label = isFullscreen ? "Exit fullscreen" : "Enter fullscreen";
    fullscreenButton.setAttribute("aria-label", label);
    fullscreenButton.title = label;
    fullscreenButton.setAttribute("aria-pressed", String(isFullscreen));
  }

  function updateLoopButton() {
    const labels = {
      off: "Loop off",
      track: "Loop current track",
      queue: "Loop queue",
    };
    loopButton.setAttribute("aria-label", labels[loopMode]);
    loopButton.title = labels[loopMode];
    loopButton.setAttribute("aria-pressed", String(loopMode !== "off"));
    loopButton.dataset.mode = loopMode;
  }

  function updateQueueVisibility() {
    document.body.classList.toggle("queue-open", queueVisible);
    document.body.classList.toggle("queue-hidden", !queueVisible);
    queueButton.setAttribute("aria-expanded", String(queueVisible));
    const label = queueVisible ? "Hide queue" : "Show queue";
    queueButton.setAttribute("aria-label", label);
    queueButton.title = label;
  }

  async function toggleVisualizerFullscreen() {
    try {
      if (document.fullscreenElement === appShell) {
        await document.exitFullscreen();
      } else if (appShell.requestFullscreen) {
        await appShell.requestFullscreen();
      } else {
        showToast("Fullscreen mode is not supported by this browser.", true);
      }
    } catch (error) {
      showToast(error instanceof Error ? `Could not change fullscreen mode: ${error.message}` : "Could not change fullscreen mode.", true);
    }
  }

  fullscreenButton.addEventListener("click", toggleVisualizerFullscreen);
  backgroundButton.addEventListener("click", () => {
    const isBlack = document.body.classList.toggle("black-background");
    const label = isBlack ? "Switch background to white" : "Switch background to black";
    backgroundButton.setAttribute("aria-label", label);
    backgroundButton.title = label;
    backgroundButton.setAttribute("aria-pressed", String(isBlack));
  });
  themeButton.addEventListener("click", () => {
    themeMenu.hidden = !themeMenu.hidden;
    themeButton.setAttribute("aria-expanded", String(!themeMenu.hidden));
  });
  themeChoices.forEach((choice) => choice.addEventListener("click", () => {
    const selectedTheme = choice.dataset.themeChoice;
    document.body.classList.remove("rose-ice-theme", "deep-sea-theme", "navy-coral-theme", "midnight-mix-theme", "blush-brass-theme");
    if (selectedTheme !== "mono") document.body.classList.add(`${selectedTheme}-theme`);
    themeChoices.forEach((option) => option.setAttribute("aria-pressed", String(option === choice)));
    themeMenu.hidden = true;
    themeButton.setAttribute("aria-expanded", "false");
    themeButton.focus();
  }));
  document.addEventListener("pointerdown", (event) => {
    if (!event.target.closest(".theme-picker") && !themeMenu.hidden) {
      themeMenu.hidden = true;
      themeButton.setAttribute("aria-expanded", "false");
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !themeMenu.hidden) {
      themeMenu.hidden = true;
      themeButton.setAttribute("aria-expanded", "false");
      themeButton.focus();
    }
  });
  document.addEventListener("fullscreenchange", updateFullscreenButton);
  updateFullscreenButton();

  function setPlaying(playing) {
    document.body.classList.toggle("is-playing", playing);
    playButton.setAttribute("aria-label", playing ? "Pause" : "Play");
    playButton.title = playing ? "Pause" : "Play";
    document.querySelector("#status-indicator").classList.toggle("playing", playing);
    updateStatusLabel();
  }

  function applySpatialPosition(position) {
    const panner = state.spatialPanner;
    if (!panner) return;
    const time = state.audioContext.currentTime;
    if (panner.positionX) {
      panner.positionX.setTargetAtTime(position.x, time, 0.04);
      panner.positionY.setTargetAtTime(position.y, time, 0.04);
      panner.positionZ.setTargetAtTime(position.z, time, 0.04);
    } else {
      panner.setPosition(position.x, position.y, position.z);
    }
  }

  function registerBeat(time) {
    const motion = state.beatMotion;
    if (motion.lastBeatTime > 0) {
      const interval = time - motion.lastBeatTime;
      if (interval >= 300 && interval <= 1000) {
        motion.beatIntervals.push(interval);
        if (motion.beatIntervals.length > 8) motion.beatIntervals.shift();
        const averageInterval = motion.beatIntervals.reduce((sum, value) => sum + value, 0) / motion.beatIntervals.length;
        motion.bpm = 60000 / averageInterval;
      }
    }

    motion.lastBeatTime = time;
    motion.phase = 0;
    motion.velocity = 10.5;
  }

  function updateBeatMotion(time) {
    const motion = state.beatMotion;
    const elapsed = motion.lastUpdateTime ? Math.max(0, time - motion.lastUpdateTime) : 1000 / 60;
    const deltaTime = Math.min(elapsed / 1000, 0.05);
    motion.lastUpdateTime = time;
    motion.phase = (motion.phase + elapsed / (60000 / motion.bpm)) % 1;

    const displacement = motion.coreScale - 1;
    const force = -260 * displacement - 15 * motion.velocity;
    motion.velocity += force * deltaTime;
    motion.coreScale = Math.max(0.85, Math.min(1.6, motion.coreScale + motion.velocity * deltaTime));
    const currentDisplacement = motion.coreScale - 1;
    state.audioBands.rhythm = Math.max(0, Math.min(1, currentDisplacement));
  }

  function setSpatialPosition(event) {
    const bounds = canvas.getBoundingClientRect();
    let x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
    let y = 1 - ((event.clientY - bounds.top) / bounds.height) * 2;
    const distance = Math.hypot(x, y);
    if (distance > 1) {
      x /= distance;
      y /= distance;
    }

    const position = {
      x: x * 2,
      y: y * 2,
      z: -Math.sqrt(Math.max(0, 1 - x * x - y * y)) * 2,
    };
    const track = tracks[state.currentIndex];
    if (track) track.spatialPosition = position;
    applySpatialPosition(position);
  }

  function toggleSpatialAudio() {
    state.spatialEnabled = !state.spatialEnabled;
    spatialButton.setAttribute("aria-pressed", String(state.spatialEnabled));
    if (state.directGain && state.spatialGain) {
      const time = state.audioContext.currentTime;
      state.directGain.gain.setTargetAtTime(state.spatialEnabled ? 0 : 1, time, 0.025);
      state.spatialGain.gain.setTargetAtTime(state.spatialEnabled ? 1 : 0, time, 0.025);
    }
    if (state.spatialEnabled) {
      const track = tracks[state.currentIndex];
      if (track) applySpatialPosition(track.spatialPosition);
      showToast("Spatial audio on. Tap or drag to position this track.");
    } else {
      showToast("Spatial audio off.");
    }
  }

  function applyReverbMix() {
    if (!state.dryOutputGain || !state.wetOutputGain) return;
    const wet = state.reverbEnabled && state.convolver.buffer ? state.reverbMix : 0;
    const time = state.audioContext.currentTime;
    state.dryOutputGain.gain.setTargetAtTime(1 - wet, time, 0.025);
    state.wetOutputGain.gain.setTargetAtTime(wet, time, 0.025);
  }

  function connectAnalyserToOutput(analyser) {
    analyser.connect(state.directGain);
    analyser.connect(state.spatialPanner);
  }

  function createBuiltInImpulseResponse(audioContext) {
    const sampleRate = audioContext.sampleRate;
    const length = Math.floor(sampleRate * 1.35);
    const impulse = audioContext.createBuffer(2, length, sampleRate);
    const reflections = [
      [[0, 0.78], [0.011, 0.2], [0.026, 0.15], [0.043, 0.11], [0.071, 0.08], [0.101, 0.055], [0.137, 0.04]],
      [[0, 0.78], [0.014, 0.21], [0.031, 0.15], [0.047, 0.1], [0.078, 0.075], [0.111, 0.05], [0.149, 0.035]],
    ];
    const reflectionShape = [1, 0.28, -0.12, 0.045];

    reflections.forEach((channelReflections, channelIndex) => {
      const samples = impulse.getChannelData(channelIndex);
      let seed = channelIndex === 0 ? 0x12345678 : 0x87654321;
      for (let index = 0; index < length; index += 1) {
        seed = (1664525 * seed + 1013904223) >>> 0;
        const noise = (seed / 4294967296) * 2 - 1;
        const time = index / sampleRate;
        samples[index] = noise * 0.11 * Math.exp(-time * 5.4);
      }

      channelReflections.forEach(([delay, gain]) => {
        const start = Math.round(delay * sampleRate);
        reflectionShape.forEach((shape, offset) => {
          if (start + offset < length) samples[start + offset] += gain * shape;
        });
      });
    });

    return impulse;
  }

  function toggleReverb() {
    state.reverbEnabled = !state.reverbEnabled;
    reverbButton.setAttribute("aria-pressed", String(state.reverbEnabled));
    applyReverbMix();
    showToast(state.reverbEnabled ? "Stereo room reverb on." : "Stereo room reverb off.");
  }

  function updateDisplayedTrackTitle() {
    const track = tracks[state.currentIndex];
    const liveTitle = state.liveInputMode === "system"
      ? "System Audio"
      : state.liveInputMode === "microphone" ? "Mic" : null;
    document.querySelector("#track-title").textContent = liveTitle || track?.name || "Nothing playing yet";
    document.querySelector("#track-subtitle").textContent = liveTitle
      ? "Live audio input"
      : track ? track.artist || "Local audio" : "Add a track to get started";
    document.querySelector("#visualizer-title").textContent = liveTitle || track?.name || "";
    document.querySelector("#visualizer-artist").textContent = liveTitle ? "" : track?.artist || "";
  }

  function updateStatusLabel() {
    document.body.classList.toggle("is-playing", Boolean(state.liveInputMode) || !audio.paused);
    const label = state.liveInputMode === "microphone"
      ? "LISTENING TO ROOM"
      : state.liveInputMode === "system"
        ? "LISTENING TO SYSTEM AUDIO"
        : audio.paused ? "READY WHEN YOU ARE" : "NOW IN MOTION";
    document.querySelector("#status-label").textContent = label;
    document.querySelector("#status-indicator").classList.toggle("playing", Boolean(state.liveInputMode) || !audio.paused);
  }

  function stopLiveInput() {
    if (!state.liveInputStream) return;
    const stream = state.liveInputStream;
    state.liveInputStream = null;
    state.liveInputMode = null;
    if (state.liveInputSource) state.liveInputSource.disconnect();
    if (state.liveInputAnalyser) state.liveInputAnalyser.disconnect();
    state.liveInputSource = null;
    state.liveInputAnalyser = null;
    dropZone.classList.remove("live-input-active");
    stream.getTracks().forEach((track) => track.stop());
    roomInputButton.setAttribute("aria-pressed", "false");
    systemInputButton.setAttribute("aria-pressed", "false");
    updateDisplayedTrackTitle();
    resetBeatTracking();
    updateStatusLabel();
  }

  async function toggleLiveInput(mode) {
    if (state.liveInputPending) return;
    if (state.liveInputMode === mode) {
      stopLiveInput();
      return;
    }
    stopLiveInput();
    state.liveInputPending = true;
    roomInputButton.disabled = true;
    systemInputButton.disabled = true;
    let pendingStream = null;

    try {
      const capturePromise = mode === "microphone"
        ? navigator.mediaDevices.getUserMedia({ audio: true })
        : navigator.mediaDevices.getDisplayMedia({
          // Request the source's native display audio. Extra constraints can
          // make some browsers reject or omit audio for full-screen capture.
          audio: true,
          video: true,
        });
      const stream = await capturePromise;
      pendingStream = stream;
      await setupAudioGraph();
      if (!stream.getAudioTracks().length) {
        stream.getTracks().forEach((track) => track.stop());
        throw new Error(mode === "system"
          ? "The browser shared no system-audio track. In the share prompt, enable ‘Share system audio’ or ‘Share tab audio’. Some browsers cannot capture audio from an entire screen."
          : "No microphone audio track was available.");
      }

      if (!audio.paused) audio.pause();
      const analyser = state.audioContext.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = mode === "system" ? 0.12 : 0.45;
      const source = state.audioContext.createMediaStreamSource(stream);
      const captureSettings = stream.getAudioTracks()[0].getSettings();
      const localPlaybackSuppressed = captureSettings.suppressLocalAudioPlayback === true;
      const capturedChannels = captureSettings.channelCount;
      const silenceGain = state.audioContext.createGain();
      silenceGain.gain.value = 0;
      source.connect(analyser);
      source.connect(state.beatFilter);
      if (mode === "system" && localPlaybackSuppressed) {
        // Keep the captured signal on a direct output path. The analyser remains
        // a side branch, so visualization smoothing and effects cannot alter audio.
        source.connect(state.audioContext.destination);
      } else {
        analyser.connect(silenceGain);
        silenceGain.connect(state.audioContext.destination);
      }

      state.liveInputAnalyser = analyser;
      state.liveInputSource = source;
      state.liveInputStream = stream;
      state.liveInputMode = mode;
      dropZone.classList.add("live-input-active");
      pendingStream = null;
      updateDisplayedTrackTitle();
      roomInputButton.setAttribute("aria-pressed", String(mode === "microphone"));
      systemInputButton.setAttribute("aria-pressed", String(mode === "system"));
      stream.getTracks().forEach((track) => {
        track.addEventListener("ended", () => {
          if (state.liveInputStream === stream) stopLiveInput();
        }, { once: true });
      });
      resetBeatTracking();
      updateStatusLabel();
      showToast(mode === "microphone"
        ? "Listening to room audio."
        : capturedChannels === 1
          ? "Your browser is sharing mono audio. Choose a browser tab or stereo output source for full music playback."
        : localPlaybackSuppressed
          ? "Chrome tab playback muted; Bluie is playing its captured audio through your speakers."
          : "System audio visualized only. Capture a Chrome tab with audio for routed playback.");
    } catch (error) {
      if (pendingStream) pendingStream.getTracks().forEach((track) => track.stop());
      stopLiveInput();
      const message = error instanceof Error ? error.message : "Could not start live audio input.";
      showToast(message, true);
    } finally {
      state.liveInputPending = false;
      roomInputButton.disabled = false;
      systemInputButton.disabled = false;
    }
  }

  function unsupportedAudioMessage() {
    const track = tracks[state.currentIndex];
    const extension = track && getFileExtension(track.file);
    const format = extension ? `.${extension.toUpperCase()}` : "This";
    return `${format} audio could not be decoded by this browser. Try WAV, MP3, or AAC, or use a browser with support for this format.`;
  }

  function playbackErrorMessage(error, media = audio, trackIndex = state.currentIndex) {
    if (error instanceof DOMException && error.name === "NotAllowedError") {
      return "Playback was blocked by browser autoplay. Press Play to start this track.";
    }
    if (media.error?.code === 4 || (error instanceof DOMException && error.name === "NotSupportedError")) {
      const track = tracks[trackIndex];
      const extension = track && getFileExtension(track.file);
      const format = extension ? `.${extension.toUpperCase()}` : "This";
      return `${format} audio could not be decoded by this browser. Try WAV, MP3, or AAC, or use a browser with support for this format.`;
    }
    return error instanceof Error ? error.message : "Could not play this audio file.";
  }

  function setTrackMetadata(track, index) {
    document.querySelector("#duration-time").textContent = formatTime(audio.duration);
    document.querySelector("#elapsed-time").textContent = "0:00";
    applySpatialPosition(track.spatialPosition);
    seekBar.value = "0";
    seekBar.style.setProperty("--range-progress", "0%");
    document.querySelector("#track-count").textContent = String(tracks.length);
    document.querySelector("#clear-queue").disabled = tracks.length === 0;
    document.querySelector("#drop-prompt").classList.add("hidden");
    renderTrackList();
    state.currentIndex = index;
    updateDisplayedTrackTitle();
    dropZone.classList.add("has-track");
  }

  function setTrackArtwork(url) {
    const artwork = document.querySelector("#track-art");
    artwork.style.backgroundImage = url ? `url("${url}")` : "";
    artwork.classList.toggle("has-cover", Boolean(url));
  }

  function parseTrackName(file) {
    const name = file.name.replace(/\.[^.]+$/, "").trim() || "Untitled track";
    const separator = name.match(/^(.+?)\s+-\s+(.+)$/);
    return separator ? { artist: separator[1].trim(), name: separator[2].trim() } : { artist: "", name };
  }

  function decodeId3TextFrame(frameData) {
    if (frameData.length < 2) return "";
    const decoderName = ["windows-1252", "utf-16", "utf-16be", "utf-8"][frameData[0]];
    if (!decoderName) return "";
    return new TextDecoder(decoderName)
      .decode(frameData.subarray(1))
      .split("\0")
      .map((value) => value.trim())
      .filter(Boolean)
      .join(", ");
  }

  function decodeSyncSafeInteger(bytes, offset) {
    return (bytes[offset] << 21) | (bytes[offset + 1] << 14) | (bytes[offset + 2] << 7) | bytes[offset + 3];
  }

  function findNullTerminator(bytes, start, encoding) {
    if (encoding === 1 || encoding === 2) {
      for (let index = start; index + 1 < bytes.length; index += 2) {
        if (bytes[index] === 0 && bytes[index + 1] === 0) return index + 2;
      }
      return -1;
    }
    const terminator = bytes.indexOf(0, start);
    return terminator < 0 ? -1 : terminator + 1;
  }

  async function readEmbeddedMetadata(file) {
    if (!/\.mp3$/i.test(file.name) && file.type !== "audio/mpeg") return null;
    const headerBytes = await file.slice(0, Math.min(file.size, 8 * 1024 * 1024)).arrayBuffer();
    const bytes = new Uint8Array(headerBytes);
    if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return null;

    const version = bytes[3];
    if (version < 2 || version > 4) return null;
    const metadata = { title: "", artist: "", artwork: null };
    const tagEnd = Math.min(bytes.length, 10 + decodeSyncSafeInteger(bytes, 6));
    let offset = 10;
    if (version >= 3 && (bytes[5] & 0x40) !== 0) {
      if (offset + 4 > tagEnd) return null;
      offset += version === 4
        ? decodeSyncSafeInteger(bytes, offset)
        : new DataView(bytes.buffer).getUint32(offset, false) + 4;
    }

    const titleFrame = version === 2 ? "TT2" : "TIT2";
    const artistFrame = version === 2 ? "TP1" : "TPE1";
    while (offset < tagEnd) {
      const headerLength = version === 2 ? 6 : 10;
      if (offset + headerLength > tagEnd || bytes[offset] === 0) break;
      const frameId = String.fromCharCode(...bytes.subarray(offset, offset + (version === 2 ? 3 : 4)));
      const frameSize = version === 2
        ? (bytes[offset + 3] << 16) | (bytes[offset + 4] << 8) | bytes[offset + 5]
        : version === 4
          ? decodeSyncSafeInteger(bytes, offset + 4)
          : new DataView(bytes.buffer).getUint32(offset + 4, false);
      const dataStart = offset + headerLength;
      const dataEnd = Math.min(tagEnd, dataStart + frameSize);
      if (frameSize <= 0 || dataEnd <= dataStart) break;

      if (frameId === titleFrame) metadata.title = decodeId3TextFrame(bytes.subarray(dataStart, dataEnd));
      if (frameId === artistFrame) metadata.artist = decodeId3TextFrame(bytes.subarray(dataStart, dataEnd));

      if ((frameId === "APIC" || frameId === "PIC") && dataEnd - dataStart > 6) {
        const encoding = bytes[dataStart];
        let imageType;
        let imageStart;
        if (frameId === "APIC") {
          let mimeEnd = bytes.indexOf(0, dataStart + 1);
          if (mimeEnd < 0 || mimeEnd >= dataEnd) {
            offset = dataEnd;
            continue;
          }
          imageType = new TextDecoder().decode(bytes.subarray(dataStart + 1, mimeEnd)).toLowerCase();
          const descriptionStart = mimeEnd + 2;
          imageStart = findNullTerminator(bytes.subarray(0, dataEnd), descriptionStart, encoding);
        } else {
          const imageFormat = String.fromCharCode(...bytes.subarray(dataStart + 1, dataStart + 4)).toUpperCase();
          imageType = imageFormat === "PNG" ? "image/png" : "image/jpeg";
          imageStart = findNullTerminator(bytes.subarray(0, dataEnd), dataStart + 5, encoding);
        }

        if (imageStart > 0 && imageStart < dataEnd && imageType.startsWith("image/")) {
          metadata.artwork = new Blob([bytes.slice(imageStart, dataEnd)], { type: imageType === "image/jpg" ? "image/jpeg" : imageType });
        }
      }
      offset = dataEnd;
    }
    return metadata;
  }

  async function readTrackMetadata(track) {
    try {
      const metadata = await readEmbeddedMetadata(track.file);
      if (!metadata || !tracks.includes(track)) return;
      if (metadata.title) track.name = metadata.title;
      if (metadata.artist) track.artist = metadata.artist;
      if (metadata.artwork) {
        track.artworkUrl = URL.createObjectURL(metadata.artwork);
        state.objectUrls.add(track.artworkUrl);
      }

      if (metadata.title || metadata.artist) {
        window.clearTimeout(state.metadataRenderTimer);
        state.metadataRenderTimer = window.setTimeout(renderTrackList, 120);
      }
      if (tracks[state.currentIndex] === track) {
        updateDisplayedTrackTitle();
        if (track.artworkUrl) setTrackArtwork(track.artworkUrl);
      }
    } catch (error) {
      if (tracks[state.currentIndex] === track) {
        showToast(error instanceof Error ? `Could not read track metadata: ${error.message}` : "Could not read this track's metadata.", true);
      }
    }
  }

  function processTrackMetadataQueue() {
    while (state.metadataWorkers < 3 && state.metadataQueue.length) {
      const track = state.metadataQueue.shift();
      state.metadataWorkers += 1;
      void readTrackMetadata(track).finally(() => {
        state.metadataWorkers -= 1;
        processTrackMetadataQueue();
      });
    }
  }

  function loadTrackMetadata(track) {
    state.metadataQueue.push(track);
    processTrackMetadataQueue();
  }

  function addFiles(fileList) {
    const files = Array.from(fileList).filter((file) =>
      file.type.startsWith("audio/") || audioExtensions.has(getFileExtension(file)),
    );
    if (files.length === 0) {
      showToast("Choose audio files to add to your collection.", true);
      return;
    }

    const addedTracks = files.map((file) => {
      const details = parseTrackName(file);
      const url = URL.createObjectURL(file);
      state.objectUrls.add(url);
      return {
        file,
        url,
        name: details.name,
        artist: details.artist,
        artworkUrl: null,
        spatialPosition: { x: 0, y: 0, z: -2 },
      };
    });
    tracks.push(...addedTracks);
    addedTracks.forEach((track) => loadTrackMetadata(track));
    renderTrackList();
    document.querySelector("#track-count").textContent = String(tracks.length);
    document.querySelector("#clear-queue").disabled = false;
    document.querySelector("#queue-empty").classList.add("hidden");
    document.querySelector("#drop-prompt").classList.add("hidden");

    if (state.currentIndex === -1) {
      loadTrack(0, true);
    } else {
      showToast(`${addedTracks.length} ${addedTracks.length === 1 ? "track" : "tracks"} added.`);
    }
    fileInput.value = "";
  }

  function renderTrackList() {
    trackList.replaceChildren();
    tracks.forEach((track, index) => {
      const row = document.createElement("li");
      row.className = `track-row${index === state.currentIndex ? " active" : ""}`;
      row.tabIndex = 0;
      row.setAttribute("role", "button");
      row.setAttribute("aria-label", `Play ${track.name}${track.artist ? ` by ${track.artist}` : ""}`);
      row.setAttribute("aria-current", index === state.currentIndex ? "true" : "false");

      const number = document.createElement("span");
      number.className = "track-index";
      number.textContent = index === state.currentIndex && !audio.paused ? "♫" : String(index + 1).padStart(2, "0");

      const copy = document.createElement("span");
      copy.className = "track-row-copy";
      const title = document.createElement("strong");
      title.textContent = track.name;
      const artist = document.createElement("span");
      artist.textContent = track.artist || track.file.name;
      copy.append(title, artist);

      const duration = document.createElement("span");
      duration.className = "track-duration";
      duration.textContent = track.duration ? formatTime(track.duration) : "--:--";

      row.append(number, copy, duration);
      row.addEventListener("click", () => selectTrack(index));
      row.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          selectTrack(index);
        }
      });
      trackList.append(row);
    });
  }

  async function setupAudioGraph() {
    if (state.audioContext) {
      if (state.audioContext.state === "suspended") await state.audioContext.resume();
      return;
    }
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) throw new Error("This browser does not support live audio visualization.");
    state.audioContext = new AudioContextClass();
    if (state.audioContext.state === "suspended") await state.audioContext.resume();
    state.analyser = state.audioContext.createAnalyser();
    state.analyser.fftSize = 2048;
    state.analyser.smoothingTimeConstant = 0.45;
    state.spectrumData = new Uint8Array(state.analyser.frequencyBinCount);
    state.beatFilter = state.audioContext.createBiquadFilter();
    state.beatFilter.type = "lowpass";
    state.beatFilter.frequency.value = 60;
    state.beatFilter.Q.value = 0.707;
    state.beatAnalyser = state.audioContext.createAnalyser();
    state.beatAnalyser.fftSize = 1024;
    state.beatTimeData = new Float32Array(state.beatAnalyser.fftSize);
    state.beatFilter.connect(state.beatAnalyser);
    const panner = state.audioContext.createPanner();
    panner.panningModel = "HRTF";
    panner.distanceModel = "inverse";
    panner.refDistance = 1;
    panner.maxDistance = 8;
    panner.rolloffFactor = 0.35;
    state.spatialPanner = panner;
    state.spatialGain = state.audioContext.createGain();
    state.spatialGain.gain.value = state.spatialEnabled ? 1 : 0;
    state.directGain = state.audioContext.createGain();
    state.directGain.gain.value = state.spatialEnabled ? 0 : 1;
    const mixBus = state.audioContext.createGain();
    state.dryOutputGain = state.audioContext.createGain();
    state.dryOutputGain.gain.value = 1;
    state.wetOutputGain = state.audioContext.createGain();
    state.wetOutputGain.gain.value = 0;
    state.convolver = state.audioContext.createConvolver();
    state.convolver.normalize = false;
    state.convolver.buffer = createBuiltInImpulseResponse(state.audioContext);
    applySpatialPosition(tracks[state.currentIndex]?.spatialPosition || { x: 0, y: 0, z: -2 });
    const source = state.audioContext.createMediaElementSource(audio);
    source.connect(state.analyser);
    source.connect(state.beatFilter);
    connectAnalyserToOutput(state.analyser);
    state.directGain.connect(mixBus);
    panner.connect(state.spatialGain);
    state.spatialGain.connect(mixBus);
    mixBus.connect(state.dryOutputGain);
    state.dryOutputGain.connect(state.audioContext.destination);
    mixBus.connect(state.convolver);
    state.convolver.connect(state.wetOutputGain);
    state.wetOutputGain.connect(state.audioContext.destination);
    applyReverbMix();
  }

  function captureBeatSample(time) {
    const analyser = state.liveInputAnalyser || state.analyser;
    if (!analyser || !state.spectrumData || !state.beatAnalyser || !state.beatTimeData) return;
    if (!state.liveInputStream && audio.paused) {
      const elapsed = state.lastBeatSampleAt ? Math.min(100, time - state.lastBeatSampleAt) : 16;
      const release = 1 - Math.exp(-elapsed / 260);
      Object.keys(state.audioBands).forEach((band) => { state.audioBands[band] *= 1 - release; });
      state.beatMotion.energyHistory.length = 0;
      state.beatMotion.previousEnergy = 0;
      state.beatMotion.lastBeatTime = 0;
      state.lastBeatSampleAt = time;
      return;
    }
    const elapsed = state.lastBeatSampleAt ? time - state.lastBeatSampleAt : 16;
    state.lastBeatSampleAt = time;
    analyser.getByteFrequencyData(state.spectrumData);
    state.beatAnalyser.getFloatTimeDomainData(state.beatTimeData);

    const sampleRate = state.audioContext.sampleRate;
    const binWidth = sampleRate / analyser.fftSize;
    const bandEnergy = (lowFrequency, highFrequency) => {
      const firstBin = Math.max(1, Math.ceil(lowFrequency / binWidth));
      const lastBin = Math.min(state.spectrumData.length, Math.ceil(highFrequency / binWidth));
      let energy = 0;
      for (let index = firstBin; index < lastBin; index += 1) {
        const magnitude = state.spectrumData[index] / 255;
        energy += magnitude * magnitude;
      }
      return Math.min(1, Math.sqrt(energy / Math.max(1, lastBin - firstBin)) * 2.5);
    };
    const systemAudio = state.liveInputMode === "system";
    const attack = 1 - Math.exp(-elapsed / (systemAudio ? 14 : 38));
    const release = 1 - Math.exp(-elapsed / (systemAudio ? 120 : 260));
    [["bass", 20, 60], ["bassMotion", 20, 60], ["mids", 150, 2000], ["highs", 2000, 4000]].forEach(([name, low, high]) => {
      const target = bandEnergy(low, high);
      const current = state.audioBands[name];
      state.audioBands[name] = current + (target - current) * (target > current ? attack : release);
    });

    let sumSquares = 0;
    for (let index = 0; index < state.beatTimeData.length; index += 1) {
      const sample = state.beatTimeData[index];
      sumSquares += sample * sample;
    }
    const instantEnergy = Math.sqrt(sumSquares / state.beatTimeData.length);
    const energyHistory = state.beatMotion.energyHistory;
    const averageEnergy = energyHistory.length
      ? energyHistory.reduce((sum, value) => sum + value, 0) / energyHistory.length
      : instantEnergy;
    const isRising = instantEnergy > state.beatMotion.previousEnergy;
    const isSpike = instantEnergy > averageEnergy * beatSpikeMultiplier;
    if (
      isRising
      && isSpike
      && instantEnergy > minimumBeatEnergy
      && (!state.beatMotion.lastBeatTime || time - state.beatMotion.lastBeatTime > minimumBeatGapMs)
    ) {
      registerBeat(time);
    }
    energyHistory.push(instantEnergy);
    if (energyHistory.length > beatHistorySize) energyHistory.shift();
    state.beatMotion.previousEnergy = instantEnergy;
  }

  function resetBeatTracking() {
    state.lastBeatSampleAt = 0;
    state.beatMotion.energyHistory.length = 0;
    state.beatMotion.previousEnergy = 0;
    state.beatMotion.lastBeatTime = 0;
    state.beatMotion.beatIntervals.length = 0;
    state.beatMotion.bpm = 120;
    state.beatMotion.phase = 0;
    state.beatMotion.coreScale = 1;
    state.beatMotion.velocity = 0;
    state.beatMotion.lastUpdateTime = 0;
    state.audioBands.rhythm = 0;
  }

  async function selectTrack(index) {
    if (!tracks[index]) return;
    await loadTrack(index, !audio.paused);
  }


  async function loadTrack(index, autoplay = false) {
    const track = tracks[index];
    if (!track) return;
    const requestId = ++state.trackLoadId;
    state.currentIndex = index;
    resetBeatTracking();
    audio.src = track.url;
    audio.load();
    setTrackMetadata(track, index);
    setTrackArtwork(track.artworkUrl);

    if (autoplay) {
      try {
        await setupAudioGraph();
        if (requestId !== state.trackLoadId || tracks[state.currentIndex] !== track) return;
        await audio.play();
      } catch (error) {
        if (requestId !== state.trackLoadId) return;
        setPlaying(false);
        showToast(playbackErrorMessage(error), true);
      }
    } else {
      setPlaying(false);
    }
  }

  async function togglePlayback() {
    if (state.liveInputMode) {
      stopLiveInput();
      fileInput.click();
      return;
    }
    if (state.currentIndex === -1) {
      fileInput.click();
      return;
    }
    const requestId = state.trackLoadId;
    try {
      await setupAudioGraph();
      if (requestId !== state.trackLoadId) return;
      if (audio.paused) await audio.play();
      else audio.pause();
    } catch (error) {
      if (requestId !== state.trackLoadId) return;
      if (error instanceof DOMException && error.name === "AbortError") return;
      setPlaying(false);
      showToast(playbackErrorMessage(error), true);
    }
  }

  function stepTrack(direction) {
    if (!tracks.length) {
      fileInput.click();
      return;
    }
    const nextIndex = state.currentIndex < 0
      ? 0
      : (state.currentIndex + direction + tracks.length) % tracks.length;
    selectTrack(nextIndex);
  }

  function resizeCanvas() {
    const bounds = canvas.getBoundingClientRect();
    const maxPixelRatio = window.innerWidth <= 760 ? 1.5 : window.innerWidth <= 1050 ? 1.75 : 2;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, maxPixelRatio);
    const width = Math.max(1, Math.floor(bounds.width * pixelRatio));
    const height = Math.max(1, Math.floor(bounds.height * pixelRatio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    }
  }

  function createIcosphere(subdivisions) {
    const t = (1 + Math.sqrt(5)) / 2;
    const vertices = [
      [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
      [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
      [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
    ].map((vertex) => {
      const length = Math.hypot(...vertex);
      return vertex.map((component) => component / length);
    });
    let faces = [
      [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
      [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
      [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
      [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
    ];

    for (let level = 0; level < subdivisions; level += 1) {
      const midpointCache = new Map();
      const midpoint = (first, second) => {
        const key = first < second ? `${first}:${second}` : `${second}:${first}`;
        if (midpointCache.has(key)) return midpointCache.get(key);
        const a = vertices[first];
        const b = vertices[second];
        const point = [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
        const length = Math.hypot(...point);
        const index = vertices.push(point.map((component) => component / length)) - 1;
        midpointCache.set(key, index);
        return index;
      };
      const refined = [];
      faces.forEach(([a, b, c]) => {
        const ab = midpoint(a, b);
        const bc = midpoint(b, c);
        const ca = midpoint(c, a);
        refined.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
      });
      faces = refined;
    }

    return {
      positions: new Float32Array(vertices.flat()),
      indices: new Uint16Array(faces.flat()),
      indexCount: faces.length * 3,
    };
  }

  function setupOrbRenderer() {
    if (!gl) throw new Error("WebGL is unavailable; this visualizer needs hardware-accelerated graphics.");

    const vertexSource = `
      attribute vec3 aPosition;
      uniform float uTime;
      uniform float uBass;
      uniform float uBassMotion;
      uniform float uMid;
      uniform float uHigh;
      uniform float uRhythm;
      uniform float uBeatScale;
      uniform float uBeatPhase;
      uniform vec2 uRotation;
      uniform vec2 uScale;
      uniform vec3 uTouch;
      uniform vec2 uTilt;
      varying vec3 vNormal;
      varying vec3 vViewPosition;
      varying float vDisplacement;

      float hash31(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }

      vec3 gradientAt(vec3 p) {
        vec3 gradient = vec3(
          hash31(p + vec3(17.1, 3.7, 11.8)),
          hash31(p + vec3(5.2, 19.4, 2.6)),
          hash31(p + vec3(13.3, 7.9, 23.1))
        ) * 2.0 - 1.0;
        return normalize(gradient);
      }

      float perlinNoise(vec3 p) {
        vec3 cell = floor(p);
        vec3 f = fract(p);
        vec3 blend = f * f * (3.0 - 2.0 * f);
        float n000 = dot(gradientAt(cell), f);
        float n100 = dot(gradientAt(cell + vec3(1.0, 0.0, 0.0)), f - vec3(1.0, 0.0, 0.0));
        float n010 = dot(gradientAt(cell + vec3(0.0, 1.0, 0.0)), f - vec3(0.0, 1.0, 0.0));
        float n110 = dot(gradientAt(cell + vec3(1.0, 1.0, 0.0)), f - vec3(1.0, 1.0, 0.0));
        float n001 = dot(gradientAt(cell + vec3(0.0, 0.0, 1.0)), f - vec3(0.0, 0.0, 1.0));
        float n101 = dot(gradientAt(cell + vec3(1.0, 0.0, 1.0)), f - vec3(1.0, 0.0, 1.0));
        float n011 = dot(gradientAt(cell + vec3(0.0, 1.0, 1.0)), f - vec3(0.0, 1.0, 1.0));
        float n111 = dot(gradientAt(cell + vec3(1.0, 1.0, 1.0)), f - vec3(1.0, 1.0, 1.0));
        float nx00 = mix(n000, n100, blend.x);
        float nx10 = mix(n010, n110, blend.x);
        float nx01 = mix(n001, n101, blend.x);
        float nx11 = mix(n011, n111, blend.x);
        return mix(mix(nx00, nx10, blend.y), mix(nx01, nx11, blend.y), blend.z) * 1.8;
      }

      void main() {
        vec3 normal = normalize(aPosition);
        float noiseFrequency = 2.4 + uMid * 4.2;
        float noise = perlinNoise(aPosition * noiseFrequency + vec3(uTime * 0.18, uTime * 0.13, -uTime * 0.16));
        vec3 waveSource = normalize(vec3(sin(uTime * 0.23), cos(uTime * 0.19), sin(uTime * 0.31)));
        float waveDistance = acos(clamp(dot(normal, waveSource), -1.0, 1.0));
        float wavePhase = waveDistance * 13.0 - uTime * (2.0 + uBass * 6.0) + noise * 1.4;
        float waterWave = sin(wavePhase) * (0.012 + uBass * 0.14);
        float midRipple = perlinNoise(aPosition * (8.0 + uMid * 10.0) + uTime * 0.3) * uMid * 0.055;
        float trebleRipple = sin(waveDistance * (18.0 + uHigh * 24.0) - uTime * 7.0) * uHigh * 0.028;
        float beatPhase = uBeatPhase * 6.2831853;
        float beatRipple = sin(waveDistance * 9.0 - uTime * 4.8 + beatPhase) * uRhythm * 0.065;
        float beatPulse = uRhythm * 0.035;
        float phasePulse = sin(beatPhase) * 0.008;
        float tiltPool = max(0.0, dot(normal, normalize(vec3(uTilt.x, -uTilt.y, 0.48)))) * length(uTilt) * 0.14;
        float baseDisplacement = waterWave + midRipple + trebleRipple + beatRipple + beatPulse + phasePulse + tiltPool;
        vec3 displaced = aPosition + normal * baseDisplacement;

        float sx = sin(uRotation.x);
        float cx = cos(uRotation.x);
        float sy = sin(uRotation.y);
        float cy = cos(uRotation.y);
        float rotatedY = cx * displaced.y - sx * displaced.z;
        float rotatedZ = sx * displaced.y + cx * displaced.z;
        vec3 rotated = vec3(
          cy * displaced.x + sy * rotatedZ,
          rotatedY,
          -sy * displaced.x + cy * rotatedZ
        );
        float bassPush = uBassMotion * 0.22;
        rotated.z += bassPush;
        float touchDistance = length(rotated.xy - uTouch.xy);
        float touchField = exp(-touchDistance * touchDistance * 13.0) * step(0.0, rotated.z);
        float touchRipple = sin(touchDistance * 30.0 - uTime * 16.0) * exp(-touchDistance * 2.8) * uTouch.z;
        float touchDisplacement = touchField * uTouch.z * 0.28 + touchRipple * 0.055;
        rotated += normalize(rotated) * touchDisplacement;
        vDisplacement = baseDisplacement + touchDisplacement;
        vec3 rotatedNormal = vec3(
          cy * normal.x + sy * (sx * normal.y + cx * normal.z),
          cx * normal.y - sx * normal.z,
          -sy * normal.x + cy * (sx * normal.y + cx * normal.z)
        );
        vNormal = normalize(rotatedNormal);
        vViewPosition = vec3(rotated.xy, rotated.z - 3.2);
        float bassScale = 1.0 + uBass * 0.18;
        float beatScale = uBeatScale;
        vec3 orbPosition = rotated * (bassScale * beatScale);
        gl_Position = vec4(orbPosition.x * uScale.x, orbPosition.y * uScale.y, -orbPosition.z * 0.34, 1.0);
      }
    `;
    const fragmentSource = `
      precision highp float;
      uniform float uThemeMode;
      uniform float uBackgroundDark;
      varying vec3 vNormal;
      varying float vDisplacement;

      void main() {
        float iceBlend = smoothstep(-0.25, 0.65, vNormal.x + vDisplacement * 2.0);
        vec3 rose = vec3(0.447, 0.184, 0.216);
        vec3 ice = vec3(0.980, 0.976, 0.965);
        vec3 roseIce = mix(rose, ice, iceBlend);
        vec3 deepSeaNavy = vec3(0.059, 0.090, 0.165);
        vec3 deepSeaSlate = vec3(0.200, 0.255, 0.333);
        vec3 deepSeaBlue = vec3(0.392, 0.455, 0.545);
        vec3 deepSeaCyan = vec3(0.133, 0.827, 0.933);
        float horizontalBlend = smoothstep(-0.9, 0.9, vNormal.x + vDisplacement);
        float verticalBlend = smoothstep(-0.8, 0.8, vNormal.y + vDisplacement * 1.5);
        vec3 lowerSea = mix(deepSeaNavy, deepSeaSlate, horizontalBlend);
        vec3 upperSea = mix(deepSeaBlue, deepSeaCyan, horizontalBlend);
        vec3 deepSeaPalette = mix(lowerSea, upperSea, verticalBlend);
        vec3 rosePalette = mix(roseIce, deepSeaPalette, step(1.5, uThemeMode));
        vec3 silkBlush = vec3(1.000, 0.906, 0.788);
        vec3 coralRose = vec3(0.714, 0.271, 0.329);
        vec3 bordeaux = vec3(0.451, 0.137, 0.208);
        vec3 warmGold = vec3(0.945, 0.761, 0.482);
        vec3 lowerCoral = mix(bordeaux, coralRose, horizontalBlend);
        vec3 upperCoral = mix(warmGold, silkBlush, horizontalBlend);
        vec3 coralPalette = mix(lowerCoral, upperCoral, verticalBlend);
        vec3 deepNight = vec3(0.075, 0.094, 0.129);
        vec3 blueNight = vec3(0.137, 0.145, 0.200);
        vec3 mutedTeal = vec3(0.333, 0.451, 0.510);
        vec3 paleMist = vec3(0.812, 0.851, 0.902);
        vec3 lowerMix = mix(deepNight, blueNight, horizontalBlend);
        vec3 upperMix = mix(mutedTeal, paleMist, horizontalBlend);
        vec3 midnightMix = mix(lowerMix, upperMix, verticalBlend);
        vec3 cream = vec3(0.976, 0.965, 0.949);
        vec3 blush = vec3(0.898, 0.765, 0.753);
        vec3 deepWine = vec3(0.459, 0.125, 0.157);
        vec3 brass = vec3(0.843, 0.698, 0.369);
        vec3 lowerWine = mix(deepWine, brass, horizontalBlend);
        vec3 upperWine = mix(blush, cream, horizontalBlend);
        vec3 blushBrass = mix(lowerWine, upperWine, verticalBlend);
        vec3 paletteColor = mix(rosePalette, coralPalette, step(2.5, uThemeMode));
        paletteColor = mix(paletteColor, midnightMix, step(3.5, uThemeMode));
        paletteColor = mix(paletteColor, blushBrass, step(4.5, uThemeMode));
        vec3 monochrome = mix(vec3(0.0), vec3(1.0), uBackgroundDark);
        vec3 color = mix(monochrome, paletteColor, step(0.5, uThemeMode));
        gl_FragColor = vec4(color, 1.0);
      }
    `;
    const compileShader = (type, source) => {
      const shader = gl.createShader(type);
      if (!shader) throw new Error("Could not allocate a WebGL shader.");
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const message = gl.getShaderInfoLog(shader) || "Unknown shader compilation error.";
        gl.deleteShader(shader);
        throw new Error(`Could not compile the ferrofluid shader: ${message}`);
      }
      return shader;
    };
    const program = gl.createProgram();
    if (!program) throw new Error("Could not allocate the WebGL renderer.");
    const vertexShader = compileShader(gl.VERTEX_SHADER, vertexSource);
    const fragmentShader = compileShader(gl.FRAGMENT_SHADER, fragmentSource);
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const message = gl.getProgramInfoLog(program) || "Unknown shader link error.";
      gl.deleteProgram(program);
      throw new Error(`Could not link the ferrofluid renderer: ${message}`);
    }

    const mesh = createIcosphere(5);
    const vertexBuffer = gl.createBuffer();
    const indexBuffer = gl.createBuffer();
    if (!vertexBuffer || !indexBuffer) throw new Error("Could not allocate the 3D orb mesh.");
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.positions, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
    gl.useProgram(program);
    const position = gl.getAttribLocation(program, "aPosition");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 0, 0);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.clearColor(1, 1, 1, 1);
    const uniforms = Object.fromEntries(
      ["uTime", "uBass", "uBassMotion", "uMid", "uHigh", "uRhythm", "uBeatScale", "uBeatPhase", "uRotation", "uScale", "uTouch", "uTilt", "uThemeMode", "uBackgroundDark"]
        .map((name) => [name, gl.getUniformLocation(program, name)]),
    );
    return { program, vertexBuffer, indexBuffer, indexCount: mesh.indexCount, uniforms };
  }

  async function enableDeviceTilt() {
    if (state.tiltListening || !window.DeviceOrientationEvent) return;
    try {
      if (typeof window.DeviceOrientationEvent.requestPermission === "function") {
        const permission = await window.DeviceOrientationEvent.requestPermission();
        if (permission !== "granted") return;
      }
      window.addEventListener("deviceorientation", (event) => {
        if (event.gamma === null || event.beta === null) return;
        if (!state.tiltBaseline) {
          state.tiltBaseline = { gamma: event.gamma, beta: event.beta };
          return;
        }
        state.tiltX = Math.max(-1, Math.min(1, (event.gamma - state.tiltBaseline.gamma) / 35));
        state.tiltY = Math.max(-1, Math.min(1, (event.beta - state.tiltBaseline.beta) / 35));
      }, { passive: true });
      state.tiltListening = true;
    } catch (error) {
      showToast(error instanceof Error ? `Could not enable device tilt: ${error.message}` : "Could not enable device tilt.", true);
    }
  }

  function updateTouch(event) {
    const bounds = canvas.getBoundingClientRect();
    state.touchX = event.clientX - bounds.left;
    state.touchY = event.clientY - bounds.top;
    state.touchStartedAt = performance.now();
  }

  canvas.addEventListener("pointerdown", (event) => {
    updateTouch(event);
    if (state.spatialEnabled) setSpatialPosition(event);
    enableDeviceTilt();
  });
  canvas.addEventListener("pointermove", (event) => {
    if (event.buttons) {
      updateTouch(event);
      if (state.spatialEnabled) setSpatialPosition(event);
    }
  });

  function drawOrb(time) {
    const { program, indexCount, uniforms } = state.orbRenderer;
    const width = canvas.width;
    const height = canvas.height;
    const aspect = width / height;
    const scaleY = 0.57 * Math.min(aspect, 1 / aspect);
    const age = state.touchStartedAt ? (performance.now() - state.touchStartedAt) / 1000 : 10;
    const touchStrength = Math.exp(-age * 2.2);
    const radiusPixels = Math.min(canvas.clientWidth, canvas.clientHeight) * 0.285;
    const rotationX = (reducedMotion ? 0 : time * 0.00012) + state.tiltY * 0.34;
    const rotationY = (reducedMotion ? 0 : time * 0.00008) + state.tiltX * 0.34;

    gl.useProgram(program);
    gl.uniform1f(uniforms.uTime, reducedMotion ? 0 : time * 0.001);
    gl.uniform1f(uniforms.uBass, state.audioBands.bass);
    gl.uniform1f(uniforms.uBassMotion, state.audioBands.bassMotion);
    gl.uniform1f(uniforms.uMid, state.audioBands.mids);
    gl.uniform1f(uniforms.uHigh, state.audioBands.highs);
    gl.uniform1f(uniforms.uRhythm, state.audioBands.rhythm);
    gl.uniform1f(uniforms.uBeatScale, state.beatMotion.coreScale);
    gl.uniform1f(uniforms.uBeatPhase, state.beatMotion.phase);
    const themeMode = document.body.classList.contains("blush-brass-theme") ? 5
      : document.body.classList.contains("midnight-mix-theme") ? 4
      : document.body.classList.contains("navy-coral-theme") ? 3
      : document.body.classList.contains("deep-sea-theme") ? 2
      : document.body.classList.contains("rose-ice-theme") ? 1 : 0;
    gl.uniform1f(uniforms.uThemeMode, themeMode);
    const darkBackground = document.body.classList.contains("black-background");
    gl.uniform1f(uniforms.uBackgroundDark, darkBackground ? 1 : 0);
    gl.clearColor(darkBackground ? 0 : 1, darkBackground ? 0 : 1, darkBackground ? 0 : 1, 1);
    gl.uniform2f(uniforms.uRotation, rotationX, rotationY);
    gl.uniform2f(uniforms.uScale, scaleY / aspect, scaleY);
    gl.uniform3f(
      uniforms.uTouch,
      (state.touchX - canvas.clientWidth * 0.5) / radiusPixels,
      (canvas.clientHeight * 0.5 - state.touchY) / radiusPixels,
      touchStrength,
    );
    gl.uniform2f(uniforms.uTilt, state.tiltX, state.tiltY);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_SHORT, 0);
  }

  function renderFrame(time) {
    resizeCanvas();
    captureBeatSample(time);
    updateBeatMotion(time);
    drawOrb(time);

    state.animationFrame = window.requestAnimationFrame(renderFrame);
  }

  function updateRange(range, value, maximum) {
    const percent = maximum > 0 ? Math.min(100, Math.max(0, (value / maximum) * 100)) : 0;
    range.style.setProperty("--range-progress", `${percent}%`);
  }

  function clearTracks() {
    state.trackLoadId += 1;
    state.metadataQueue.length = 0;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    tracks.splice(0, tracks.length);
    state.currentIndex = -1;
    loopMode = "off";
    updateLoopButton();
    setPlaying(false);
    renderTrackList();
    updateDisplayedTrackTitle();
    document.querySelector("#track-count").textContent = "0";
    document.querySelector("#duration-time").textContent = "0:00";
    document.querySelector("#elapsed-time").textContent = "0:00";
    document.querySelector("#clear-queue").disabled = true;
    document.querySelector("#queue-empty").classList.remove("hidden");
    document.querySelector("#drop-prompt").classList.remove("hidden");
    dropZone.classList.remove("has-track");
    seekBar.value = "0";
    updateRange(seekBar, 0, 1000);
    setTrackArtwork(null);

    for (const url of state.objectUrls) URL.revokeObjectURL(url);
    state.objectUrls.clear();
    showToast("Your collection is clear.");
  }

  reverbButton.addEventListener("click", toggleReverb);
  systemInputButton.title = "Share a tab or screen with audio. Keep sharing active while listening.";
  document.querySelector("#upload-drop").addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => addFiles(fileInput.files));
  document.querySelector("#clear-queue").addEventListener("click", clearTracks);
  playButton.addEventListener("click", togglePlayback);
  roomInputButton.addEventListener("click", () => toggleLiveInput("microphone"));
  systemInputButton.addEventListener("click", () => toggleLiveInput("system"));
  spatialButton.addEventListener("click", toggleSpatialAudio);
  document.querySelector("#previous-track").addEventListener("click", () => {
    if (audio.currentTime > 3) audio.currentTime = 0;
    else stepTrack(-1);
  });
  document.querySelector("#next-track").addEventListener("click", () => stepTrack(1));
  loopButton.addEventListener("click", () => {
    loopMode = loopMode === "off" ? "track" : loopMode === "track" ? "queue" : "off";
    updateLoopButton();
  });
  queueButton.addEventListener("click", () => {
    queueVisible = !queueVisible;
    updateQueueVisibility();
  });
  closeQueueButton.addEventListener("click", () => {
    queueVisible = false;
    updateQueueVisibility();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (queueVisible) {
      queueVisible = false;
      updateQueueVisibility();
    }
  });

  audio.addEventListener("play", () => {
    resetBeatTracking();
    setPlaying(true);
    renderTrackList();
  });
  audio.addEventListener("pause", () => {
    setPlaying(false);
    renderTrackList();
  });
  audio.addEventListener("timeupdate", () => {
    document.querySelector("#elapsed-time").textContent = formatTime(audio.currentTime);
    const progress = audio.duration ? (audio.currentTime / audio.duration) * 1000 : 0;
    seekBar.value = String(progress);
    updateRange(seekBar, progress, 1000);
  });
  audio.addEventListener("loadedmetadata", () => {
    document.querySelector("#duration-time").textContent = formatTime(audio.duration);
    const track = tracks[state.currentIndex];
    if (track) {
      track.duration = audio.duration;
      renderTrackList();
    }
  });
  audio.addEventListener("ended", async () => {
    if (loopMode === "track" && state.currentIndex >= 0) {
      audio.currentTime = 0;
      try {
        await audio.play();
      } catch (error) {
        setPlaying(false);
        showToast(playbackErrorMessage(error), true);
      }
    } else if (state.currentIndex < tracks.length - 1) {
      loadTrack(state.currentIndex + 1, true);
    } else if (loopMode === "queue" && tracks.length > 0) {
      loadTrack(0, true);
    } else {
      setPlaying(false);
    }
  });
  audio.addEventListener("error", () => {
    if (!audio.currentSrc) return;
    setPlaying(false);
    showToast(unsupportedAudioMessage(), true);
  });

  seekBar.addEventListener("input", () => {
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
    resetBeatTracking();
    audio.currentTime = (Number(seekBar.value) / 1000) * audio.duration;
    updateRange(seekBar, Number(seekBar.value), 1000);
  });
  volumeBar.addEventListener("input", () => {
    audio.volume = Number(volumeBar.value);
    updateRange(volumeBar, audio.volume, 1);
  });
  audio.volume = Number(volumeBar.value);
  updateLoopButton();
  updateQueueVisibility();

  [dropZone, document.querySelector("#upload-drop")].forEach((zone) => {
    zone.addEventListener("dragover", (event) => {
      event.preventDefault();
      zone.classList.add("drag-over");
    });
    zone.addEventListener("dragleave", (event) => {
      if (!zone.contains(event.relatedTarget)) zone.classList.remove("drag-over");
    });
    zone.addEventListener("drop", (event) => {
      event.preventDefault();
      zone.classList.remove("drag-over");
      addFiles(event.dataTransfer.files);
    });
  });
  window.addEventListener("dragover", (event) => event.preventDefault());
  window.addEventListener("drop", (event) => event.preventDefault());
  window.addEventListener("beforeunload", () => {
    stopLiveInput();
    for (const url of state.objectUrls) URL.revokeObjectURL(url);
    if (state.audioContext && state.audioContext.state !== "closed") state.audioContext.close();
    window.cancelAnimationFrame(state.animationFrame);
  });

  try {
    state.orbRenderer = setupOrbRenderer();
  } catch (error) {
    console.error("Could not initialize the 3D ferrofluid visualizer.", error);
    showToast(error instanceof Error ? error.message : "Could not initialize the 3D visualizer.", true);
    return;
  }

  renderFrame(0);
})();
