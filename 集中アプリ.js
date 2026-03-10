// -----------------------------------------------------------------
// Focus Assistant - Vanilla JS Implementation
// -----------------------------------------------------------------

// DOM Elements
const chatSection = document.getElementById('chat-section');
const timerSection = document.getElementById('timer-section');
const chatContainer = document.getElementById('chat-container');
const chatForm = document.getElementById('chat-form');
const chatInput = document.getElementById('chat-input');
const sendBtn = document.getElementById('send-btn');
const confirmationArea = document.getElementById('confirmation-area');
const btnStart = document.getElementById('btn-start');
const btnCancel = document.getElementById('btn-cancel');

const statusIndicator = document.getElementById('status-indicator');
const statusText = document.getElementById('status-text');

const displayTaskTitle = document.getElementById('display-task-title');
const timeDisplay = document.getElementById('time-display');
const timerRing = document.getElementById('timer-ring');
const alertOverlay = document.getElementById('alert-overlay');
const finishOverlay = document.getElementById('finish-overlay');
const finishTaskName = document.getElementById('finish-task-name');
const btnFinishOk = document.getElementById('btn-finish-ok');

const historyContent = document.getElementById('history-content');
const emptyHistory = document.getElementById('empty-history');
const btnResetHistory = document.getElementById('btn-reset-history');

const webcam = document.getElementById('webcam');
const outputCanvas = document.getElementById('output_canvas');
const faceOverlay = document.getElementById('face-overlay');
const focusStatusText = document.getElementById('focus-status-text');
const focusStatusIcon = document.getElementById('focus-status-icon');

const canvasCtx = outputCanvas.getContext('2d');

// Application State
let currentStep = 'ASK_TASK'; // ASK_TASK -> ASK_TIME -> CONFIRM -> TIMER
let targetTask = '';
let targetTimeMinutes = 0;
let remainingSeconds = 0;
let timerInterval = null;
let isTimerRunning = false;
let isFaceDetected = false;
let faceLostTimeout = null;

// Absence state
let absenceInterval = null;
let absenceRemainingSeconds = 180; // 3 minutes
let absenceCount = 0; // Tracks number of times face was lost
const absenceCountdownEl = document.getElementById('absence-countdown');

// History state
let completedTasks = [];

// Initialize Lucide Icons
lucide.createIcons();

// -----------------------------------------------------------------
// Face Detection Logic (MediaPipe Legacy API)
// -----------------------------------------------------------------

function onFaceResults(results) {
    // Clear canvas
    canvasCtx.save();
    canvasCtx.clearRect(0, 0, outputCanvas.width, outputCanvas.height);
    canvasCtx.drawImage(results.image, 0, 0, outputCanvas.width, outputCanvas.height);

    if (results.detections && results.detections.length > 0) {
        // Face found
        isFaceDetected = true;
        faceOverlay.style.color = "var(--success)";

        // 離席アラートが出ている場合のみ再開処理を呼ぶ
        if (!alertOverlay.classList.contains('hidden') && timerInterval !== null) {
            resumeTimerFromAbsence();
        }
    } else {
        // Face lost
        isFaceDetected = false;
        faceOverlay.style.color = "var(--danger)";

        // タイマー動作中かつアラートが出ていない場合のみ離席処理を呼ぶ
        if (isTimerRunning && alertOverlay.classList.contains('hidden')) {
            triggerAbsenceAlert();
        }
    }
    canvasCtx.restore();
}

async function initializeCamera() {
    statusText.textContent = "カメラを準備中...";
    try {
        if (!window.FaceDetection || !window.Camera) {
            throw new Error("MediaPipe libraries not loaded. Please connect to the internet.");
        }

        const faceDetection = new window.FaceDetection({
            locateFile: (file) => {
                return `https://cdn.jsdelivr.net/npm/@mediapipe/face_detection/${file}`;
            }
        });

        faceDetection.setOptions({
            model: 'short',
            minDetectionConfidence: 0.5
        });

        faceDetection.onResults(onFaceResults);

        const camera = new window.Camera(webcam, {
            onFrame: async () => {
                await faceDetection.send({ image: webcam });
            },
            width: 160,
            height: 120
        });

        await camera.start();

        // Success
        statusIndicator.classList.add('ready');
        statusText.textContent = "カメラ準備完了";
    } catch (error) {
        console.error("Camera Error:", error);
        statusText.textContent = "カメラエラー (一部機能が制限されます)";
        statusIndicator.style.backgroundColor = "var(--warning)";
    }
}

// -----------------------------------------------------------------
// Chat Logic
// -----------------------------------------------------------------

