import { useEffect, useRef, useState } from 'react';
import { commandGame, startGame, stopGame } from '@/game/boot';
import type { RacePhase } from '@/game/types';

export default function Home() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [phase, setPhase] = useState<RacePhase>('title');
  const [ready, setReady] = useState(false);
  const [sound, setSound] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    startGame(canvas, {
      onPhase: setPhase,
      onReady: () => setReady(true),
      onSound: setSound,
      onError: setError,
    });
    return () => stopGame();
  }, []);

  return (
    <main id="game-root">
      <canvas id="game-canvas" ref={canvasRef} aria-label="BlogPO Racing — Лимонная бухта" />
      <div id="ui-overlay">
        {phase === 'title' && (
          <section className="title-block" aria-label="Главное меню">
            <div className="eyebrow">BLOGPO RACING · V5</div>
            <h1>Лимонная<br />бухта</h1>
            <p>Выбирай траекторию. Открывай подарки.<br />Один палец — вся дорога.</p>
          </section>
        )}
        {!ready && !error && <div className="loading">Загружаем Лимонную бухту…</div>}
        {error && <div className="error" role="alert">Не удалось загрузить игру: {error}</div>}
        {phase === 'title' && ready && (
          <section className="menu-panel">
            <button className="primary" onClick={() => commandGame('play')}>Играть <span>→</span></button>
            <div className="menu-row">
              <button onClick={() => commandGame('sound')}>{sound ? 'Звук: вкл.' : 'Звук: выкл.'}</button>
              <button onClick={() => commandGame('repeat')}>Повтор раскладки</button>
            </div>
            <p className="control-hint">Веди пальцем или мышью влево и вправо<br />A / D — на клавиатуре · Esc — пауза</p>
          </section>
        )}
        {(phase === 'running' || phase === 'paused') && ready && (
          <div className="race-actions">
            <button aria-label="Звук" onClick={() => commandGame('sound')}>{sound ? '♪' : '×'}</button>
            <button aria-label="Пауза" onClick={() => commandGame('pause')}>{phase === 'paused' ? '▶' : 'Ⅱ'}</button>
          </div>
        )}
        {phase === 'paused' && (
          <section className="pause-panel">
            <div className="eyebrow">ЗАЕЗД ОСТАНОВЛЕН</div>
            <h2>Пауза</h2>
            <button className="primary" onClick={() => commandGame('pause')}>Продолжить</button>
            <button onClick={() => commandGame('repeat')}>Начать заново</button>
            <button className="quiet" onClick={() => commandGame('exit')}>Выйти в меню</button>
          </section>
        )}
        {phase === 'finished' && (
          <section className="finish-actions">
            <button className="primary" onClick={() => commandGame('repeat')}>Повторить раскладку</button>
            <button onClick={() => commandGame('exit')}>В меню</button>
          </section>
        )}
      </div>
    </main>
  );
}
