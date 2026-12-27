# Fart Synth

A playable, sample-free fart synthesizer for phones and desktops. Every take is simulated live: gas pressure builds and catches, soft tissue flutters, sticky liquid stretches and pops, and the seat and room color the sound. No microphone or external services. It installs to your home screen and works offline after the first visit.

**Play:** start with Natural for a short push that trails off, or tap one of the 12 other presets. Hold the green button to play manually. Drag up to push harder, right to clench, or hold the pink Clench button with another finger. Release to refill. Auto play uses the duration slider.

**Watch the anatomy:** the side cutaway is always visible. Watch the gas pocket empty, the rectum expand, the two-mass sphincter open and the cheeks flutter. The green trace and amber bars below show the live waveform and spectrum. Replay also plays back the recorded anatomy motion.

**Shape the sound:** adjust pressure, wetness, tightness and duration directly. Advanced adds controls like thickness, sputter and solid mass. The gear opens sound quality, seat, muffling, room and listener settings.

**Keep a take:** Replay plays the last performance exactly; Save WAV shares or downloads up to 30 seconds of stereo audio. A new performance replaces the last take.

**Keyboard:** hold Space and use the arrow keys to change pressure and clench. Use 1–9 for the first nine pads, R to randomize or E to export.

**Add to Home Screen**
- iPhone/iPad (Safari): Share button → *Add to Home Screen* → Add.
- Android (Chrome): ⋮ menu → *Install app* (or *Add to Home screen*) → Install.

**Sound on iPhone:** sound starts on your first tap. On iOS 17 and later the app plays even with the silent switch on; on older iOS, turn the silent switch off if you hear nothing.

Plain static files (HTML, CSS, JS). Serve the folder over HTTPS or localhost (e.g. `python -m http.server 8080`) for offline caching. All paths are relative. Run `node --test` to check the audio engine. When shipping new assets, change the cache version in `sw.js`.

Jersey 10 and Space Grotesk are bundled under the SIL Open Font License; see `art/*-LICENSE.txt`.