function addMessage(text, sender) {
    const msgDiv = document.createElement('div');
    msgDiv.className = `message message-${sender}`;

    const contentDiv = document.createElement('div');
    contentDiv.className = 'message-content';
    contentDiv.textContent = text;

    msgDiv.appendChild(contentDiv);
    chatContainer.appendChild(msgDiv);
    chatContainer.scrollTop = chatContainer.scrollHeight;
}

function showTypingIndicator() {
    const msgDiv = document.createElement('div');
    msgDiv.className = `message message-ai typing-msg`;
    msgDiv.id = 'typing-indicator';

    const contentDiv = document.createElement('div');
    contentDiv.className = 'message-content typing-indicator';

    for (let i = 0; i < 3; i++) {
        const dot = document.createElement('div');
        dot.className = 'typing-dot';
        contentDiv.appendChild(dot);
    }

    msgDiv.appendChild(contentDiv);
    chatContainer.appendChild(msgDiv);
    chatContainer.scrollTop = chatContainer.scrollHeight;
    return msgDiv;
}

async function simulateAIResponse(text, delay = 800) {
    const typingMsg = showTypingIndicator();
    return new Promise(resolve => {
        setTimeout(() => {
            if (document.getElementById('typing-indicator')) {
                document.getElementById('typing-indicator').remove();
            }
            addMessage(text, 'ai');
            resolve();
        }, delay);
    });
}

function handleChatSubmit(e) {
    e.preventDefault();
    const text = chatInput.value.trim();
    if (!text) return;

    addMessage(text, 'user');
    chatInput.value = '';

    processFlow(text);
}

async function processFlow(userInput) {
    if (currentStep === 'ASK_TASK') {
        targetTask = userInput;
        currentStep = 'ASK_TIME';
        await simulateAIResponse(`「${targetTask}」ですね。素晴らしいです！\nこのタスクには何分くらいかけますか？（数字で入力してください）`);
    }
    else if (currentStep === 'ASK_TIME') {
        // Convert full-width numbers to half-width
        const hankakuInput = userInput.replace(/[０-９]/g, function (s) {
            return String.fromCharCode(s.charCodeAt(0) - 0xFEE0);
        });

        const mins = parseInt(hankakuInput.replace(/[^0-9]/g, ''), 10);
        if (isNaN(mins) || mins <= 0) {
            await simulateAIResponse('すみません、時間を分単位の数字で教えていただけますか？（例: 3）');
            return;
        }
        targetTimeMinutes = mins;
        currentStep = 'CONFIRM';
        await simulateAIResponse(`了解しました。「${targetTask}」に ${targetTimeMinutes}分 取り組みます。\n準備ができたら、下のボタンを押して開始してください！`);

        // Hide input, show start button
        chatInput.style.display = 'none';
        sendBtn.style.display = 'none';
        confirmationArea.classList.remove('hidden');
    }
}

function startInitialConversation() {
    addMessage("こんにちは！私はあなたの集中をサポートする「伴走型AIアシスタント」です。\n今日の予定は何ですか？取り組みたいタスクをぜひ教えてください！", 'ai');
}

// -----------------------------------------------------------------
// Timer Logic
// -----------------------------------------------------------------

function startTimer() {
    // Setup UI
    chatSection.classList.add('hidden');
    timerSection.classList.remove('hidden');
    displayTaskTitle.textContent = targetTask;

    // フルスクリーン要求（ユーザーのクリックがトリガーなので動作するはず）
    if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(err => {
            console.warn(`Error attempting to enable fullscreen: ${err.message} (${err.name})`);
        });
    }

    remainingSeconds = targetTimeMinutes * 60;
    isTimerRunning = true;
    updateTimerDisplay();

    // Reset status UI
    alertOverlay.classList.add('hidden');
    focusStatusIcon.className = 'status-icon active';
    focusStatusIcon.setAttribute('data-lucide', 'eye');
    lucide.createIcons();
    focusStatusText.textContent = '集中を検知しています';

    // Start countdown
    timerInterval = setInterval(() => {
        if (!isTimerRunning) return; // Paused

        remainingSeconds--;
        updateTimerDisplay();

        if (remainingSeconds <= 0) {
            completeTask();
        }
    }, 1000);
}

function updateTimerDisplay() {
    const mins = Math.floor(remainingSeconds / 60).toString().padStart(2, '0');
    const secs = (remainingSeconds % 60).toString().padStart(2, '0');
    timeDisplay.textContent = `${mins}:${secs}`;

    // Update Ring
    const totalSeconds = targetTimeMinutes * 60;
    const progress = remainingSeconds / totalSeconds;

    // 753.98 = circumference of circle (2 * PI * 120)
    const circumference = 753.98;
    const offset = circumference - progress * circumference;
    timerRing.style.strokeDashoffset = offset;
}

