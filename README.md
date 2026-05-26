# Termo Infinito

Aplicação web inspirada no Termo, com rodadas infinitas, backend em Python, leaderboard por quantidade de acertos e interface simples em HTML/CSS/JS.

## Como executar

1. Ative o ambiente virtual.
2. Instale as dependências:

```bash
pip install -r requirements.txt
```

3. Inicie o servidor:

```bash
uvicorn app.main:app --reload
```

4. Abra `http://127.0.0.1:8000`.

## Estrutura

- `app/game.py`: regras do jogo e validação de palavras.
- `app/storage.py`: banco SQLite e leaderboard.
- `app/main.py`: API FastAPI e servidor da interface.
- `app/static/`: frontend estático.
- `termoDicio.txt`: lista de palavras válidas de 5 letras.

## Observações

- O ranking soma vitórias por nome de usuário.
- Depois de cada vitória ou derrota, uma nova rodada começa automaticamente.
