/**
 * pose.js — MediaPipe Pose wrapper: camera management, skeleton drawing, FPS tracking
 * AI Gym Tracker | Depends on: utils.js
 */

(function (GymApp) {
    'use strict';

    // ─── Skeleton Connections (MediaPipe 33 landmarks) ────────────────────────────
    // Left side = green  |  Right side = red/pink  |  Center = cyan
    const CONNECTIONS = [
        // Face
        [0, 1], [1, 2], [2, 3], [3, 7],
        [0, 4], [4, 5], [5, 6], [6, 8],
        // Torso
        [11, 12], [11, 23], [12, 24], [23, 24],
        // Left arm
        [11, 13], [13, 15], [15, 17], [15, 19], [15, 21], [17, 19],
        // Right arm
        [12, 14], [14, 16], [16, 18], [16, 20], [16, 22], [18, 20],
        // Left leg
        [23, 25], [25, 27], [27, 29], [27, 31], [29, 31],
        // Right leg
        [24, 26], [26, 28], [28, 30], [28, 32], [30, 32],
    ];

    // Left-side landmark indices (green)
    const LEFT_IDX  = new Set([1, 2, 3, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31]);
    // Right-side landmark indices (pink)
    const RIGHT_IDX = new Set([4, 5, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32]);

    // Major joints drawn larger
    const MAJOR_JOINTS = new Set([11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]);

    // ─── PoseDetector Class ───────────────────────────────────────────────────────

    class PoseDetector {
        constructor() {
            this.pose      = null;
            this.camera    = null;
            this.videoEl   = null;
            this.canvasEl  = null;
            this.ctx       = null;
            this.isRunning = false;
            this.landmarks = null;

            // State
            this.trackingState   = 'IDLE';  // IDLE | READY | DETECTING | LOST
            this.lostFrameCount  = 0;
            this.LOST_THRESHOLD  = 15;

            // FPS
            this._fpsBuffer    = [];
            this._lastFrameTime = 0;
            this.currentFps    = 0;

            // Angle annotations pending draw
            this._annotations = [];

            // Callback
            this.onResults = null;  // ({landmarks, fps, state}) => void

            // Settings
            this.modelComplexity          = 1;
            this.minDetectionConfidence   = 0.5;
            this.minTrackingConfidence    = 0.5;
            this.showSkeleton             = true;
        }

        // ── Initialization ─────────────────────────────────────────────────────

        /**
         * Initialize MediaPipe Pose model.
         * Must be called before start().
         */
        async init(videoEl, canvasEl, onResults) {
            this.videoEl  = videoEl;
            this.canvasEl = canvasEl;
            this.ctx      = canvasEl.getContext('2d');
            this.onResults = onResults;

            this.pose = new Pose({
                locateFile: (file) =>
                    `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${file}`,
            });

            this.pose.setOptions({
                modelComplexity:         this.modelComplexity,
                smoothLandmarks:         true,
                enableSegmentation:      false,
                smoothSegmentation:      false,
                minDetectionConfidence:  this.minDetectionConfidence,
                minTrackingConfidence:   this.minTrackingConfidence,
            });

            this.pose.onResults((r) => this._handleResults(r));
            this.trackingState = 'READY';
        }

        // ── Camera Control ────────────────────────────────────────────────────

        /**
         * Start camera feed and pose detection loop.
         * @param {number} [facingMode=0]  0=environment, 1=user (front)
         */
        async start(facingMode = 'user') {
            if (!this.pose) throw new Error('Call init() first');

            // Stop any existing camera
            await this.stop();

            this.camera = new Camera(this.videoEl, {
                onFrame: async () => {
                    if (this.isRunning) {
                        await this.pose.send({ image: this.videoEl });
                    }
                },
                width:  640,
                height: 480,
                facingMode,
            });

            await this.camera.start();
            this.isRunning = true;
            this.trackingState = 'READY';
        }

        /** Stop camera and pose detection. */
        async stop() {
            this.isRunning = false;
            if (this.camera) {
                try { await this.camera.stop(); } catch (_) {}
                this.camera = null;
            }
            this.landmarks      = null;
            this.trackingState  = 'IDLE';
            this.lostFrameCount = 0;
            this._clearCanvas();
        }

        /** Flip between front and rear cameras. */
        async flip(currentFacing) {
            const next = currentFacing === 'user' ? 'environment' : 'user';
            await this.start(next);
            return next;
        }

        // ── Results Handler ───────────────────────────────────────────────────

        _handleResults(results) {
            if (!this.isRunning) return;

            this._updateFPS();

            // Sync canvas size to video
            const w = this.videoEl.videoWidth  || 640;
            const h = this.videoEl.videoHeight || 480;
            if (this.canvasEl.width !== w)  this.canvasEl.width  = w;
            if (this.canvasEl.height !== h) this.canvasEl.height = h;

            const ctx = this.ctx;
            ctx.clearRect(0, 0, w, h);

            // Draw mirrored video frame
            ctx.save();
            ctx.scale(-1, 1);
            ctx.drawImage(results.image, -w, 0, w, h);
            ctx.restore();

            if (results.poseLandmarks) {
                this.landmarks      = results.poseLandmarks;
                this.lostFrameCount = 0;
                this.trackingState  = 'DETECTING';

                if (this.showSkeleton) {
                    this._drawSkeleton(results.poseLandmarks, w, h);
                }

                // Draw pending angle annotations
                this._annotations.forEach(ann => {
                    this._drawAngleAnnotation(ann.landmark, ann.angle, ann.color, w, h);
                });
                this._annotations = [];

            } else {
                this.landmarks = null;
                this.lostFrameCount++;
                if (this.lostFrameCount > this.LOST_THRESHOLD) {
                    this.trackingState = 'LOST';
                }
                this._drawLostOverlay(w, h);
            }

            if (this.onResults) {
                this.onResults({
                    landmarks:  this.landmarks,
                    fps:        this.currentFps,
                    state:      this.trackingState,
                });
            }
        }

        // ── Drawing ──────────────────────────────────────────────────────────

        _drawSkeleton(landmarks, w, h) {
            const ctx = this.ctx;

            // pixel coords (mirrored X)
            const px = (lm) => ({ x: (1 - lm.x) * w, y: lm.y * h });

            // ── Connections ──
            ctx.lineCap   = 'round';
            ctx.lineWidth = 2.5;

            for (const [i, j] of CONNECTIONS) {
                const a = landmarks[i];
                const b = landmarks[j];
                if (!a || !b) continue;
                if ((a.visibility || 1) < 0.25 || (b.visibility || 1) < 0.25) continue;

                const pa = px(a);
                const pb = px(b);

                // Color gradient between endpoints
                const grad = ctx.createLinearGradient(pa.x, pa.y, pb.x, pb.y);
                const ca   = _landmarkColor(i, true);
                const cb   = _landmarkColor(j, true);
                grad.addColorStop(0, ca);
                grad.addColorStop(1, cb);

                ctx.beginPath();
                ctx.moveTo(pa.x, pa.y);
                ctx.lineTo(pb.x, pb.y);
                ctx.strokeStyle = grad;
                ctx.stroke();
            }

            // ── Joints ──
            for (let i = 0; i < landmarks.length; i++) {
                const lm = landmarks[i];
                if (!lm || (lm.visibility || 1) < 0.25) continue;

                const p      = px(lm);
                const color  = _landmarkColor(i, false);
                const radius = MAJOR_JOINTS.has(i) ? 7 : 3.5;

                // Glow halo for major joints
                if (MAJOR_JOINTS.has(i)) {
                    const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, radius * 2.5);
                    glow.addColorStop(0, color.replace(')', ', 0.5)').replace('rgb', 'rgba'));
                    glow.addColorStop(1, 'transparent');
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, radius * 2.5, 0, Math.PI * 2);
                    ctx.fillStyle = glow;
                    ctx.fill();
                }

                ctx.beginPath();
                ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
                ctx.fillStyle = color;
                ctx.fill();
            }
        }

        _drawLostOverlay(w, h) {
            const ctx = this.ctx;
            ctx.fillStyle = 'rgba(255, 60, 60, 0.08)';
            ctx.fillRect(0, 0, w, h);

            ctx.font         = 'bold 16px Inter, sans-serif';
            ctx.fillStyle    = '#ff4444cc';
            ctx.textAlign    = 'center';
            ctx.shadowBlur   = 10;
            ctx.shadowColor  = '#ff4444';
            ctx.fillText('🔴  Tracking Lost — Move into frame', w / 2, h / 2);
            ctx.shadowBlur   = 0;
            ctx.textAlign    = 'left';
        }

        /**
         * Queue an angle annotation to be drawn on the next frame.
         * @param {Object} landmark   normalized landmark {x,y}
         * @param {number} angle      degrees
         * @param {string} [color]
         */
        queueAngleAnnotation(landmark, angle, color = '#ffd700') {
            this._annotations.push({ landmark, angle, color });
        }

        _drawAngleAnnotation(lm, angle, color, w, h) {
            if (!lm) return;
            const ctx = this.ctx;
            const x   = (1 - lm.x) * w;
            const y   = lm.y * h;

            ctx.font      = 'bold 13px Inter, sans-serif';
            ctx.lineWidth = 3;
            ctx.strokeStyle = 'rgba(0,0,0,0.7)';
            ctx.strokeText(`${Math.round(angle)}°`, x + 12, y + 5);
            ctx.fillStyle = color;
            ctx.fillText(`${Math.round(angle)}°`, x + 12, y + 5);
        }

        // ── FPS ───────────────────────────────────────────────────────────────

        _updateFPS() {
            const now = performance.now();
            if (this._lastFrameTime > 0) {
                const fps = 1000 / (now - this._lastFrameTime);
                this._fpsBuffer.push(fps);
                if (this._fpsBuffer.length > 30) this._fpsBuffer.shift();
                const avg = this._fpsBuffer.reduce((a, b) => a + b, 0) / this._fpsBuffer.length;
                this.currentFps = Math.round(avg);
            }
            this._lastFrameTime = now;
        }

        // ── Misc ──────────────────────────────────────────────────────────────

        _clearCanvas() {
            if (this.ctx) {
                this.ctx.clearRect(0, 0, this.canvasEl.width, this.canvasEl.height);
            }
        }

        updateSettings(s) {
            if (s.modelComplexity         != null) this.modelComplexity         = s.modelComplexity;
            if (s.minDetectionConfidence  != null) this.minDetectionConfidence  = s.minDetectionConfidence;
            if (s.minTrackingConfidence   != null) this.minTrackingConfidence   = s.minTrackingConfidence;
            if (s.showSkeleton            != null) this.showSkeleton            = s.showSkeleton;
        }
    }

    // ── Color Helpers ─────────────────────────────────────────────────────────────

    function _landmarkColor(index, transparent) {
        const a = transparent ? '0.55' : '1';
        if (LEFT_IDX.has(index))  return `rgba(0, 255, 136, ${a})`;
        if (RIGHT_IDX.has(index)) return `rgba(255, 107, 107, ${a})`;
        return `rgba(0, 212, 255, ${a})`; // center / face
    }

    // ─── Export ───────────────────────────────────────────────────────────────────

    GymApp.PoseDetector = PoseDetector;
    GymApp.poseDetector = new PoseDetector();

})(window.GymApp = window.GymApp || {});
