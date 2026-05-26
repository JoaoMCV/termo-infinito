const sessionStatus = document.querySelector('#session-status');
const usernameInput = document.querySelector('#username');
const startSessionButton = document.querySelector('#start-session');
const guessTilesElement = document.querySelector('#guess-tiles');
const clearGuessButton = document.querySelector('#clear-guess');
const submitGuessButton = document.querySelector('#submit-guess');
const boardElement = document.querySelector('#board');
const roundInfo = document.querySelector('#round-info');
const messageElement = document.querySelector('#message');
const leaderboardElement = document.querySelector('#leaderboard');
const refreshLeaderboardButton = document.querySelector('#refresh-leaderboard');
const keyboardElement = document.querySelector('#keyboard');
const roundMenuElement = document.querySelector('#round-menu');
const roundMenuMessage = document.querySelector('#round-menu-message');
const nextRoundButton = document.querySelector('#next-round');

const sessionStorageKey = 'termo-infinito-session-id';
const WORD_LENGTH = 5;
const ROUND_END_TILE_DURATION = 460;
const ROUND_END_TILE_STAGGER = 120;
const KEY_ROWS = [
  'QWERTYUIOP'.split(''),
  'ASDFGHJKL'.split(''),
  ['ENTER', ...'ZXCVBNM'.split(''), '⌫'],
];
const KEY_STATUS_PRIORITY = {
  absent: 1,
  present: 2,
  correct: 3,
};

let activeSession = null;
let guessLetters = Array(WORD_LENGTH).fill('');
let activeGuessIndex = 0;
let keyboardStatuses = new Map();
let pendingRoundState = null;

function normalizeLetter(value) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function setMessage(message) {
  messageElement.textContent = message;
}

function setSessionStatus(message) {
  sessionStatus.textContent = message;
}

function buildBoard(board, wordLength, maxAttempts) {
  boardElement.innerHTML = '';

  const tiles = [];
  for (let row = 0; row < maxAttempts; row += 1) {
    for (let column = 0; column < wordLength; column += 1) {
      const tile = document.createElement('div');
      tile.className = 'tile';
      tile.dataset.row = String(row);
      tile.dataset.column = String(column);
      tile.textContent = '';
      boardElement.appendChild(tile);
      tiles.push(tile);
    }
  }

  board.forEach((entry, rowIndex) => {
    entry.feedback.forEach((cell, columnIndex) => {
      const tile = tiles[(rowIndex * wordLength) + columnIndex];
      tile.textContent = cell.letter.toUpperCase();
      tile.classList.add(cell.status);
    });
  });
}

function buildKeyboard() {
  keyboardElement.innerHTML = '';

  KEY_ROWS.forEach((row) => {
    const rowElement = document.createElement('div');
    rowElement.className = 'keyboard-row';
    rowElement.style.setProperty('--columns', String(row.length));

    row.forEach((key) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'key-button';
      button.textContent = key;
      button.dataset.key = key;

      if (key === 'ENTER' || key === '⌫') {
        button.classList.add('wide');
      } else {
        const status = keyboardStatuses.get(key.toLowerCase());
        if (status) {
          button.classList.add(status);
        }
      }

      button.addEventListener('click', () => {
        if (key === 'ENTER') {
          submitCurrentGuess().catch((error) => {
            setMessage(error.message);
          });
          return;
        }

        if (key === '⌫') {
          handleBackspace();
          return;
        }

        handleLetterInput(key);
      });

      rowElement.appendChild(button);
    });

    keyboardElement.appendChild(rowElement);
  });
}

function setKeyboardStatus(letter, status) {
  const normalizedLetter = normalizeLetter(letter);
  const existingStatus = keyboardStatuses.get(normalizedLetter);
  if (!existingStatus || KEY_STATUS_PRIORITY[status] > KEY_STATUS_PRIORITY[existingStatus]) {
    keyboardStatuses.set(normalizedLetter, status);
  }
}

function syncKeyboardWithBoard(board) {
  keyboardStatuses = new Map();
  board.forEach((entry) => {
    entry.feedback.forEach((cell) => {
      setKeyboardStatus(cell.letter, cell.status);
    });
  });
  buildKeyboard();
}

function showRoundMenu(message) {
  roundMenuMessage.textContent = message;
  roundMenuElement.hidden = false;
}

function hideRoundMenu() {
  roundMenuElement.hidden = true;
}

function advanceToNextRound() {
  if (!pendingRoundState) {
    return;
  }

  const nextState = pendingRoundState;
  pendingRoundState = null;
  hideRoundMenu();
  updateState(nextState);
  resetGuess();
  setInputsEnabled(true);
  setMessage('Nova rodada pronta.');
}