function triggerAbsenceAlert() {
    if (faceLostTimeout) return;

    // 離席検知の猶予を短く設定（1秒）
    faceLostTimeout = setTimeout(() => {
        faceLostTimeout = null; // 実行されたのでリセット
        if (!isFaceDetected && isTimerRunning) {
            isTimerRunning = false; // Pause main timer
            absenceCount++;

            if (absenceCount >= 3) {
                // 3回離席ペナルティ: メインタイマーを即座にリセット
                remainingSeconds = targetTimeMinutes * 60;
                updateTimerDisplay(); // 画面の表示も元に戻す
                absenceCount = 0; // カウントリセット

                alertOverlay.classList.remove('hidden');
                focusStatusIcon.className = 'status-icon inactive';
                focusStatusIcon.setAttribute('data-lucide', 'eye-off');
                lucide.createIcons();
                focusStatusText.textContent = '離席が3回に達したためタイマーをリセットしました';

                if (absenceCountdownEl) {
                    absenceCountdownEl.textContent = "リセットされました";
                }
                return;
            }

            // 離席タイマー開始 (3分 = 180秒)
            absenceRemainingSeconds = 180;
            updateAbsenceDisplay();

            alertOverlay.classList.remove('hidden');
            focusStatusIcon.className = 'status-icon inactive';
            focusStatusIcon.setAttribute('data-lucide', 'eye-off');
            lucide.createIcons();
            focusStatusText.textContent = `離席を検知・タイマー一時停止中 (${absenceCount}/3回)`;

            absenceInterval = setInterval(() => {
                absenceRemainingSeconds--;
                updateAbsenceDisplay();

                if (absenceRemainingSeconds <= 0) {
                    clearInterval(absenceInterval);
                    absenceInterval = null;

                    // 3分経過ペナルティ: メインタイマーをリセット
                    remainingSeconds = targetTimeMinutes * 60;
                    updateTimerDisplay(); // 画面の表示も元に戻す
                    focusStatusText.textContent = '3分経過したためタイマーをリセットしました';
                }
            }, 1000);
        }
    }, 1000); // 1 second tolerance
}

function updateAbsenceDisplay() {
    const mins = Math.floor(absenceRemainingSeconds / 60).toString().padStart(2, '0');
    const secs = (absenceRemainingSeconds % 60).toString().padStart(2, '0');
    if (absenceCountdownEl) {
        absenceCountdownEl.textContent = `${mins}:${secs}`;
    }
}

function resumeTimerFromAbsence() {
    if (faceLostTimeout) {
        clearTimeout(faceLostTimeout);
        faceLostTimeout = null;
    }

    if (absenceInterval) {
        clearInterval(absenceInterval);
        absenceInterval = null;
    }

    if (!isTimerRunning && remainingSeconds > 0 && !alertOverlay.classList.contains('hidden')) {
        isTimerRunning = true;

        // （画面から目を離した場合の復帰時）必要なら再度フルスクリーン要求
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch(err => {
                console.warn(`Error attempting to enable full-screen mode: ${err.message} (${err.name})`);
            });
        }

        alertOverlay.classList.add('hidden');
        focusStatusIcon.className = 'status-icon active';
        focusStatusIcon.setAttribute('data-lucide', 'eye');
        lucide.createIcons();
        focusStatusText.textContent = '集中を検知しています';
    }

    // アラートが出ている状態なら、即座にメインタイマー再開
    if (!alertOverlay.classList.contains('hidden')) {
        isTimerRunning = true;
        alertOverlay.classList.add('hidden');
        focusStatusIcon.className = 'status-icon active';
        focusStatusIcon.setAttribute('data-lucide', 'eye');
        lucide.createIcons();
        focusStatusText.textContent = '集中を検知しています';

        // メインタイマーの表示を確実に更新
        updateTimerDisplay();
    }
}

function completeTask() {
    clearInterval(timerInterval);
    isTimerRunning = false;

    // UI Changes
    timerRing.style.strokeDashoffset = 0;
    timeDisplay.textContent = "00:00";

    // 履歴に追加
    addCompletedTask(targetTask, targetTimeMinutes);

    // 終了オーバーレイを表示
    finishTaskName.textContent = `「${targetTask}」 (${targetTimeMinutes}分)`;
    finishOverlay.classList.remove('hidden');

    // Confettiの削除要望に従い、クラッカーは行いません
}

function addCompletedTask(taskName, minutes) {
    if (emptyHistory) {
        emptyHistory.style.display = 'none';
    }

    const now = new Date();
    const timeString = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;

    completedTasks.push({ name: taskName, time: minutes, completedAt: timeString });

    const itemDiv = document.createElement('div');
    itemDiv.className = 'history-item';

    itemDiv.innerHTML = `
        <div class="task-name">${taskName}</div>
        <div class="task-time">
            <i data-lucide="check-circle" style="width: 14px; height: 14px; color: var(--success);"></i>
            ${minutes}分完了 (${timeString})
        </div>
    `;

    // 新しい履歴を一番上に追加
    historyContent.insertBefore(itemDiv, historyContent.firstChild);
    lucide.createIcons({ root: itemDiv });
}

