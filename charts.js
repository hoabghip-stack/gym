/**
 * charts.js — Chart.js dashboard wrappers
 * AI Gym Tracker | Depends on: utils.js, storage.js
 */

(function (GymApp) {
    'use strict';

    // Chart.js defaults for dark theme
    Chart.defaults.color           = '#a0a8c0';
    Chart.defaults.borderColor     = 'rgba(255,255,255,0.06)';
    Chart.defaults.font.family     = "'Inter', sans-serif";
    Chart.defaults.font.size       = 12;

    // ─── Shared Style Helpers ─────────────────────────────────────────────────────

    const NEON   = '#00d4ff';
    const GREEN  = '#00ff88';
    const PURPLE = '#a855f7';
    const ORANGE = '#f97316';

    function neonGradient(ctx, canvas, color) {
        const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
        grad.addColorStop(0, color + 'cc');
        grad.addColorStop(1, color + '11');
        return grad;
    }

    const baseChartOptions = (yLabel = '') => ({
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
            legend: { display: false },
            tooltip: {
                backgroundColor: 'rgba(10,10,30,0.92)',
                borderColor: NEON + '55',
                borderWidth: 1,
                titleColor: NEON,
                bodyColor: '#c8cfe0',
                padding: 10,
            },
        },
        scales: {
            x: {
                grid:  { color: 'rgba(255,255,255,0.04)' },
                ticks: { color: '#6b7494' },
            },
            y: {
                grid:  { color: 'rgba(255,255,255,0.04)' },
                ticks: { color: '#6b7494' },
                title: {
                    display: !!yLabel,
                    text:    yLabel,
                    color:   '#6b7494',
                },
                beginAtZero: true,
            },
        },
        animation: { duration: 600, easing: 'easeInOutQuart' },
    });

    // ─── Chart Instances ─────────────────────────────────────────────────────────

    const charts = {};

    // ─── Render Functions ─────────────────────────────────────────────────────────

    /** Bar chart — Reps per day (last 7 days). */
    function renderRepsChart(canvasId) {
        const canvas = document.getElementById(canvasId);
        if (!canvas) return;
        if (charts[canvasId]) charts[canvasId].destroy();

        const { labels, data } = GymApp.storage.getRepsByDay(7);
        const ctx = canvas.getContext('2d');

        charts[canvasId] = new Chart(ctx, {
            type: 'bar',
            data: {
                labels,
                datasets: [{
                    label:           'Reps',
                    data,
                    backgroundColor: neonGradient(ctx, canvas, NEON),
                    borderColor:     NEON,
                    borderWidth:     2,
                    borderRadius:    6,
                    borderSkipped:   false,
                }],
            },
            options: {
                ...baseChartOptions('Reps'),
                plugins: {
                    ...baseChartOptions().plugins,
                    legend: { display: false },
                },
            },
        });
    }

    /** Area chart — Calories per day (last 7 days). */
    function renderCaloriesChart(canvasId) {
        const canvas = document.getElementById(canvasId);
        if (!canvas) return;
        if (charts[canvasId]) charts[canvasId].destroy();

        const { labels, data } = GymApp.storage.getCaloriesByDay(7);
        const ctx = canvas.getContext('2d');

        charts[canvasId] = new Chart(ctx, {
            type: 'line',
            data: {
                labels,
                datasets: [{
                    label:           'Calories (kcal)',
                    data,
                    fill:            true,
                    backgroundColor: neonGradient(ctx, canvas, ORANGE),
                    borderColor:     ORANGE,
                    borderWidth:     2.5,
                    pointBackgroundColor: ORANGE,
                    pointRadius:     4,
                    pointHoverRadius: 7,
                    tension:         0.4,
                }],
            },
            options: baseChartOptions('kcal'),
        });
    }

    /** Line chart — Workout minutes per day (last 7 days). */
    function renderWorkoutTimeChart(canvasId) {
        const canvas = document.getElementById(canvasId);
        if (!canvas) return;
        if (charts[canvasId]) charts[canvasId].destroy();

        const { labels, data } = GymApp.storage.getWorkoutTimeByDay(7);
        const ctx = canvas.getContext('2d');

        charts[canvasId] = new Chart(ctx, {
            type: 'line',
            data: {
                labels,
                datasets: [{
                    label:           'Duration (min)',
                    data,
                    fill:            true,
                    backgroundColor: neonGradient(ctx, canvas, GREEN),
                    borderColor:     GREEN,
                    borderWidth:     2.5,
                    pointBackgroundColor: GREEN,
                    pointRadius:     4,
                    pointHoverRadius: 7,
                    tension:         0.4,
                }],
            },
            options: baseChartOptions('Minutes'),
        });
    }

    /** Doughnut chart — Exercise distribution. */
    function renderExerciseDistChart(canvasId) {
        const canvas = document.getElementById(canvasId);
        if (!canvas) return;
        if (charts[canvasId]) charts[canvasId].destroy();

        const sessions = GymApp.storage.getAllSessions();
        const dist = {};
        sessions.forEach(s => { dist[s.exercise] = (dist[s.exercise] || 0) + 1; });

        const exerciseColors = {
            'Push-up':      '#00d4ff',
            'Squat':        '#00ff88',
            'Sit-up':       '#a855f7',
            'Jumping Jack': '#f97316',
            'Burpee':       '#f43f5e',
            'Plank':        '#ffd700',
        };

        const labels = Object.keys(dist);
        const data   = Object.values(dist);
        const colors = labels.map(l => exerciseColors[l] || NEON);
        const ctx    = canvas.getContext('2d');

        charts[canvasId] = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels,
                datasets: [{
                    data,
                    backgroundColor: colors.map(c => c + 'bb'),
                    borderColor:     colors,
                    borderWidth:     2,
                    hoverOffset:     8,
                }],
            },
            options: {
                responsive:          true,
                maintainAspectRatio: false,
                cutout:              '65%',
                plugins: {
                    legend: {
                        display:  true,
                        position: 'bottom',
                        labels: {
                            color:     '#a0a8c0',
                            padding:   12,
                            boxWidth:  12,
                            font:      { size: 11 },
                        },
                    },
                    tooltip: {
                        backgroundColor: 'rgba(10,10,30,0.92)',
                        borderColor:     NEON + '55',
                        borderWidth:     1,
                        titleColor:      NEON,
                        bodyColor:       '#c8cfe0',
                    },
                },
                animation: { duration: 800 },
            },
        });
    }

    /** Refresh all charts (call after new data is saved). */
    function refreshAll() {
        renderRepsChart('chart-reps');
        renderCaloriesChart('chart-calories');
        renderWorkoutTimeChart('chart-time');
        renderExerciseDistChart('chart-dist');
    }

    // ─── Export ───────────────────────────────────────────────────────────────────

    GymApp.charts = {
        renderRepsChart,
        renderCaloriesChart,
        renderWorkoutTimeChart,
        renderExerciseDistChart,
        refreshAll,
    };

})(window.GymApp = window.GymApp || {});
