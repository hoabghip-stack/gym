/**
 * storage.js — LocalStorage CRUD + CSV/PDF export
 * AI Gym Tracker | Depends on: utils.js
 */

(function (GymApp) {
    'use strict';

    const { generateId, getDateString, getTimeString } = GymApp.utils;

    const STORAGE_KEY = 'gymtracker_sessions';
    const SETTINGS_KEY = 'gymtracker_settings';

    // ─── Session Schema ──────────────────────────────────────────────────────────
    // {
    //   id:         string   (unique)
    //   date:       string   (YYYY-MM-DD)
    //   time:       string   (HH:MM)
    //   exercise:   string
    //   reps:       number
    //   sets:       number
    //   duration:   number   (seconds)
    //   calories:   number
    //   notes:      string
    // }

    // ─── CRUD ─────────────────────────────────────────────────────────────────────

    function getAllSessions() {
        try {
            return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
        } catch {
            return [];
        }
    }

    function saveSession(sessionData) {
        const sessions = getAllSessions();
        const now = new Date();
        const session = {
            id:       generateId(),
            date:     getDateString(now),
            time:     getTimeString(now),
            exercise: sessionData.exercise || 'Unknown',
            reps:     sessionData.reps     || 0,
            sets:     sessionData.sets     || 1,
            duration: sessionData.duration || 0,
            calories: sessionData.calories || 0,
            notes:    sessionData.notes    || '',
        };
        sessions.unshift(session); // Newest first
        _persist(sessions);
        return session;
    }

    function updateSession(id, updates) {
        const sessions = getAllSessions();
        const idx = sessions.findIndex(s => s.id === id);
        if (idx === -1) return false;
        sessions[idx] = { ...sessions[idx], ...updates };
        _persist(sessions);
        return true;
    }

    function deleteSession(id) {
        const sessions = getAllSessions().filter(s => s.id !== id);
        _persist(sessions);
    }

    function clearAllSessions() {
        _persist([]);
    }

    function _persist(sessions) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
    }

    // ─── Aggregated Statistics ────────────────────────────────────────────────────

    function getStats() {
        const sessions = getAllSessions();
        if (!sessions.length) {
            return {
                totalSessions: 0,
                totalReps: 0,
                totalCalories: 0,
                totalDuration: 0,
                streak: 0,
                pr: {},
            };
        }

        const totalReps      = sessions.reduce((a, s) => a + s.reps, 0);
        const totalCalories  = sessions.reduce((a, s) => a + s.calories, 0);
        const totalDuration  = sessions.reduce((a, s) => a + s.duration, 0);

        // PR — best single-session rep count per exercise
        const pr = {};
        sessions.forEach(s => {
            if (!pr[s.exercise] || s.reps > pr[s.exercise]) {
                pr[s.exercise] = s.reps;
            }
        });

        // Streak — consecutive days with at least one session
        const uniqueDates = [...new Set(sessions.map(s => s.date))].sort().reverse();
        let streak = 0;
        const today = getDateString();
        let cursor = new Date(today);

        for (const d of uniqueDates) {
            const cursorStr = getDateString(cursor);
            if (d === cursorStr) {
                streak++;
                cursor.setDate(cursor.getDate() - 1);
            } else if (d < cursorStr) {
                break;
            }
        }

        return {
            totalSessions: sessions.length,
            totalReps,
            totalCalories: parseFloat(totalCalories.toFixed(1)),
            totalDuration,
            streak,
            pr,
        };
    }

    /**
     * Get daily rep totals for the last N days.
     * @returns {{ labels: string[], data: number[] }}
     */
    function getRepsByDay(days = 7) {
        const dates = GymApp.utils.getLastNDates(days);
        const sessions = getAllSessions();
        const map = {};
        sessions.forEach(s => { map[s.date] = (map[s.date] || 0) + s.reps; });
        return {
            labels: dates.map(d => {
                const dt = new Date(d + 'T00:00:00');
                return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
            }),
            data: dates.map(d => map[d] || 0),
        };
    }

    /**
     * Get daily calorie totals for the last N days.
     */
    function getCaloriesByDay(days = 7) {
        const dates = GymApp.utils.getLastNDates(days);
        const sessions = getAllSessions();
        const map = {};
        sessions.forEach(s => { map[s.date] = (map[s.date] || 0) + s.calories; });
        return {
            labels: dates.map(d => {
                const dt = new Date(d + 'T00:00:00');
                return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
            }),
            data: dates.map(d => parseFloat((map[d] || 0).toFixed(1))),
        };
    }

    /**
     * Get daily workout minutes for the last N days.
     */
    function getWorkoutTimeByDay(days = 7) {
        const dates = GymApp.utils.getLastNDates(days);
        const sessions = getAllSessions();
        const map = {};
        sessions.forEach(s => { map[s.date] = (map[s.date] || 0) + s.duration; });
        return {
            labels: dates.map(d => {
                const dt = new Date(d + 'T00:00:00');
                return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
            }),
            data: dates.map(d => Math.round((map[d] || 0) / 60)),
        };
    }

    // ─── Settings ─────────────────────────────────────────────────────────────────

    const DEFAULT_SETTINGS = {
        bodyWeight:           70,
        soundEnabled:         true,
        speechEnabled:        true,
        darkMode:             true,
        accentColor:          '#00d4ff',
        pushupDownAngle:      90,
        pushupUpAngle:        160,
        squatDownAngle:       100,
        squatUpAngle:         160,
        situpUpAngle:         60,
        situpDownAngle:       130,
        repsPerSet:           10,
        modelComplexity:      1,
    };

    function loadSettings() {
        try {
            const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
            return { ...DEFAULT_SETTINGS, ...saved };
        } catch {
            return { ...DEFAULT_SETTINGS };
        }
    }

    function saveSettings(settings) {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    }

    // ─── CSV Export ───────────────────────────────────────────────────────────────

    function exportCSV() {
        const sessions = getAllSessions();
        const headers = ['ID', 'Date', 'Time', 'Exercise', 'Reps', 'Sets', 'Duration (s)', 'Calories', 'Notes'];
        const rows = sessions.map(s => [
            s.id, s.date, s.time, s.exercise,
            s.reps, s.sets, s.duration, s.calories, `"${(s.notes || '').replace(/"/g, '""')}"`
        ]);
        const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
        _downloadBlob(csv, 'workout-history.csv', 'text/csv;charset=utf-8;');
    }

    // ─── PDF Export ───────────────────────────────────────────────────────────────

    function exportPDF() {
        if (typeof window.jspdf === 'undefined' && typeof window.jsPDF === 'undefined') {
            alert('PDF library not loaded. Please check your internet connection.');
            return;
        }

        const { jsPDF } = window.jspdf || window;
        const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

        // Header
        doc.setFillColor(15, 15, 26);
        doc.rect(0, 0, 297, 297, 'F');

        doc.setTextColor(0, 212, 255);
        doc.setFontSize(20);
        doc.text('AI GYM TRACKER — Workout History', 148, 18, { align: 'center' });

        doc.setTextColor(180, 180, 200);
        doc.setFontSize(10);
        doc.text(`Exported on ${new Date().toLocaleDateString()}`, 148, 26, { align: 'center' });

        // Table
        const sessions = getAllSessions();
        const tableData = sessions.map(s => [
            s.date, s.time, s.exercise,
            String(s.reps), String(s.sets),
            GymApp.utils.formatTime(s.duration),
            `${s.calories} kcal`,
            s.notes || '—'
        ]);

        doc.autoTable({
            startY: 32,
            head: [['Date', 'Time', 'Exercise', 'Reps', 'Sets', 'Duration', 'Calories', 'Notes']],
            body: tableData,
            theme: 'grid',
            headStyles: {
                fillColor: [0, 100, 150],
                textColor: [0, 220, 255],
                fontStyle: 'bold',
                fontSize: 9,
            },
            bodyStyles: {
                fillColor: [20, 20, 40],
                textColor: [200, 200, 220],
                fontSize: 8,
            },
            alternateRowStyles: { fillColor: [25, 25, 50] },
            margin: { left: 10, right: 10 },
        });

        // Stats summary
        const stats = getStats();
        const finalY = doc.lastAutoTable.finalY + 8;
        doc.setTextColor(0, 212, 255);
        doc.setFontSize(10);
        doc.text(
            `Total: ${stats.totalSessions} sessions | ${stats.totalReps} reps | ${stats.totalCalories} kcal | Streak: ${stats.streak} days`,
            148, finalY, { align: 'center' }
        );

        doc.save('workout-history.pdf');
    }

    // ─── Helpers ──────────────────────────────────────────────────────────────────

    function _downloadBlob(content, filename, mimeType) {
        const blob = new Blob(['\uFEFF' + content], { type: mimeType });
        const url  = URL.createObjectURL(blob);
        const a    = document.createElement('a');
        a.href     = url;
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    // ─── Export ───────────────────────────────────────────────────────────────────

    GymApp.storage = {
        getAllSessions,
        saveSession,
        updateSession,
        deleteSession,
        clearAllSessions,
        getStats,
        getRepsByDay,
        getCaloriesByDay,
        getWorkoutTimeByDay,
        loadSettings,
        saveSettings,
        exportCSV,
        exportPDF,
    };

})(window.GymApp = window.GymApp || {});
