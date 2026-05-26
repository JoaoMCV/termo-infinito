const sessionStatus = document.querySelector('#session-status');
const usernameInput = document.querySelector('#username');
const startSessionButton = document.querySelector('#start-session');
const guessInput = document.querySelector('#guess-input');
const submitGuessButton = document.querySelector('#submit-guess');
const boardElement = document.querySelector('#board');
const roundInfo = document.querySelector('#round-info');
const messageElement = document.querySelector('#message');
const leaderboardElement = document.querySelector('#leaderboard');
const refreshLeaderboardButton = document.querySelector('#refresh-leaderboard');

const sessionStorageKey = 'termo-infinito-session-id';
let activeSession = null;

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
  guessInput.disabled = !enabled;
  submitGuessButton.disabled = !enabled;
}

function updateState(state) {
  activeSession = state;
  localStorage.setItem(sessionStorageKey, state.session_id);
  roundInfo.textContent = `Rodada ${state.current_round} · ${state.attempts_used}/${state.max_attempts} tentativas`;
  setInputsEnabled(true);
  buildBoard(state.board, state.word_length, state.max_attempts);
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
}

async function submitGuess() {
  if (!activeSession) {
    setMessage('Inicie uma sessão primeiro.');
    return;
  }

  const guess = guessInput.value.trim();
  if (!guess) {
    setMessage('Digite uma palavra com 5 letras.');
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

  updateState(data.session);
  guessInput.value = '';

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
    await submitGuess();
  } catch (error) {
    setMessage(error.message);
  }
});

guessInput.addEventListener('keydown', async (event) => {
  if (event.key === 'Enter') {
    try {
      await submitGuess();
    } catch (error) {
      setMessage(error.message);
    }
  }
});

refreshLeaderboardButton.addEventListener('click', async () => {
  await loadLeaderboard();
});

(async function bootstrap() {
  setInputsEnabled(false);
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