function resetApp() {
    if (timerInterval) clearInterval(timerInterval);
    if (faceLostTimeout) clearTimeout(faceLostTimeout);
    if (absenceInterval) clearInterval(absenceInterval);

    isTimerRunning = false;
    currentStep = 'ASK_TASK';
    targetTask = '';
    targetTimeMinutes = 0;
    absenceCount = 0; // カウントリセット

    // フルスクリーン解除
    if (document.fullscreenElement) {
        document.exitFullscreen().catch(err => console.warn(err));
    }

    // Reset UI
    timerSection.classList.add('hidden');
    chatSection.classList.remove('hidden');
    chatInput.style.display = 'block';
    sendBtn.style.display = 'flex';
    confirmationArea.classList.add('hidden');
    chatContainer.innerHTML = '';
    alertOverlay.classList.add('hidden');

    startInitialConversation();
}

// -----------------------------------------------------------------
// Event Listeners & Boot
// -----------------------------------------------------------------

chatForm.addEventListener('submit', handleChatSubmit);
btnStart.addEventListener('click', startTimer);
btnCancel.addEventListener('click', () => {
    if (confirm("タイマーを中断して最初に戻りますか？")) {
        resetApp();
    }
});
btnFinishOk.addEventListener('click', () => {
    finishOverlay.classList.add('hidden');
    resetApp();
});
btnResetHistory.addEventListener('click', () => {
    if (completedTasks.length === 0) return;

    if (confirm("本当に今日のタスク履歴を削除しますか？\n（この操作は元に戻せません）")) {
        completedTasks = [];

        // Remove all history item elements from DOM
        const items = historyContent.querySelectorAll('.history-item');
        items.forEach(item => item.remove());

        // Show empty message
        if (emptyHistory) {
            emptyHistory.style.display = 'block';
        }
    }
});

// -----------------------------------------------------------------
// Security / Focus Monitoring
// -----------------------------------------------------------------
// ブラウザのタブ切り替えや最小化を検知
document.addEventListener('visibilitychange', () => {
    if (document.hidden && isTimerRunning) {
        handleFocusLost("別のタブまたはアプリを見ています");
    }
});

// ウィンドウからフォーカスが外れた（別のソフトを触った等）を検知
window.addEventListener('blur', () => {
    if (isTimerRunning) {
        handleFocusLost("画面からフォーカスが外れました");
    }
});

// ESCなどで手動フルスクリーン解除された場合を検知
document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && isTimerRunning) {
        handleFocusLost("フルスクリーンが解除されました");
    }
});

function handleFocusLost(reasonMsg) {
    if (!isTimerRunning) return; // すでに停止中なら何もしない

    isTimerRunning = false; // Pause main timer
    absenceCount++;

    if (absenceCount >= 3) {
        // 3回ペナルティでリセット
        remainingSeconds = targetTimeMinutes * 60;
        updateTimerDisplay();
        absenceCount = 0;

        alertOverlay.classList.remove('hidden');
        focusStatusIcon.className = 'status-icon inactive';
        focusStatusIcon.setAttribute('data-lucide', 'eye-off');
        lucide.createIcons();
        focusStatusText.textContent = '警告が3回に達したためタイマーをリセットしました';

        if (absenceCountdownEl) {
            absenceCountdownEl.textContent = "リセットされました";
        }
        return;
    }

    // 離席タイマー開始
    absenceRemainingSeconds = 180;
    updateAbsenceDisplay();

    alertOverlay.classList.remove('hidden');
    focusStatusIcon.className = 'status-icon inactive';
    focusStatusIcon.setAttribute('data-lucide', 'alert-triangle');
    lucide.createIcons();
    focusStatusText.textContent = `${reasonMsg} (${absenceCount}/3回警告)`;

    if (faceLostTimeout) {
        clearTimeout(faceLostTimeout);
        faceLostTimeout = null;
    }

    if (absenceInterval) clearInterval(absenceInterval);
    absenceInterval = setInterval(() => {
        absenceRemainingSeconds--;
        updateAbsenceDisplay();

        if (absenceRemainingSeconds <= 0) {
            clearInterval(absenceInterval);
            absenceInterval = null;

            // 3分経過ペナルティ
            remainingSeconds = targetTimeMinutes * 60;
            updateTimerDisplay();
            focusStatusText.textContent = '3分経過したためタイマーをリセットしました';
        }
    }, 1000);
}

// Start app once DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    // Explicitly guarantee UI is visible
    chatInput.style.display = 'block';
    sendBtn.style.display = 'flex';

    startInitialConversation();
    initializeCamera();
});
