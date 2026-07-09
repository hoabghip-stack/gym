/**
 * script.js — Main application bootstrap and UI event handlers
 * AI Gym Tracker | Depends on: all other modules
 */

(function (GymApp) {
    'use strict';

    // ─── Shortcuts ────────────────────────────────────────────────────────────────

    const { utils, timer, storage, charts, poseDetector, exerciseDetector } = GymApp;
    const $ = (id) => document.getElementById(id);
    const $$ = (sel) => document.querySelectorAll(sel);

    // ─── App State ────────────────────────────────────────────────────────────────

    const state = {
        cameraRunning: false,
        facing:        'user',
        poseReady:     false,
        settings:      {},
        currentSet:    1,
        workoutActive: false,
        workoutStarted: false,
        // Accumulators for current workout
        totalReps:     0,
        totalCalories: 0,
        // Last rep time (for RPM)
        repTimes:      [],
        // Edit session state
        editingId:     null,
    };

    // ─── Initialization ───────────────────────────────────────────────────────────

    function init() {
        state.settings = storage.loadSettings();
        applyTheme(state.settings);

        setupTabNav();
        setupCameraControls();
        setupExerciseSelector();
        setupTimerControls();
        setupHistoryTab();
        setupDashboardTab();
        setupSettingsTab();
        populateSettingsForm();

        // Timer callbacks
        timer.workout.onTick = (ms) => {
            updateWorkoutTimerDisplay(ms);
            updateCaloriesDisplay(ms);
        };
        timer.rest.onTick = (ms) => updateRestDisplay(ms);
        timer.rest.onComplete = () => {
            $('rest-panel').classList.remove('active');
            showToast('Rest complete! Get back to work! 💪', 'success');
        };

        // Sound / speech defaults
        timer.setSpeechEnabled(state.settings.speechEnabled);

        renderHistoryTable();

        console.log('[GymApp] Initialized.');
    }

    // ─── Tab Navigation ───────────────────────────────────────────────────────────

    function setupTabNav() {
        $$('.nav-tab').forEach(btn => {
            btn.addEventListener('click', () => {
                const target = btn.dataset.tab;
                $$('.nav-tab').forEach(b => b.classList.remove('active'));
                $$('.tab-section').forEach(s => s.classList.remove('active'));
                btn.classList.add('active');
                $(`tab-${target}`).classList.add('active');

                if (target === 'dashboard') renderDashboard();
                if (target === 'history')   renderHistoryTable();
            });
        });
    }

    // ─── Camera Controls ──────────────────────────────────────────────────────────

    function setupCameraControls() {
        $('btn-start-camera').addEventListener('click', startCamera);
        $('btn-stop-camera').addEventListener('click', stopCamera);
        $('btn-flip-camera').addEventListener('click', flipCamera);
    }

    async function startCamera() {
        const videoEl  = $('video-element');
        const canvasEl = $('canvas-overlay');

        setTrackingBadge('READY');
        $('btn-start-camera').disabled = true;
        $('btn-start-camera').innerHTML = '<span class="spinner"></span> Loading AI…';

        try {
            if (!state.poseReady) {
                await poseDetector.init(videoEl, canvasEl, onPoseResults);
                state.poseReady = true;
            }

            poseDetector.updateSettings({
                modelComplexity:        state.settings.modelComplexity,
                minDetectionConfidence: state.settings.minDetectionConfidence || 0.5,
                minTrackingConfidence:  state.settings.minTrackingConfidence  || 0.5,
            });

            await poseDetector.start(state.facing);
            state.cameraRunning = true;

            $('btn-start-camera').style.display = 'none';
            $('btn-stop-camera').style.display  = 'inline-flex';
            $('btn-flip-camera').style.display  = 'inline-flex';
            $('camera-placeholder').style.display = 'none';
            $('canvas-overlay').style.display    = 'block';
            $('camera-container').classList.add('detecting');

            // Auto-start workout timer
            if (!state.workoutStarted) {
                timer.workout.start();
                state.workoutStarted = true;
                $('btn-timer-start').classList.add('active');
            }

        } catch (err) {
            console.error('[Camera] Error:', err);
            showToast('Camera access denied or not available.', 'error');
            $('btn-start-camera').disabled = false;
            $('btn-start-camera').textContent = '📷 Start Camera';
        }
    }

    async function stopCamera() {
        await poseDetector.stop();
        state.cameraRunning = false;

        $('btn-start-camera').style.display = 'inline-flex';
        $('btn-start-camera').disabled      = false;
        $('btn-start-camera').textContent   = '📷 Start Camera';
        $('btn-stop-camera').style.display  = 'none';
        $('btn-flip-camera').style.display  = 'none';
        $('camera-placeholder').style.display = 'flex';
        $('canvas-overlay').style.display    = 'none';
        $('camera-container').classList.remove('detecting');

        setTrackingBadge('IDLE');
        setFPS(0);
    }

    async function flipCamera() {
        state.facing = state.facing === 'user' ? 'environment' : 'user';
        await poseDetector.start(state.facing);
    }

    // ─── Pose Results Handler ─────────────────────────────────────────────────────

    function onPoseResults({ landmarks, fps, state: trackState }) {
        setFPS(fps);
        setTrackingBadge(trackState);

        if (!landmarks) return;

        // Run exercise detection
        const result = exerciseDetector.detect(landmarks, state.settings);

        // Annotate angle on canvas
        if (result.angles._elbowLM && result.angles.elbow != null) {
            poseDetector.queueAngleAnnotation(result.angles._elbowLM, result.angles.elbow, '#00d4ff');
        }
        if (result.angles._kneeLM && result.angles.knee != null) {
            poseDetector.queueAngleAnnotation(result.angles._kneeLM, result.angles.knee, '#00ff88');
        }
        if (result.angles._hipLM && result.angles.body != null) {
            poseDetector.queueAngleAnnotation(result.angles._hipLM, result.angles.body, '#ffd700');
        }
        if (result.angles._hipLM && result.angles.torso != null) {
            poseDetector.queueAngleAnnotation(result.angles._hipLM, result.angles.torso, '#a855f7');
        }

        // Rep incremented?
        if (result.repIncremented) {
            onRepCounted(result.repCount);
        }

        // Update UI stats
        updateExerciseStats(result);
        updateFeedback(result.feedback);
    }

    // ─── Rep Handling ─────────────────────────────────────────────────────────────

    function onRepCounted(repCount) {
        const now = Date.now();
        state.repTimes.push(now);
        if (state.repTimes.length > 20) state.repTimes.shift();
        state.totalReps++;

        // Sound and speech
        if (state.settings.soundEnabled !== false) {
            timer.sounds.rep();
        }
        if (state.settings.speechEnabled !== false) {
            timer.speakNumber(repCount);
        }

        // Flash rep counter
        const repEl = $('stat-reps');
        if (repEl) {
            repEl.classList.add('rep-flash');
            setTimeout(() => repEl.classList.remove('rep-flash'), 400);
        }

        // Check set completion
        const repsPerSet = state.settings.repsPerSet || 10;
        if (repCount >= repsPerSet && exerciseDetector.currentExercise !== 'Plank') {
            onSetComplete();
        }
    }

    function onSetComplete() {
        if (state.settings.soundEnabled !== false) {
            timer.sounds.set();
        }
        timer.speakText(`Set ${exerciseDetector.setCount} complete! Rest now.`);
        showToast(`🎉 Set ${exerciseDetector.setCount} complete!`, 'success');
        exerciseDetector.nextSet();
        updateExerciseStats({ repCount: 0, state: 'UP', feedback: '' });
    }

    // ─── Exercise Selector ────────────────────────────────────────────────────────

    function setupExerciseSelector() {
        $$('.exercise-pill').forEach(btn => {
            btn.addEventListener('click', () => {
                $$('.exercise-pill').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                const name = btn.dataset.exercise;
                exerciseDetector.setExercise(name);
                updateExerciseStats({ repCount: 0, state: 'UP', feedback: '' });
                updateFeedback(`🏋️ Selected: ${name}. Start your reps!`);

                // Update UI labels for Plank (counts seconds, not reps)
                const repLabel = $('label-reps');
                if (repLabel) {
                    repLabel.textContent = name === 'Plank' ? 'SECONDS' : 'REPS';
                }
            });
        });
    }

    // ─── UI Stat Updates ──────────────────────────────────────────────────────────

    function updateExerciseStats(result) {
        if ($('stat-reps'))  $('stat-reps').textContent  = result.repCount ?? 0;
        if ($('stat-sets'))  $('stat-sets').textContent  = exerciseDetector.setCount || 1;
        if ($('stat-state')) $('stat-state').textContent = _stateLabel(result.state);
        if ($('stat-best'))  $('stat-best').textContent  = exerciseDetector.bestRecord || 0;
        if ($('stat-total')) $('stat-total').textContent = state.totalReps || 0;

        // Rep/min
        const elapsed = timer.workout.getElapsedSeconds();
        const rpm = utils.calcRepPerMinute(state.totalReps, elapsed);
        if ($('stat-rpm'))   $('stat-rpm').textContent   = rpm;
    }

    function updateWorkoutTimerDisplay(ms) {
        const el = $('timer-display');
        if (el) el.textContent = utils.formatTimeMs(ms);
        if ($('stat-time')) $('stat-time').textContent = utils.formatTime(Math.floor(ms / 1000));
    }

    function updateCaloriesDisplay(ms) {
        const exercise = exerciseDetector.currentExercise;
        const weight   = state.settings.bodyWeight || 70;
        const cal = utils.estimateCalories(exercise, Math.floor(ms / 1000), weight);
        if ($('stat-calories')) $('stat-calories').textContent = cal.toFixed(1);
        state.totalCalories = cal;
    }

    function updateRestDisplay(ms) {
        const el = $('rest-countdown-display');
        if (el) el.textContent = utils.formatTime(Math.ceil(ms / 1000));
    }

    function updateFeedback(text) {
        const el = $('ai-feedback-text');
        if (el && text) el.textContent = text;
    }

    function setFPS(fps) {
        const el = $('fps-display');
        if (el) {
            el.textContent = `${fps} FPS`;
            el.className   = 'fps-badge ' + (fps >= 25 ? 'good' : fps >= 15 ? 'warn' : 'bad');
        }
    }

    function setTrackingBadge(trackState) {
        const el = $('tracking-state');
        if (!el) return;
        const labels = {
            IDLE:       '⚫ Idle',
            READY:      '🟡 Ready',
            DETECTING:  '🟢 Detecting',
            LOST:       '🔴 Lost Tracking',
        };
        el.textContent = labels[trackState] || trackState;
        el.className   = `tracking-badge state-${trackState.toLowerCase()}`;
    }

    function _stateLabel(state) {
        const labels = {
            UP:      '⬆ UP',
            DOWN:    '⬇ DOWN',
            OPEN:    '⬡ OPEN',
            CLOSE:   '⬢ CLOSE',
            HOLDING: '⏱ HOLD',
            SAG:     '📐 SAG',
            HIGH:    '📐 HIGH',
            STAND:   '🧍 STAND',
            SQUAT:   '🏋 SQUAT',
            PLANK:   '🏊 PLANK',
            RISING:  '⬆ RISING',
        };
        return labels[state] || (state || '—');
    }

    // ─── Timer Controls ───────────────────────────────────────────────────────────

    function setupTimerControls() {
        $('btn-timer-start').addEventListener('click', () => {
            if (timer.workout.isRunning()) {
                timer.workout.pause();
                $('btn-timer-start').innerHTML = '<span class="btn-icon">▶</span> Resume';
                $('btn-timer-start').classList.remove('active');
            } else {
                timer.workout.start();
                $('btn-timer-start').innerHTML = '<span class="btn-icon">⏸</span> Pause';
                $('btn-timer-start').classList.add('active');
            }
        });

        $('btn-timer-reset').addEventListener('click', () => {
            timer.workout.reset();
            state.totalReps     = 0;
            state.totalCalories = 0;
            state.workoutStarted = false;
            exerciseDetector.reset();
            updateExerciseStats({ repCount: 0, state: 'UP', feedback: '' });
            $('btn-timer-start').innerHTML = '<span class="btn-icon">▶</span> Start';
            $('btn-timer-start').classList.remove('active');
        });

        // Rest buttons
        $$('.rest-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const secs = parseInt(btn.dataset.secs, 10);
                $('rest-panel').classList.add('active');
                timer.rest.start(secs);
                showToast(`💤 Rest: ${secs}s started`, 'info');
            });
        });

        $('btn-cancel-rest').addEventListener('click', () => {
            timer.rest.cancel();
            $('rest-panel').classList.remove('active');
        });
    }

    // ─── Workout Save ─────────────────────────────────────────────────────────────

    $('btn-save-workout') && $('btn-save-workout').addEventListener('click', saveCurrentWorkout);

    function saveCurrentWorkout() {
        const reps     = exerciseDetector.repCount + (exerciseDetector.setCount - 1) * (state.settings.repsPerSet || 10);
        const duration = timer.workout.getElapsedSeconds();
        const weight   = state.settings.bodyWeight || 70;
        const calories = utils.estimateCalories(exerciseDetector.currentExercise, duration, weight);

        storage.saveSession({
            exercise: exerciseDetector.currentExercise,
            reps:     state.totalReps,
            sets:     exerciseDetector.setCount,
            duration,
            calories,
        });

        if (state.settings.soundEnabled !== false) timer.sounds.workoutComplete();
        timer.speakText('Workout saved! Great job!');
        showToast('💾 Workout saved!', 'success');
        renderHistoryTable();

        // Reset
        timer.workout.reset();
        exerciseDetector.reset();
        state.totalReps     = 0;
        state.totalCalories = 0;
        state.workoutStarted = false;
        updateExerciseStats({ repCount: 0, state: 'UP', feedback: '' });
        $('btn-timer-start').innerHTML = '<span class="btn-icon">▶</span> Start';
        $('btn-timer-start').classList.remove('active');
    }

    // ─── History Tab ──────────────────────────────────────────────────────────────

    function setupHistoryTab() {
        $('btn-export-csv').addEventListener('click', () => storage.exportCSV());
        $('btn-export-pdf').addEventListener('click', () => storage.exportPDF());
        $('btn-clear-history').addEventListener('click', () => {
            if (confirm('Delete ALL workout history? This cannot be undone.')) {
                storage.clearAllSessions();
                renderHistoryTable();
                showToast('History cleared.', 'info');
            }
        });
    }

    function renderHistoryTable() {
        const tbody = $('history-tbody');
        if (!tbody) return;

        const sessions = storage.getAllSessions();
        $('history-count').textContent = `${sessions.length} session${sessions.length !== 1 ? 's' : ''}`;

        if (!sessions.length) {
            tbody.innerHTML = `<tr><td colspan="8" class="empty-state">
                <div class="empty-icon">🏋️</div>
                <p>No workouts recorded yet.<br>Complete a session and save it!</p>
            </td></tr>`;
            return;
        }

        tbody.innerHTML = sessions.map(s => `
            <tr data-id="${s.id}">
                <td>${s.date}</td>
                <td>${s.time}</td>
                <td><span class="exercise-badge ex-${s.exercise.toLowerCase().replace(/\s+/g,'-')}">${s.exercise}</span></td>
                <td class="num">${s.reps}</td>
                <td class="num">${s.sets}</td>
                <td>${utils.formatTime(s.duration)}</td>
                <td>${s.calories} kcal</td>
                <td>
                    <div class="action-btns">
                        <button class="btn-icon-sm btn-edit" onclick="GymApp.app.editSession('${s.id}')" title="Edit">✏️</button>
                        <button class="btn-icon-sm btn-delete" onclick="GymApp.app.deleteSession('${s.id}')" title="Delete">🗑️</button>
                    </div>
                </td>
            </tr>
        `).join('');
    }

    function editSession(id) {
        const sessions = storage.getAllSessions();
        const session  = sessions.find(s => s.id === id);
        if (!session) return;

        state.editingId = id;
        $('edit-reps').value     = session.reps;
        $('edit-sets').value     = session.sets;
        $('edit-calories').value = session.calories;
        $('edit-notes').value    = session.notes || '';
        $('edit-modal').classList.add('open');
    }

    function deleteSession(id) {
        if (!confirm('Delete this workout session?')) return;
        storage.deleteSession(id);
        renderHistoryTable();
        showToast('Session deleted.', 'info');
    }

    // Edit modal controls
    $('btn-save-edit') && $('btn-save-edit').addEventListener('click', () => {
        if (!state.editingId) return;
        storage.updateSession(state.editingId, {
            reps:     parseInt($('edit-reps').value, 10)     || 0,
            sets:     parseInt($('edit-sets').value, 10)     || 1,
            calories: parseFloat($('edit-calories').value)   || 0,
            notes:    $('edit-notes').value.trim(),
        });
        $('edit-modal').classList.remove('open');
        renderHistoryTable();
        showToast('Session updated.', 'success');
    });

    $('btn-cancel-edit') && $('btn-cancel-edit').addEventListener('click', () => {
        $('edit-modal').classList.remove('open');
    });

    $('edit-modal') && $('edit-modal').addEventListener('click', (e) => {
        if (e.target === $('edit-modal')) $('edit-modal').classList.remove('open');
    });

    // ─── Dashboard Tab ────────────────────────────────────────────────────────────

    function setupDashboardTab() {
        // Rendered on tab activation
    }

    function renderDashboard() {
        const stats = storage.getStats();
        $('dash-streak').textContent    = stats.streak;
        $('dash-sessions').textContent  = stats.totalSessions;
        $('dash-reps').textContent      = stats.totalReps;
        $('dash-calories').textContent  = stats.totalCalories;

        // PR display
        const prEl = $('dash-pr');
        if (prEl) {
            const prLines = Object.entries(stats.pr)
                .map(([ex, reps]) => `<span>${ex}: <strong>${reps}</strong></span>`);
            prEl.innerHTML = prLines.length ? prLines.join('') : '—';
        }

        charts.refreshAll();
    }

    // ─── Settings Tab ─────────────────────────────────────────────────────────────

    function setupSettingsTab() {
        $('settings-form').addEventListener('submit', (e) => {
            e.preventDefault();
            saveSettings();
        });

        // Theme toggle – use event delegation so both header + settings instances work
        document.body.addEventListener('click', (e) => {
            if (e.target.id === 'btn-theme-toggle') {
                state.settings.darkMode = !state.settings.darkMode;
                applyTheme(state.settings);
                storage.saveSettings(state.settings);
            }
        });

        // Accent color picker
        $('setting-accent').addEventListener('input', (e) => {
            state.settings.accentColor = e.target.value;
            applyAccentColor(e.target.value);
        });
    }

    function populateSettingsForm() {
        const s = state.settings;
        _setVal('setting-weight',        s.bodyWeight);
        _setVal('setting-sound',         s.soundEnabled,  'checked');
        _setVal('setting-speech',        s.speechEnabled, 'checked');
        _setVal('setting-reps-per-set',  s.repsPerSet);
        _setVal('setting-pushup-down',   s.pushupDownAngle);
        _setVal('setting-pushup-up',     s.pushupUpAngle);
        _setVal('setting-squat-down',    s.squatDownAngle);
        _setVal('setting-squat-up',      s.squatUpAngle);
        _setVal('setting-situp-up',      s.situpUpAngle);
        _setVal('setting-situp-down',    s.situpDownAngle);
        _setVal('setting-accent',        s.accentColor);
        _setVal('setting-complexity',    s.modelComplexity);
    }

    function saveSettings() {
        const s = state.settings;
        s.bodyWeight       = _getNum('setting-weight',       70);
        s.soundEnabled     = $('setting-sound')?.checked ?? true;
        s.speechEnabled    = $('setting-speech')?.checked ?? true;
        s.repsPerSet       = _getNum('setting-reps-per-set', 10);
        s.pushupDownAngle  = _getNum('setting-pushup-down',  90);
        s.pushupUpAngle    = _getNum('setting-pushup-up',    160);
        s.squatDownAngle   = _getNum('setting-squat-down',   100);
        s.squatUpAngle     = _getNum('setting-squat-up',     160);
        s.situpUpAngle     = _getNum('setting-situp-up',     60);
        s.situpDownAngle   = _getNum('setting-situp-down',   130);
        s.accentColor      = $('setting-accent')?.value || '#00d4ff';
        s.modelComplexity  = _getNum('setting-complexity',   1);

        storage.saveSettings(s);
        applyTheme(s);
        applyAccentColor(s.accentColor);
        timer.setSpeechEnabled(s.speechEnabled);

        showToast('⚙️ Settings saved!', 'success');
    }

    function applyTheme(settings) {
        document.documentElement.setAttribute(
            'data-theme',
            settings.darkMode === false ? 'light' : 'dark'
        );
        applyAccentColor(settings.accentColor || '#00d4ff');
    }

    function applyAccentColor(color) {
        document.documentElement.style.setProperty('--accent', color);
        // Derive a dimmer glow version
        document.documentElement.style.setProperty('--accent-glow', color + '40');
    }

    // ─── Toast Notifications ──────────────────────────────────────────────────────

    function showToast(message, type = 'info') {
        const container = $('toast-container');
        if (!container) return;

        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;
        toast.textContent = message;
        container.appendChild(toast);

        // Animate in
        requestAnimationFrame(() => toast.classList.add('visible'));

        // Auto-remove
        setTimeout(() => {
            toast.classList.remove('visible');
            setTimeout(() => toast.remove(), 400);
        }, 3000);
    }

    // ─── Helpers ──────────────────────────────────────────────────────────────────

    function _setVal(id, value, prop = 'value') {
        const el = $(id);
        if (!el) return;
        if (prop === 'checked') el.checked = !!value;
        else el.value = value ?? '';
    }

    function _getNum(id, defaultVal) {
        const el = $(id);
        if (!el) return defaultVal;
        const v = parseFloat(el.value);
        return isNaN(v) ? defaultVal : v;
    }

    // ─── Public API (for inline handlers in HTML) ─────────────────────────────────

    GymApp.app = {
        editSession,
        deleteSession,
        saveCurrentWorkout,
        showToast,
    };

    // ─── Boot ─────────────────────────────────────────────────────────────────────

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

})(window.GymApp = window.GymApp || {});