async function playRoundEndAnimation(board, feedback, wordLength) {
  if (!feedback?.length) {
    return;
  }

  const rowIndex = Math.max(board.length - 1, 0);
  const startIndex = rowIndex * wordLength;
  const tiles = Array.from(boardElement.querySelectorAll('.tile')).slice(startIndex, startIndex + wordLength);

  tiles.forEach((tile, index) => {
    tile.classList.add('round-end-tile');
    tile.style.setProperty('--tile-delay', `${index * ROUND_END_TILE_STAGGER}ms`);
  });

  if (prefersReducedMotion()) {
    return;
  }

  await new Promise((resolve) => {
    let completed = 0;
    const finish = () => {
      completed += 1;
      if (completed === tiles.length) {
        resolve();
      }
    };

    tiles.forEach((tile) => {
      tile.addEventListener('animationend', finish, { once: true });
    });

    requestAnimationFrame(() => {
      tiles.forEach((tile) => {
        tile.classList.add('revealed');
      });
    });

    window.setTimeout(resolve, ROUND_END_TILE_DURATION + (ROUND_END_TILE_STAGGER * tiles.length) + 80);
  });
}

function renderGuessTiles() {
  guessTilesElement.innerHTML = '';

  for (let index = 0; index < WORD_LENGTH; index += 1) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'guess-tile';
    tile.disabled = !activeSession || Boolean(pendingRoundState);
    if (index === activeGuessIndex) {
      tile.classList.add('active');
    }
    if (guessLetters[index]) {
      tile.classList.add('filled');
      tile.textContent = guessLetters[index].toUpperCase();
    } else {
      tile.textContent = '';
    }

    tile.addEventListener('click', () => {
      activeGuessIndex = index;
      renderGuessTiles();
    });

    guessTilesElement.appendChild(tile);
  }
}

function resetGuess() {
  guessLetters = Array(WORD_LENGTH).fill('');
  activeGuessIndex = 0;
  renderGuessTiles();
}

function currentGuess() {
  return guessLetters.join('');
}

function canSubmitGuess() {
  return guessLetters.every(Boolean);
}

function handleLetterInput(letter) {
  if (!activeSession || pendingRoundState) {
    return;
  }

  guessLetters[activeGuessIndex] = normalizeLetter(letter);
  if (activeGuessIndex < WORD_LENGTH - 1) {
    activeGuessIndex += 1;
  }
  renderGuessTiles();
}

function handleBackspace() {
  if (pendingRoundState) {
    return;
  }

  if (guessLetters[activeGuessIndex]) {
    guessLetters[activeGuessIndex] = '';
    renderGuessTiles();
    return;
  }

  for (let index = activeGuessIndex - 1; index >= 0; index -= 1) {
    if (guessLetters[index]) {
      guessLetters[index] = '';
      activeGuessIndex = index;
      renderGuessTiles();
      return;
    }
  }
}

function handlePhysicalKeyboardInput(event) {
  if (!activeSession || pendingRoundState) {
    return;
  }

  if (/^[a-zA-ZÀ-ÿ]$/.test(event.key)) {
    handleLetterInput(event.key);
    return;
  }

  if (event.key === 'Backspace') {
    handleBackspace();
    return;
  }

  if (event.key === 'Enter') {
    submitCurrentGuess().catch((error) => {
      setMessage(error.message);
    });
  }
}

async function submitCurrentGuess() {
  if (!activeSession) {
    setMessage('Inicie uma sessão primeiro.');
    return;
  }

  const guess = currentGuess().trim();
  if (guess.length !== WORD_LENGTH) {
    setMessage('Complete as 5 letras antes de enviar.');
    return;
  }

  const response = await fetch('/api/guess', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session_id: activeSession.session_id, guess }),
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.detail ?? 'Não foi possível enviar o palpite');
  }

  if (data.round_over) {
    pendingRoundState = data.session;
    setInputsEnabled(false);
    const finishedBoard = [...(activeSession?.board ?? []), { feedback: data.feedback ?? [] }];
    buildBoard(finishedBoard, data.session.word_length ?? WORD_LENGTH, data.session.max_attempts ?? 6);
    syncKeyboardWithBoard(finishedBoard);
    renderGuessTiles();
    await playRoundEndAnimation(finishedBoard, data.feedback ?? [], data.session.word_length ?? WORD_LENGTH);

    const outcomeText = data.round_over.outcome === 'win' ? 'Você acertou!' : 'Você esgotou as tentativas.';
    const secretWord = data.round_over?.secret ? String(data.round_over.secret).toUpperCase() : '';
    const menuText = data.round_over.outcome === 'loss'
      ? `${outcomeText} Palavra: ${secretWord}. Clique em próxima rodada para continuar.`
      : `${outcomeText} Clique em próxima rodada para continuar.`;
    showRoundMenu(menuText);
    setMessage(menuText);
    await loadLeaderboard();
    return;
  }

  updateState(data.session);
  resetGuess();
  setInputsEnabled(true);

  if (data.round_over) {
    const outcomeText = data.round_over.outcome === 'win' ? 'Você acertou!' : 'Você esgotou as tentativas.';
    setMessage(`${outcomeText} Nova rodada pronta.`);
  } else if (data.won) {
    setMessage('Você acertou! Nova rodada pronta.');
  } else {
    setMessage('Palpite registrado.');
  }

  await loadLeaderboard();
}

