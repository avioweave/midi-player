import { resolvePlaybackAssignment } from './sample-bank.ts';
const MIN_ATTACK_SECONDS = 0.005;
const MIN_RELEASE_SECONDS = 0.03;
/**
 * Schedules every note in a `ParsedSong` against a real (or mocked)
 * `AudioContext`, starting at `startAt` (defaults to `audioContext.currentTime`).
 * Returns the list of resolved+scheduled voices. This is the function the
 * midi-forge integration test exercises end-to-end: parse -> resolve ->
 * actually build and start Web Audio nodes for every note, with no
 * exceptions and no silently-dropped notes.
 */
export function scheduleSong(audioContext, sampleBuffers, song, options = {}) {
    const trackSoundMap = options.trackSoundMap ?? {};
    const profile = options.profile ?? 'gm';
    const startAt = options.startAt ?? audioContext.currentTime;
    const voices = [];
    for (const event of song.events) {
        const assignment = resolvePlaybackAssignment(event, trackSoundMap, profile);
        const when = startAt + event.start;
        const stopAt = when + Math.max(0.04, event.duration);
        if (assignment.mode === 'silent') {
            voices.push({ event, startTime: when, stopTime: stopAt, assignment, source: null });
            continue;
        }
        const gainNode = audioContext.createGain();
        gainNode.connect(audioContext.destination);
        let source;
        if (assignment.mode === 'wave') {
            const oscillator = audioContext.createOscillator();
            oscillator.type = assignment.waveform;
            oscillator.frequency.setValueAtTime(assignment.frequencyHz, when);
            oscillator.connect(gainNode);
            source = oscillator;
        }
        else {
            const buffer = sampleBuffers[assignment.sampleId];
            if (!buffer) {
                // Sample not loaded (e.g. still fetching) — resolve as silent
                // rather than throwing, matching the original's "skip and keep
                // playing" behaviour when a sample hasn't finished loading yet.
                voices.push({ event, startTime: when, stopTime: stopAt, assignment: { mode: 'silent' }, source: null });
                continue;
            }
            const bufferSource = audioContext.createBufferSource();
            bufferSource.buffer = buffer;
            if (assignment.mode === 'sample') {
                bufferSource.playbackRate.value = assignment.playbackRate;
                if (assignment.loop) {
                    bufferSource.loop = true;
                    bufferSource.loopStart = 0;
                    bufferSource.loopEnd = Math.max(0.1, buffer.duration - 0.1);
                }
            }
            bufferSource.connect(gainNode);
            source = bufferSource;
        }
        const baseGain = assignment.baseGain;
        const velocityScale = Math.max(0.08, Math.min(1, event.velocity / 110));
        const volumeScale = Math.max(0, Math.min(1, event.channelVolume / 127));
        const dynamicGain = baseGain * velocityScale * volumeScale;
        const attack = MIN_ATTACK_SECONDS;
        const release = MIN_RELEASE_SECONDS;
        gainNode.gain.setValueAtTime(0.0001, when);
        gainNode.gain.linearRampToValueAtTime(dynamicGain, when + attack);
        gainNode.gain.setValueAtTime(dynamicGain, Math.max(when + attack, stopAt - release));
        gainNode.gain.exponentialRampToValueAtTime(0.0001, stopAt);
        source.start(when);
        source.stop(stopAt + 0.02);
        voices.push({ event, startTime: when, stopTime: stopAt, assignment, source });
    }
    return voices;
}
