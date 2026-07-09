/**
 * exercise.js — Exercise detection algorithms using MediaPipe pose landmarks
 * Exercises: Push-up | Squat | Sit-up | Jumping Jack | Burpee | Plank
 * AI Gym Tracker | Depends on: utils.js
 */

(function (GymApp) {
    'use strict';

    const { calculateAngle, calculateDistance, isVisible } = GymApp.utils;

    // ─── Landmark Index Constants ─────────────────────────────────────────────────

    const LM = {
        NOSE:           0,
        LEFT_SHOULDER: 11, RIGHT_SHOULDER: 12,
        LEFT_ELBOW:    13, RIGHT_ELBOW:    14,
        LEFT_WRIST:    15, RIGHT_WRIST:    16,
        LEFT_HIP:      23, RIGHT_HIP:      24,
        LEFT_KNEE:     25, RIGHT_KNEE:     26,
        LEFT_ANKLE:    27, RIGHT_ANKLE:    28,
        LEFT_HEEL:     29, RIGHT_HEEL:     30,
        LEFT_FOOT:     31, RIGHT_FOOT:     32,
    };

    // ─── ExerciseDetector Class ───────────────────────────────────────────────────

    class ExerciseDetector {
        constructor() {
            this.currentExercise  = 'Push-up';
            this.state            = 'UP';
            this.repCount         = 0;
            this.setCount         = 1;
            this.bestRecord       = 0;
            this.feedback         = '🏋️ Select an exercise and start!';

            // Plank-specific
            this._plankStartTime  = null;
            this._plankSeconds    = 0;

            // Burpee state machine
            this._burpeeState     = 'STAND';

            // Jumping Jack state
            this._jjState         = 'CLOSE';

            // Smooth angle buffer (reduce jitter)
            this._angleBuffer     = {};
        }

        // ── Public API ────────────────────────────────────────────────────────

        /** Reset rep/set counters and internal state. */
        reset() {
            this.state           = 'UP';
            this.repCount        = 0;
            this.setCount        = 1;
            this.feedback        = '🏋️ Ready! Start your exercise.';
            this._plankStartTime = null;
            this._plankSeconds   = 0;
            this._burpeeState    = 'STAND';
            this._jjState        = 'CLOSE';
            this._angleBuffer    = {};
        }

        /** Switch to a different exercise and reset state. */
        setExercise(name) {
            this.currentExercise = name;
            this.bestRecord      = 0;
            this.reset();
        }

        /** Mark set complete; increment set counter and reset reps. */
        nextSet() {
            this.setCount++;
            this.repCount = 0;
            this.state    = 'UP';
            this.feedback = `✅ Set ${this.setCount} started!`;
        }

        /**
         * Main detection entry point.
         * @param {Array}  landmarks  MediaPipe pose landmark array
         * @param {Object} [settings] user-configurable thresholds
         * @returns {{ state, repCount, feedback, repIncremented, angles }}
         */
        detect(landmarks, settings = {}) {
            if (!landmarks) {
                return {
                    state: this.state,
                    repCount: this.repCount,
                    feedback: '⚠️ No pose detected.',
                    repIncremented: false,
                    angles: {},
                };
            }

            const result = {
                state:          this.state,
                repCount:       this.repCount,
                feedback:       '',
                repIncremented: false,
                angles:         {},
            };

            switch (this.currentExercise) {
                case 'Push-up':      this._pushup(landmarks, result, settings);      break;
                case 'Squat':        this._squat(landmarks, result, settings);        break;
                case 'Sit-up':       this._situp(landmarks, result, settings);        break;
                case 'Jumping Jack': this._jumpingJack(landmarks, result, settings);  break;
                case 'Burpee':       this._burpee(landmarks, result, settings);       break;
                case 'Plank':        this._plank(landmarks, result, settings);        break;
            }

            // Commit result back to instance
            this.state     = result.state;
            this.repCount  = result.repCount;
            this.feedback  = result.feedback || this.feedback;

            // Track best record
            if (this.currentExercise === 'Plank') {
                if (this._plankSeconds > this.bestRecord) {
                    this.bestRecord = this._plankSeconds;
                }
            } else {
                if (this.repCount > this.bestRecord) {
                    this.bestRecord = this.repCount;
                }
            }

            return result;
        }

        // ── Internal Helpers ──────────────────────────────────────────────────

        _lm(landmarks, index) {
            return landmarks[index] || null;
        }

        _vis(lm, thr = 0.35) {
            return lm != null && ((lm.visibility == null) || lm.visibility > thr);
        }

        /** Compute angle with simple EMA smoothing to reduce jitter. */
        _smoothAngle(key, rawAngle, alpha = 0.4) {
            if (this._angleBuffer[key] == null) {
                this._angleBuffer[key] = rawAngle;
            } else {
                this._angleBuffer[key] = alpha * rawAngle + (1 - alpha) * this._angleBuffer[key];
            }
            return this._angleBuffer[key];
        }

        /** Get angle at a joint using best visible side (left preferred). */
        _bestAngle(landmarks, topIdx, midIdx, botIdx, altTopIdx, altMidIdx, altBotIdx) {
            const top = this._lm(landmarks, topIdx);
            const mid = this._lm(landmarks, midIdx);
            const bot = this._lm(landmarks, botIdx);

            if (this._vis(top) && this._vis(mid) && this._vis(bot)) {
                return calculateAngle(top, mid, bot);
            }

            const aTop = this._lm(landmarks, altTopIdx);
            const aMid = this._lm(landmarks, altMidIdx);
            const aBot = this._lm(landmarks, altBotIdx);

            if (this._vis(aTop) && this._vis(aMid) && this._vis(aBot)) {
                return calculateAngle(aTop, aMid, aBot);
            }

            return null;
        }

        // ── Push-up ───────────────────────────────────────────────────────────

        _pushup(landmarks, result, settings) {
            const downAngle = settings.pushupDownAngle || 90;
            const upAngle   = settings.pushupUpAngle   || 160;

            const angle = this._bestAngle(
                landmarks,
                LM.LEFT_SHOULDER,  LM.LEFT_ELBOW,  LM.LEFT_WRIST,
                LM.RIGHT_SHOULDER, LM.RIGHT_ELBOW, LM.RIGHT_WRIST,
            );

            if (angle == null) {
                result.feedback = '⚠️ Cannot detect arms. Show your full upper body.';
                return;
            }

            const smoothed = this._smoothAngle('elbow', angle);
            result.angles.elbow = smoothed;

            // Queue angle annotation at elbow landmark
            const elbowLM = this._lm(landmarks, LM.LEFT_ELBOW)
                         || this._lm(landmarks, LM.RIGHT_ELBOW);
            if (elbowLM) result.angles._elbowLM = elbowLM;

            if (smoothed < downAngle) {
                result.state    = 'DOWN';
                result.feedback = smoothed < 70
                    ? '🔥 Deep push-up! Now push up!'
                    : '💪 Good! Push back up!';

            } else if (smoothed > upAngle) {
                if (this.state === 'DOWN') {
                    result.repCount++;
                    result.repIncremented = true;
                    result.feedback = '✅ Rep complete!';
                } else {
                    // Form check: check that body is horizontal (shoulder ≈ hip height)
                    const sh = this._lm(landmarks, LM.LEFT_SHOULDER);
                    const hi = this._lm(landmarks, LM.LEFT_HIP);
                    if (sh && hi && Math.abs(sh.y - hi.y) > 0.25) {
                        result.feedback = '📐 Keep your back straight — no sagging!';
                    } else {
                        result.feedback = '🏋️ Ready. Lower down now!';
                    }
                }
                result.state = 'UP';

            } else {
                // In-between zone
                result.feedback = '⬇️ Go all the way down!';
            }
        }

        // ── Squat ─────────────────────────────────────────────────────────────

        _squat(landmarks, result, settings) {
            const downAngle = settings.squatDownAngle || 100;
            const upAngle   = settings.squatUpAngle   || 160;

            const angle = this._bestAngle(
                landmarks,
                LM.LEFT_HIP,  LM.LEFT_KNEE,  LM.LEFT_ANKLE,
                LM.RIGHT_HIP, LM.RIGHT_KNEE, LM.RIGHT_ANKLE,
            );

            if (angle == null) {
                result.feedback = '⚠️ Cannot detect legs. Step back so full body shows.';
                return;
            }

            const smoothed = this._smoothAngle('knee', angle);
            result.angles.knee = smoothed;

            const kneeLM = this._lm(landmarks, LM.LEFT_KNEE)
                        || this._lm(landmarks, LM.RIGHT_KNEE);
            if (kneeLM) result.angles._kneeLM = kneeLM;

            if (smoothed < downAngle) {
                result.state    = 'DOWN';
                result.feedback = smoothed < 70
                    ? '🔥 Deep squat! Drive through heels!'
                    : '🏋️ Good depth! Drive up!';

            } else if (smoothed > upAngle) {
                if (this.state === 'DOWN') {
                    result.repCount++;
                    result.repIncremented = true;
                    result.feedback = '✅ Rep complete!';
                } else {
                    // Knee tracking check
                    const lKnee   = this._lm(landmarks, LM.LEFT_KNEE);
                    const lAnkle  = this._lm(landmarks, LM.LEFT_ANKLE);
                    if (lKnee && lAnkle && Math.abs(lKnee.x - lAnkle.x) > 0.12) {
                        result.feedback = '⚠️ Keep knees aligned over toes!';
                    } else {
                        result.feedback = '🦵 Ready! Squat down now.';
                    }
                }
                result.state = 'UP';

            } else {
                result.feedback = '⬇️ Squat deeper — break parallel!';
            }
        }

        // ── Sit-up ────────────────────────────────────────────────────────────

        _situp(landmarks, result, settings) {
            const upAngle   = settings.situpUpAngle   || 60;
            const downAngle = settings.situpDownAngle || 130;

            // Use left or right shoulder-hip-knee angle (torso angle)
            const lS = this._lm(landmarks, LM.LEFT_SHOULDER);
            const lH = this._lm(landmarks, LM.LEFT_HIP);
            const lK = this._lm(landmarks, LM.LEFT_KNEE);
            const rS = this._lm(landmarks, LM.RIGHT_SHOULDER);
            const rH = this._lm(landmarks, LM.RIGHT_HIP);
            const rK = this._lm(landmarks, LM.RIGHT_KNEE);

            let angle = null;
            if (this._vis(lS) && this._vis(lH) && this._vis(lK)) {
                angle = calculateAngle(lS, lH, lK);
            } else if (this._vis(rS) && this._vis(rH) && this._vis(rK)) {
                angle = calculateAngle(rS, rH, rK);
            }

            if (angle == null) {
                result.feedback = '⚠️ Lie sideways to camera for Sit-up detection.';
                return;
            }

            const smoothed = this._smoothAngle('torso', angle);
            result.angles.torso = smoothed;

            const hipLM = lH || rH;
            if (hipLM) result.angles._hipLM = hipLM;

            if (smoothed > downAngle) {
                result.state    = 'DOWN';
                result.feedback = '💪 Crunch up — bring chest to knees!';

            } else if (smoothed < upAngle) {
                if (this.state === 'DOWN') {
                    result.repCount++;
                    result.repIncremented = true;
                    result.feedback = '✅ Rep complete! Lower slowly.';
                } else {
                    result.feedback = '⬇️ Lower back down slowly.';
                }
                result.state = 'UP';

            } else {
                result.feedback = '📐 Keep going!';
            }
        }

        // ── Jumping Jack ──────────────────────────────────────────────────────

        _jumpingJack(landmarks, result, settings) {
            const lS = this._lm(landmarks, LM.LEFT_SHOULDER);
            const rS = this._lm(landmarks, LM.RIGHT_SHOULDER);
            const lW = this._lm(landmarks, LM.LEFT_WRIST);
            const rW = this._lm(landmarks, LM.RIGHT_WRIST);
            const lH = this._lm(landmarks, LM.LEFT_HIP);
            const rH = this._lm(landmarks, LM.RIGHT_HIP);
            const lA = this._lm(landmarks, LM.LEFT_ANKLE);
            const rA = this._lm(landmarks, LM.RIGHT_ANKLE);

            if (!this._vis(lS) || !this._vis(rS) || !this._vis(lW) || !this._vis(rW)) {
                result.feedback = '⚠️ Stand back so full body is visible.';
                return;
            }

            // Arms: above shoulders = up  (lower y = higher position in image)
            const armsUp   = lW.y < lS.y - 0.05 && rW.y < rS.y - 0.05;
            const armsDown = lW.y > lS.y + 0.05 && rW.y > rS.y + 0.05;

            // Legs: compare ankle distance to hip width
            let legsApart = false, legsTogether = false;
            if (this._vis(lH) && this._vis(rH) && this._vis(lA) && this._vis(rA)) {
                const hipW    = calculateDistance(lH, rH);
                const ankleW  = calculateDistance(lA, rA);
                legsApart    = ankleW > hipW * 1.6;
                legsTogether = ankleW < hipW * 0.9;
            }

            result.angles.wristDist = lW && rW ? calculateDistance(lW, rW) : 0;

            const wasClose = this._jjState === 'CLOSE';
            const wasOpen  = this._jjState === 'OPEN';

            if (armsUp && legsApart) {
                this._jjState = 'OPEN';
                result.state  = 'OPEN';
                result.feedback = '⭐ Open! Now close — arms down, feet together!';

            } else if ((armsDown || !armsUp) && legsTogether && wasOpen) {
                this._jjState = 'CLOSE';
                result.state  = 'CLOSE';
                result.repCount++;
                result.repIncremented = true;
                result.feedback = '✅ Rep complete!';

            } else if (!armsUp && !armsDown) {
                result.feedback = '👐 Raise arms fully above your head!';
            } else if (!legsApart && !legsTogether) {
                result.feedback = '🦵 Spread your feet wider!';
            } else {
                result.feedback = '🤸 Jump! Arms UP + Feet APART simultaneously!';
            }
        }

        // ── Burpee ────────────────────────────────────────────────────────────
        // State machine: STAND → SQUAT → PLANK → SQUAT → STAND (+1 rep)

        _burpee(landmarks, result, settings) {
            const lS  = this._lm(landmarks, LM.LEFT_SHOULDER);
            const lH  = this._lm(landmarks, LM.LEFT_HIP);
            const lK  = this._lm(landmarks, LM.LEFT_KNEE);
            const lA  = this._lm(landmarks, LM.LEFT_ANKLE);
            const rH  = this._lm(landmarks, LM.RIGHT_HIP);

            if (!this._vis(lS) || !this._vis(lH) || !this._vis(lK)) {
                result.feedback = '⚠️ Stand back — full body must be visible.';
                return;
            }

            // Knee angle for squat/stand detection
            const kneeAngle = (this._vis(lH) && this._vis(lK) && this._vis(lA))
                ? calculateAngle(lH, lK, lA) : 160;

            const avgShoulderY  = lS.y;
            const avgHipY       = (lH.y + (rH ? rH.y : lH.y)) / 2;

            // Heuristics
            const isStanding   = kneeAngle > 155 && Math.abs(avgShoulderY - avgHipY) > 0.12;
            const isSquatting  = kneeAngle < 110 && Math.abs(avgShoulderY - avgHipY) > 0.05;
            const isPlank      = Math.abs(avgShoulderY - avgHipY) < 0.12 && kneeAngle > 130;

            result.angles.knee = kneeAngle;

            switch (this._burpeeState) {
                case 'STAND':
                    result.state    = 'STAND';
                    result.feedback = '🧍 Standing. Drop into a squat!';
                    if (isSquatting) {
                        this._burpeeState = 'SQUAT';
                    }
                    break;

                case 'SQUAT':
                    result.state    = 'SQUAT';
                    result.feedback = '🏋️ Squat! Jump back to plank position!';
                    if (isPlank) {
                        this._burpeeState = 'PLANK';
                    }
                    break;

                case 'PLANK':
                    result.state    = 'PLANK';
                    result.feedback = '🏊 Plank! Jump forward then stand!';
                    if (isSquatting) {
                        this._burpeeState = 'RISING';
                    }
                    break;

                case 'RISING':
                    result.state    = 'RISING';
                    result.feedback = '⬆️ Stand up and jump!';
                    if (isStanding) {
                        this._burpeeState = 'STAND';
                        result.repCount++;
                        result.repIncremented = true;
                        result.feedback = '✅ Burpee complete! Great work!';
                    }
                    break;
            }
        }

        // ── Plank ─────────────────────────────────────────────────────────────
        // Measure shoulder → hip → ankle alignment; count seconds in good position

        _plank(landmarks, result, settings) {
            const lS = this._lm(landmarks, LM.LEFT_SHOULDER);
            const lH = this._lm(landmarks, LM.LEFT_HIP);
            const lA = this._lm(landmarks, LM.LEFT_ANKLE);
            const rS = this._lm(landmarks, LM.RIGHT_SHOULDER);
            const rH = this._lm(landmarks, LM.RIGHT_HIP);
            const rA = this._lm(landmarks, LM.RIGHT_ANKLE);

            let bodyAngle = null;
            let hipLM = null;

            if (this._vis(lS) && this._vis(lH) && this._vis(lA)) {
                bodyAngle = calculateAngle(lS, lH, lA);
                hipLM = lH;
            } else if (this._vis(rS) && this._vis(rH) && this._vis(rA)) {
                bodyAngle = calculateAngle(rS, rH, rA);
                hipLM = rH;
            }

            if (bodyAngle == null) {
                result.feedback = '⚠️ Position camera from the side for Plank.';
                this._plankStartTime = null;
                return;
            }

            const smoothed = this._smoothAngle('body', bodyAngle);
            result.angles.body = smoothed;
            if (hipLM) result.angles._hipLM = hipLM;

            const isGood = smoothed > 155 && smoothed < 205;

            if (isGood) {
                if (!this._plankStartTime) {
                    this._plankStartTime = Date.now();
                }
                this._plankSeconds = Math.floor((Date.now() - this._plankStartTime) / 1000);

                result.state    = 'HOLDING';
                result.repCount = this._plankSeconds; // seconds held
                result.feedback = `🏆 Perfect plank! ${this._plankSeconds}s — Keep it up!`;

            } else {
                this._plankStartTime = null;
                if (smoothed < 155) {
                    result.state    = 'SAG';
                    result.feedback = '⬆️ Lift your hips! Engage your core!';
                } else {
                    result.state    = 'HIGH';
                    result.feedback = '⬇️ Lower your hips slightly.';
                }
            }
        }
    }

    // ─── Export ───────────────────────────────────────────────────────────────────

    GymApp.ExerciseDetector = ExerciseDetector;
    GymApp.exerciseDetector = new ExerciseDetector();

})(window.GymApp = window.GymApp || {});
