/**
 * utils.js — Mathematical and utility helper functions
 * AI Gym Tracker | No dependencies
 */

(function (GymApp) {
    'use strict';

    // ─── Math Helpers ────────────────────────────────────────────────────────────

    /**
     * Calculate the angle at vertex B formed by points A-B-C (in degrees).
     * @param {{x:number,y:number}} a
     * @param {{x:number,y:number}} b  — vertex
     * @param {{x:number,y:number}} c
     * @returns {number} angle in degrees [0, 180]
     */
    function calculateAngle(a, b, c) {
        const radians =
            Math.atan2(c.y - b.y, c.x - b.x) -
            Math.atan2(a.y - b.y, a.x - b.x);
        let angle = Math.abs(radians * (180.0 / Math.PI));
        if (angle > 180.0) angle = 360 - angle;
        return angle;
    }

    /**
     * Euclidean distance between two 2-D points.
     */
    function calculateDistance(a, b) {
        return Math.sqrt(Math.pow(b.x - a.x, 2) + Math.pow(b.y - a.y, 2));
    }

    /** Clamp v to [min, max]. */
    function clamp(v, min, max) {
        return Math.min(Math.max(v, min), max);
    }

    // ─── Time Formatters ─────────────────────────────────────────────────────────

    /**
     * Format total seconds → "MM:SS"
     */
    function formatTime(totalSeconds) {
        const s = Math.max(0, Math.floor(totalSeconds));
        const m = Math.floor(s / 60);
        return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    }

    /**
     * Format milliseconds → "MM:SS"
     */
    function formatTimeMs(ms) {
        return formatTime(Math.floor(ms / 1000));
    }

    // ─── ID / Misc ────────────────────────────────────────────────────────────────

    function generateId() {
        return Date.now().toString(36) + Math.random().toString(36).slice(2);
    }

    function debounce(fn, ms) {
        let t;
        return function (...args) {
            clearTimeout(t);
            t = setTimeout(() => fn.apply(this, args), ms);
        };
    }

    // ─── MediaPipe Helpers ────────────────────────────────────────────────────────

    /**
     * Safely get a landmark by index.
     * @param {Array} landmarks
     * @param {number} index
     * @returns {Object|null}
     */
    function getLandmark(landmarks, index) {
        return (landmarks && landmarks[index]) ? landmarks[index] : null;
    }

    /**
     * Check that a landmark exists and meets the visibility threshold.
     */
    function isVisible(lm, threshold = 0.4) {
        return lm != null && (lm.visibility === undefined || lm.visibility > threshold);
    }

    // ─── Fitness Helpers ──────────────────────────────────────────────────────────

    /**
     * Estimate calories burned using MET values.
     * calories = MET × weight(kg) × time(hours)
     *
     * @param {string} exerciseName
     * @param {number} durationSeconds
     * @param {number} [weightKg=70]
     * @returns {number}
     */
    function estimateCalories(exerciseName, durationSeconds, weightKg = 70) {
        const MET = {
            'Push-up':      3.8,
            'Squat':        5.0,
            'Sit-up':       3.8,
            'Jumping Jack': 8.0,
            'Burpee':      10.0,
            'Plank':        3.5,
        };
        const met = MET[exerciseName] || 5.0;
        const hours = durationSeconds / 3600;
        return parseFloat((met * weightKg * hours).toFixed(2));
    }

    /**
     * Estimate rep speed (reps per minute).
     */
    function calcRepPerMinute(reps, elapsedSeconds) {
        if (elapsedSeconds < 1) return 0;
        return parseFloat(((reps / elapsedSeconds) * 60).toFixed(1));
    }

    // ─── Date Helpers ─────────────────────────────────────────────────────────────

    function getDateString(date = new Date()) {
        return date.toISOString().split('T')[0]; // YYYY-MM-DD
    }

    function getTimeString(date = new Date()) {
        return date.toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
        });
    }

    /**
     * Get an array of the last N date strings (YYYY-MM-DD), oldest first.
     */
    function getLastNDates(n) {
        const dates = [];
        for (let i = n - 1; i >= 0; i--) {
            const d = new Date();
            d.setDate(d.getDate() - i);
            dates.push(getDateString(d));
        }
        return dates;
    }

    // ─── Number Formatter ─────────────────────────────────────────────────────────

    function numberToWords(n) {
        const words = [
            '', 'One', 'Two', 'Three', 'Four', 'Five',
            'Six', 'Seven', 'Eight', 'Nine', 'Ten',
            'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen',
            'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty',
        ];
        return n <= 20 ? (words[n] || String(n)) : String(n);
    }

    // ─── Export ───────────────────────────────────────────────────────────────────

    GymApp.utils = {
        calculateAngle,
        calculateDistance,
        clamp,
        formatTime,
        formatTimeMs,
        generateId,
        debounce,
        getLandmark,
        isVisible,
        estimateCalories,
        calcRepPerMinute,
        getDateString,
        getTimeString,
        getLastNDates,
        numberToWords,
    };

})(window.GymApp = window.GymApp || {});