function renderLeaderboard(items) {
  leaderboardElement.innerHTML = '';

  if (!items.length) {
    leaderboardElement.innerHTML = '<p class="status-text">Ainda não há jogadores no ranking.</p>';
    return;
  }

  items.forEach((item, index) => {
    const row = document.createElement('div');
    row.className = 'leader-item';
    row.innerHTML = `
      <div>
        <div class="leader-name">${index + 1}. ${escapeHtml(item.username)}</div>
        <div class="leader-meta">${item.games} rodadas concluídas</div>
      </div>
      <div class="leader-meta"><strong>${item.wins}</strong> acertos</div>
    `;
    leaderboardElement.appendChild(row);
  });
}

function escapeHtml(value) {
  const element = document.createElement('div');
  element.textContent = value;
  return element.innerHTML;
}

async function loadLeaderboard() {
  const response = await fetch('/api/leaderboard');
  const data = await response.json();
  renderLeaderboard(data.items ?? []);
}

function setInputsEnabled(enabled) {
  submitGuessButton.disabled = !enabled;
  clearGuessButton.disabled = !enabled;
  renderGuessTiles();
}

function updateState(state) {
  activeSession = state;
  localStorage.setItem(sessionStorageKey, state.session_id);
  roundInfo.textContent = `Rodada ${state.current_round} · ${state.attempts_used}/${state.max_attempts} tentativas`;
  buildBoard(state.board, state.word_length, state.max_attempts);
  syncKeyboardWithBoard(state.board ?? []);
}

async function startSession(username) {
  const response = await fetch('/api/session/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username }),
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.detail ?? 'Não foi possível iniciar a sessão');
  }

  updateState(data);
  setSessionStatus(`Jogando como ${data.username}.`);
  setMessage('Digite seu primeiro palpite.');
  resetGuess();
  setInputsEnabled(true);
}

async function resumeSession(sessionId) {
  const response = await fetch(`/api/session/${sessionId}`);
  const data = await response.json();

  if (!response.ok) {
    localStorage.removeItem(sessionStorageKey);
    return;
  }

  updateState(data);
  setSessionStatus(`Sessão ativa de ${data.username}.`);
  setMessage('Sessão restaurada. Continue jogando.');
  setInputsEnabled(true);
}

startSessionButton.addEventListener('click', async () => {
  const username = usernameInput.value.trim();
  if (!username) {
    setMessage('Informe um nome de usuário.');
    return;
  }

  try {
    startSessionButton.disabled = true;
    await startSession(username);
    await loadLeaderboard();
  } catch (error) {
    setMessage(error.message);
  } finally {
    startSessionButton.disabled = false;
  }
});

submitGuessButton.addEventListener('click', async () => {
  try {
    await submitCurrentGuess();
  } catch (error) {
    setMessage(error.message);
  }
});

nextRoundButton.addEventListener('click', () => {
  // Always hide the menu immediately on click to avoid it sticking
  hideRoundMenu();
  // Then advance if a pending round state exists
  advanceToNextRound();
});

clearGuessButton.addEventListener('click', () => {
  resetGuess();
  setMessage('Palpite limpo.');
});

document.addEventListener('keydown', async (event) => {
  handlePhysicalKeyboardInput(event);
});

refreshLeaderboardButton.addEventListener('click', async () => {
  await loadLeaderboard();
});

(async function bootstrap() {
  buildKeyboard();
  renderGuessTiles();
  setInputsEnabled(false);
  // Ensure round-end menu starts hidden in all cases
  hideRoundMenu();
  await loadLeaderboard();

  const savedSessionId = localStorage.getItem(sessionStorageKey);
  if (savedSessionId) {
    try {
      await resumeSession(savedSessionId);
    } catch (error) {
      setMessage(error.message);
    }
  }
}());
