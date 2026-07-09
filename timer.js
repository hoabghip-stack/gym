/**
 * timer.js — Workout timer, rest countdown, audio cues, and speech synthesis
 * AI Gym Tracker | Depends on: utils.js
 */

(function (GymApp) {
    'use strict';

    const { formatTime } = GymApp.utils;

    // ─── Audio Context ────────────────────────────────────────────────────────────

    let audioCtx = null;

    function getAudioCtx() {
        if (!audioCtx) {
            audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        }
        // Resume if suspended (browser autoplay policy)
        if (audioCtx.state === 'suspended') audioCtx.resume();
        return audioCtx;
    }

    /**
     * Play a sine-wave beep.
     * @param {number} freq      Hz
     * @param {number} duration  seconds
     * @param {number} gain      0-1
     * @param {number} [delay=0] seconds from now
     * @param {string} [type='sine'] oscillator type
     */
    function playTone(freq, duration, gain = 0.4, delay = 0, type = 'sine') {
        try {
            const ctx = getAudioCtx();
            const osc = ctx.createOscillator();
            const gainNode = ctx.createGain();

            osc.connect(gainNode);
            gainNode.connect(ctx.destination);

            osc.type = type;
            osc.frequency.setValueAtTime(freq, ctx.currentTime + delay);

            gainNode.gain.setValueAtTime(0, ctx.currentTime + delay);
            gainNode.gain.linearRampToValueAtTime(gain, ctx.currentTime + delay + 0.01);
            gainNode.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + duration);

            osc.start(ctx.currentTime + delay);
            osc.stop(ctx.currentTime + delay + duration + 0.05);
        } catch (e) {
            console.warn('[Timer] Audio error:', e);
        }
    }

    /**
     * Pre-defined sound effects.
     */
    const SoundEffects = {
        /**  Short high beep — rep completed */
        rep() {
            playTone(880, 0.08, 0.35, 0, 'sine');
        },

        /**  Two-tone ascending — set completed */
        set() {
            playTone(700, 0.15, 0.4, 0.00, 'sine');
            playTone(1050, 0.20, 0.4, 0.18, 'sine');
        },

        /**  Triumphant 3-note chime — workout complete */
        workoutComplete() {
            playTone(523, 0.15, 0.4, 0.00, 'sine'); // C5
            playTone(659, 0.15, 0.4, 0.18, 'sine'); // E5
            playTone(784, 0.30, 0.4, 0.36, 'sine'); // G5
        },

        /**  Soft tick — countdown */
        tick() {
            playTone(440, 0.05, 0.25, 0, 'triangle');
        },

        /**  Alert — rest over */
        restDone() {
            for (let i = 0; i < 3; i++) {
                playTone(880, 0.08, 0.5, i * 0.15, 'square');
            }
        },

        /**  Warning beep — 3 seconds left in countdown */
        countdownWarning() {
            playTone(660, 0.1, 0.4, 0, 'sine');
        },
    };

    // ─── Speech Synthesis ─────────────────────────────────────────────────────────

    let speechEnabled = true;

    function speakNumber(n) {
        if (!speechEnabled) return;
        if (!window.speechSynthesis) return;
        const words = GymApp.utils.numberToWords(n);
        const utt = new SpeechSynthesisUtterance(words);
        utt.rate = 1.2;
        utt.pitch = 1.0;
        utt.volume = 0.9;
        window.speechSynthesis.cancel(); // Don't stack utterances
        window.speechSynthesis.speak(utt);
    }

    function speakText(text) {
        if (!speechEnabled) return;
        if (!window.speechSynthesis) return;
        const utt = new SpeechSynthesisUtterance(text);
        utt.rate = 1.1;
        utt.pitch = 1.0;
        utt.volume = 0.85;
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utt);
    }

    // ─── Workout Timer ────────────────────────────────────────────────────────────

    const WorkoutTimer = {
        _elapsed: 0,         // ms accumulated before last start
        _startTs: null,      // Date.now() when last started
        _rafId: null,        // requestAnimationFrame id
        _running: false,

        /** Callbacks — set by script.js */
        onTick: null,        // (elapsedMs) => void

        /** Start (or resume) the stopwatch. */
        start() {
            if (this._running) return;
            this._startTs = Date.now();
            this._running = true;
            this._tick();
        },

        /** Pause the stopwatch. */
        pause() {
            if (!this._running) return;
            this._elapsed += Date.now() - this._startTs;
            this._running = false;
            cancelAnimationFrame(this._rafId);
        },

        /** Reset the stopwatch to zero. */
        reset() {
            this.pause();
            this._elapsed = 0;
            this._startTs = null;
            if (this.onTick) this.onTick(0);
        },

        /** Total elapsed milliseconds. */
        getElapsedMs() {
            if (!this._running) return this._elapsed;
            return this._elapsed + (Date.now() - this._startTs);
        },

        /** Total elapsed seconds. */
        getElapsedSeconds() {
            return Math.floor(this.getElapsedMs() / 1000);
        },

        isRunning() { return this._running; },

        _tick() {
            if (!this._running) return;
            if (this.onTick) this.onTick(this.getElapsedMs());
            this._rafId = requestAnimationFrame(() => this._tick());
        },
    };

    // ─── Rest Countdown Timer ─────────────────────────────────────────────────────

    const RestTimer = {
        _totalMs: 0,
        _remainMs: 0,
        _startTs: null,
        _rafId: null,
        _running: false,

        /** Callbacks */
        onTick: null,       // (remainMs) => void
        onComplete: null,   // () => void

        /**
         * Start a countdown from `seconds` seconds.
         * @param {number} seconds
         */
        start(seconds) {
            this.cancel();
            this._totalMs = seconds * 1000;
            this._remainMs = this._totalMs;
            this._startTs = Date.now();
            this._running = true;
            this._tick();
        },

        /** Cancel (stop without completion). */
        cancel() {
            this._running = false;
            cancelAnimationFrame(this._rafId);
        },

        /** Remaining milliseconds. */
        getRemainMs() {
            if (!this._running) return this._remainMs;
            return Math.max(0, this._totalMs - (Date.now() - this._startTs));
        },

        isRunning() { return this._running; },

        _tick() {
            if (!this._running) return;

            const remain = this.getRemainMs();
            if (this.onTick) this.onTick(remain);

            // Play warning ticks for the last 3 seconds
            const remainSec = Math.ceil(remain / 1000);
            if (remainSec <= 3 && remainSec > 0) {
                SoundEffects.countdownWarning();
            }

            if (remain <= 0) {
                this._running = false;
                this._remainMs = 0;
                SoundEffects.restDone();
                speakText('Rest over! Get ready!');
                if (this.onComplete) this.onComplete();
                return;
            }

            this._rafId = requestAnimationFrame(() => this._tick());
        },
    };

    // ─── Export ───────────────────────────────────────────────────────────────────

    GymApp.timer = {
        workout: WorkoutTimer,
        rest: RestTimer,
        sounds: SoundEffects,
        speakNumber,
        speakText,
        setSpeechEnabled(v) { speechEnabled = !!v; },
    };

})(window.GymApp = window.GymApp || {});
